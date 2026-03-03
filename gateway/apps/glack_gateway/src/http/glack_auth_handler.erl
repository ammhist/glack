-module(glack_auth_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, #{action := Action} = State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Action, Req),
    {ok, Req2, State}.

handle(<<"POST">>, register, Req) ->
    {ok, Body, Req2} = cowboy_req:read_body(Req),
    case glack_json:decode(Body) of
        #{<<"username">> := Username, <<"password">> := Password} = Data ->
            DisplayName = maps:get(<<"display_name">>, Data, Username),
            case validate_registration(Username, Password) of
                ok ->
                    case glack_auth:register(Username, Password, DisplayName) of
                        {ok, User, SessionId, ExpiresAt} ->
                            Response = #{
                                user => glack_db_user:to_map(User),
                                session_token => SessionId,
                                expires_at => ExpiresAt
                            },
                            Req3 = set_session_cookie(SessionId, Req2),
                            glack_json:reply(201, Response, Req3);
                        {error, username_taken} ->
                            glack_json:error_reply(409, <<"USERNAME_TAKEN">>, <<"Username already taken">>, Req2)
                    end;
                {error, Message} ->
                    glack_json:error_reply(400, <<"VALIDATION_ERROR">>, Message, Req2)
            end;
        _ ->
            glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing username or password">>, Req2)
    end;

handle(<<"POST">>, login, Req) ->
    {ok, Body, Req2} = cowboy_req:read_body(Req),
    case glack_json:decode(Body) of
        #{<<"username">> := Username, <<"password">> := Password} ->
            case glack_auth:login(Username, Password) of
                {ok, User, SessionId, ExpiresAt} ->
                    case User#user.is_banned of
                        1 ->
                            glack_json:error_reply(403, <<"BANNED">>, <<"Your account has been banned">>, Req2);
                        _ ->
                            Response = #{
                                user => glack_db_user:to_map(User),
                                session_token => SessionId,
                                expires_at => ExpiresAt
                            },
                            Req3 = set_session_cookie(SessionId, Req2),
                            glack_json:reply(200, Response, Req3)
                    end;
                {error, invalid_credentials} ->
                    glack_json:error_reply(401, <<"INVALID_CREDENTIALS">>, <<"Invalid username or password">>, Req2)
            end;
        _ ->
            glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing username or password">>, Req2)
    end;

handle(<<"POST">>, logout, Req) ->
    case glack_auth:get_session_from_req(Req) of
        {ok, SessionId} ->
            glack_auth:logout(SessionId),
            Req2 = clear_session_cookie(Req),
            glack_json:reply(200, #{success => true}, Req2);
        {error, _} ->
            glack_json:reply(200, #{success => true}, Req)
    end;

handle(<<"GET">>, me, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            UserMap = glack_db_user:to_map(User),
            {ok, Roles} = glack_db_role:get_roles_for_user(User#user.id),
            RoleMaps = [glack_db_role:to_map(R) || R <- Roles],
            glack_json:reply(200, #{user => UserMap#{<<"roles">> => RoleMaps}}, Req);
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, _, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).

%% Internal functions

validate_registration(Username, Password) ->
    case byte_size(Username) of
        N when N < 3 ->
            {error, <<"Username must be at least 3 characters">>};
        N when N > 32 ->
            {error, <<"Username must be at most 32 characters">>};
        _ ->
            case byte_size(Password) of
                M when M < 6 ->
                    {error, <<"Password must be at least 6 characters">>};
                _ ->
                    ok
            end
    end.

set_session_cookie(SessionId, Req) ->
    cowboy_req:set_resp_cookie(<<"session">>, SessionId, Req, #{
        http_only => true,
        secure => false,  %% Set to true in production with HTTPS
        max_age => 7 * 24 * 60 * 60,  %% 7 days
        path => <<"/">>
    }).

clear_session_cookie(Req) ->
    cowboy_req:set_resp_cookie(<<"session">>, <<>>, Req, #{
        http_only => true,
        max_age => 0,
        path => <<"/">>
    }).
