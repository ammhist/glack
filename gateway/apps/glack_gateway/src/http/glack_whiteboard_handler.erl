-module(glack_whiteboard_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Req),
    {ok, Req2, State}.

%% GET /api/channels/:channel_id/whiteboard — load snapshot
handle(<<"GET">>, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ChannelId = cowboy_req:binding(channel_id, Req),
            case glack_db_channel:is_member(ChannelId, User#user.id) of
                true ->
                    case glack_db:query(
                        "SELECT snapshot FROM whiteboard_snapshots WHERE channel_id = ?",
                        [ChannelId]
                    ) of
                        {ok, [[Snapshot]]} ->
                            glack_json:reply(200, #{snapshot => Snapshot}, Req);
                        {ok, []} ->
                            glack_json:reply(200, #{snapshot => <<"{}">>}, Req);
                        {error, _} ->
                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to load whiteboard">>, Req)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"No access to channel">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% POST /api/channels/:channel_id/whiteboard — save snapshot
handle(<<"POST">>, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ChannelId = cowboy_req:binding(channel_id, Req),
            case glack_db_channel:is_member(ChannelId, User#user.id) of
                true ->
                    {ok, Body, Req2} = cowboy_req:read_body(Req),
                    case glack_json:decode(Body) of
                        #{<<"snapshot">> := Snapshot} when is_binary(Snapshot) ->
                            save_snapshot(ChannelId, Snapshot),
                            glack_json:reply(200, #{success => true}, Req2);
                        _ ->
                            glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing snapshot">>, Req2)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"No access to channel">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).

save_snapshot(ChannelId, Snapshot) ->
    glack_db:execute(
        "INSERT INTO whiteboard_snapshots (channel_id, snapshot, updated_at) "
        "VALUES (?, ?, datetime('now')) "
        "ON CONFLICT(channel_id) DO UPDATE SET snapshot = excluded.snapshot, updated_at = excluded.updated_at",
        [ChannelId, Snapshot]
    ).
