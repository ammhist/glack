-module(glack_block_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, #{action := Action} = State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Action, Req),
    {ok, Req2, State}.

%% GET /api/users/me/blocks
handle(<<"GET">>, list_or_add, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_db_block:list_blocked(User#user.id) of
                {ok, Blocks} ->
                    BlockMaps = lists:map(
                        fun({BlockedId, CreatedAt}) ->
                            #{blocked_id => BlockedId, created_at => CreatedAt}
                        end,
                        Blocks
                    ),
                    glack_json:reply(200, #{blocks => BlockMaps}, Req);
                {error, _} ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to fetch blocks">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% POST /api/users/me/blocks
handle(<<"POST">>, list_or_add, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"user_id">> := BlockedId} ->
                    case glack_db_block:block(User#user.id, BlockedId) of
                        ok -> glack_json:reply(201, #{success => true}, Req2);
                        {error, _} -> glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to block user">>, Req2)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing user_id">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% DELETE /api/users/me/blocks/:user_id
handle(<<"DELETE">>, remove, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            BlockedUserId = cowboy_req:binding(user_id, Req),
            case glack_db_block:unblock(User#user.id, BlockedUserId) of
                ok -> glack_json:reply(200, #{success => true}, Req);
                {error, _} -> glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to unblock user">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, _, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
