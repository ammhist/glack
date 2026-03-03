-module(glack_dm_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Req),
    {ok, Req2, State}.

%% POST /api/dms {"target_user_id": "..."}
handle(<<"POST">>, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"target_user_id">> := TargetUserId} ->
                    create_dm(User, TargetUserId, Req2);
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing target_user_id">>, Req2)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).

create_dm(#user{id = UserId}, TargetUserId, Req) when UserId =:= TargetUserId ->
    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Cannot DM yourself">>, Req);
create_dm(User, TargetUserId, Req) ->
    try
        case glack_db_user:find_by_id(TargetUserId) of
            {ok, _TargetUser} ->
                case glack_db_channel:create_dm(User#user.id, TargetUserId) of
                    {ok, ChannelId} ->
                        case glack_db_channel:find_by_id_for_user(User#user.id, ChannelId) of
                            {ok, ChannelForRequester} ->
                                RequesterMap = glack_db_channel:to_map_for_user(ChannelForRequester, User#user.id),
                                notify_dm_channel_create(TargetUserId, ChannelId),
                                glack_json:reply(201, #{channel => RequesterMap}, Req);
                            {error, Reason} ->
                                glack_json:error_reply(500, <<"SERVER_ERROR">>, iolist_to_binary(io_lib:format("Failed to get DM channel: ~p", [Reason])), Req)
                        end;
                    {error, same_user} ->
                        glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Cannot DM yourself">>, Req);
                    {error, Reason} ->
                        glack_json:error_reply(500, <<"SERVER_ERROR">>, iolist_to_binary(io_lib:format("Failed to create DM: ~p", [Reason])), Req)
                end;
            {error, not_found} ->
                glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Target user not found">>, Req);
            {error, Reason} ->
                glack_json:error_reply(500, <<"SERVER_ERROR">>, iolist_to_binary(io_lib:format("Failed to find target user: ~p", [Reason])), Req)
        end
    catch
        Class:CrashReason:Stack ->
             glack_json:error_reply(500, <<"SERVER_ERROR">>, iolist_to_binary(io_lib:format("Crash in create_dm: ~p:~p Stack: ~p", [Class, CrashReason, Stack])), Req)
    end.

notify_dm_channel_create(TargetUserId, ChannelId) ->
    case glack_presence_server:get_user_pid(TargetUserId) of
        {ok, Pid} ->
            case glack_db_channel:find_by_id_for_user(TargetUserId, ChannelId) of
                {ok, TargetChannel} ->
                    TargetMap = glack_db_channel:to_map_for_user(TargetChannel, TargetUserId),
                    Pid ! {send, jiffy:encode(#{type => channel_create, channel => TargetMap})};
                _ ->
                    ok
            end;
        _ ->
            ok
    end.
