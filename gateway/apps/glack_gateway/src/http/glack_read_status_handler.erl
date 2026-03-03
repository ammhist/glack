-module(glack_read_status_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, #{action := Action} = State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Action, Req),
    {ok, Req2, State};
init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, default, Req),
    {ok, Req2, State}.

%% POST /api/channels/:channel_id/read
handle(<<"POST">>, default, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ChannelId = cowboy_req:binding(channel_id, Req),
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"message_id">> := MessageId} ->
                    case glack_db_read_status:mark_read(User#user.id, ChannelId, MessageId) of
                        ok -> glack_json:reply(200, #{success => true}, Req2);
                        {error, _} -> glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to mark read">>, Req2)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing message_id">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% GET /api/users/me/unread
handle(<<"GET">>, unread_counts, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_db_read_status:get_unread_counts(User#user.id) of
                {ok, Counts} ->
                    glack_json:reply(200, #{unread => Counts}, Req);
                {error, _} ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to get unread counts">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, _, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
