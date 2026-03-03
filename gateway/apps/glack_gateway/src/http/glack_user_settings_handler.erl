-module(glack_user_settings_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Req),
    {ok, Req2, State}.

%% GET /api/users/me/settings
handle(<<"GET">>, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_db_user_settings:get_all(User#user.id) of
                {ok, Settings} ->
                    glack_json:reply(200, #{settings => Settings}, Req);
                {error, _} ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to fetch settings">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% PATCH /api/users/me/settings
handle(<<"PATCH">>, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                Settings when is_map(Settings) ->
                    maps:foreach(
                        fun(Key, Value) ->
                            glack_db_user_settings:set(User#user.id, Key, Value)
                        end,
                        Settings
                    ),
                    glack_json:reply(200, #{success => true}, Req2);
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Invalid settings format">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
