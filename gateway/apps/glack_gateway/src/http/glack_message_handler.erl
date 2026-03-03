-module(glack_message_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, #{action := Action} = State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Action, Req),
    {ok, Req2, State};
init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, list_or_create, Req),
    {ok, Req2, State}.

%% GET /api/channels/:channel_id/messages
handle(<<"GET">>, list_or_create, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ChannelId = cowboy_req:binding(channel_id, Req),
            case glack_db_channel:is_member(ChannelId, User#user.id) of
                true ->
                    Qs = cowboy_req:parse_qs(Req),
                    Limit = case lists:keyfind(<<"limit">>, 1, Qs) of
                        {_, LimitBin} -> min(binary_to_integer(LimitBin), 100);
                        false -> 50
                    end,
                    Before = case lists:keyfind(<<"before">>, 1, Qs) of
                        {_, BeforeId} -> BeforeId;
                        false -> undefined
                    end,
                    case glack_db_message:list_by_channel(ChannelId, Limit, Before) of
                        {ok, Messages} ->
                            MessageMaps = lists:map(
                                fun(Msg) ->
                                    BaseMap = case glack_db_user:find_by_id(Msg#message.user_id) of
                                        {ok, Author} ->
                                            glack_db_message:to_map_with_user(Msg, Author);
                                        {error, _} ->
                                            glack_db_message:to_map(Msg)
                                    end,
                                    %% Attach reactions
                                    Map1 = case glack_db_reaction:list_by_message(Msg#message.id) of
                                        {ok, Reactions} when length(Reactions) > 0 ->
                                            BaseMap#{reactions => [glack_db_reaction:to_map(R) || R <- Reactions]};
                                        _ ->
                                            BaseMap
                                    end,
                                    %% Attach thread summary if this message has replies
                                    case glack_db_message:thread_summary(Msg#message.id) of
                                        {ok, #{reply_count := Count} = Summary} when Count > 0 ->
                                            Map2 = Map1#{reply_count => Count},
                                            case maps:get(latest_reply_at, Summary, undefined) of
                                                undefined -> Map2;
                                                LatestAt -> Map2#{latest_reply_at => LatestAt}
                                            end;
                                        _ ->
                                            Map1
                                    end
                                end,
                                Messages
                            ),
                            glack_json:reply(200, #{messages => MessageMaps}, Req);
                        {error, _} ->
                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to fetch messages">>, Req)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"No access to channel">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% POST /api/channels/:channel_id/messages
handle(<<"POST">>, list_or_create, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ChannelId = cowboy_req:binding(channel_id, Req),
            case glack_db_channel:is_member(ChannelId, User#user.id) of
                true ->
                    {ok, Body, Req2} = cowboy_req:read_body(Req),
                    case glack_json:decode(Body) of
                        #{<<"content">> := Content} = Data when byte_size(Content) > 0 ->
                            ReplyToId = case maps:get(<<"reply_to_id">>, Data, undefined) of
                                undefined -> undefined;
                                null -> undefined;
                                Id -> Id
                            end,
                            ThreadId = case maps:get(<<"thread_id">>, Data, undefined) of
                                undefined -> undefined;
                                null -> undefined;
                                TId -> TId
                            end,
                            AlsoSendToChannel = maps:get(<<"also_send_to_channel">>, Data, false) =:= true,
                            case glack_db_message:create(ChannelId, User#user.id, Content, ReplyToId, ThreadId) of
                                {ok, Message} ->
                                    MessageMap = glack_db_message:to_map_with_user(Message, User),
                                    %% Always broadcast to channel (for main chat + thread listeners)
                                    BroadcastMap = case AlsoSendToChannel andalso ThreadId =/= undefined of
                                        true -> MessageMap#{also_send_to_channel => true};
                                        false -> MessageMap
                                    end,
                                    glack_presence_server:broadcast_to_channel(ChannelId, #{
                                        type => message_create,
                                        message => BroadcastMap
                                    }),
                                    %% Send Web Push to offline subscribers
                                    spawn(fun() ->
                                        glack_push:send_for_message(ChannelId, User#user.id, MessageMap)
                                    end),
                                    glack_json:reply(201, #{message => MessageMap}, Req2);
                                {error, _} ->
                                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to create message">>, Req2)
                            end;
                        _ ->
                            glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing or empty content">>, Req)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"No access to channel">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% GET /api/channels/:channel_id/messages/:message_id
handle(<<"GET">>, single, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            MessageId = cowboy_req:binding(message_id, Req),
            case glack_db_message:find_by_id(MessageId) of
                {ok, Msg} ->
                    case glack_db_channel:is_member(Msg#message.channel_id, User#user.id) of
                        true ->
                            BaseMap = case glack_db_user:find_by_id(Msg#message.user_id) of
                                {ok, Author} -> glack_db_message:to_map_with_user(Msg, Author);
                                {error, _} -> glack_db_message:to_map(Msg)
                            end,
                            glack_json:reply(200, #{message => BaseMap}, Req);
                        false ->
                            glack_json:error_reply(403, <<"FORBIDDEN">>, <<"No access to message">>, Req)
                    end;
                {error, not_found} ->
                    glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Message not found">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% PATCH /api/channels/:channel_id/messages/:message_id - Edit message
handle(<<"PATCH">>, single, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            MessageId = cowboy_req:binding(message_id, Req),
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"content">> := Content} when byte_size(Content) > 0 ->
                    case glack_db_message:find_by_id(MessageId) of
                        {ok, #message{user_id = UserId, channel_id = ChannelId}} when UserId =:= User#user.id ->
                            case glack_db_channel:is_member(ChannelId, User#user.id) of
                                true ->
                                    case glack_db_message:update_content(MessageId, Content) of
                                        ok ->
                                            {ok, Updated} = glack_db_message:find_by_id(MessageId),
                                            MessageMap = glack_db_message:to_map_with_user(Updated, User),
                                            glack_presence_server:broadcast_to_channel(Updated#message.channel_id, #{
                                                type => message_update,
                                                message => MessageMap
                                            }),
                                            glack_json:reply(200, #{message => MessageMap}, Req2);
                                        {error, _} ->
                                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to edit message">>, Req2)
                                    end;
                                false ->
                                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"No access to channel">>, Req2)
                            end;
                        {ok, _} ->
                            glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Can only edit your own messages">>, Req2);
                        {error, not_found} ->
                            glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Message not found">>, Req2)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing or empty content">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% DELETE /api/channels/:channel_id/messages/:message_id - Soft delete
handle(<<"DELETE">>, single, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            MessageId = cowboy_req:binding(message_id, Req),
            case glack_db_message:find_by_id(MessageId) of
                {ok, #message{channel_id = ChannelId, user_id = MessageUserId}} when MessageUserId =:= User#user.id ->
                    case glack_db_channel:is_member(ChannelId, User#user.id) of
                        true ->
                            case glack_db_message:soft_delete(MessageId) of
                                ok ->
                                    glack_presence_server:broadcast_to_channel(ChannelId, #{
                                        type => message_delete,
                                        message_id => MessageId,
                                        channel_id => ChannelId
                                    }),
                                    glack_json:reply(200, #{success => true}, Req);
                                {error, _} ->
                                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to delete message">>, Req)
                            end;
                        false ->
                            glack_json:error_reply(403, <<"FORBIDDEN">>, <<"No access to channel">>, Req)
                    end;
                {ok, #message{channel_id = ChannelId}} ->
                    case glack_permissions:has(User, <<"manage_messages">>) of
                        true ->
                            case glack_db_channel:is_member(ChannelId, User#user.id) of
                                true ->
                                    case glack_db_message:soft_delete(MessageId) of
                                        ok ->
                                            glack_presence_server:broadcast_to_channel(ChannelId, #{
                                                type => message_delete,
                                                message_id => MessageId,
                                                channel_id => ChannelId
                                            }),
                                            glack_json:reply(200, #{success => true}, Req);
                                        {error, _} ->
                                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to delete message">>, Req)
                                    end;
                                false ->
                                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"No access to channel">>, Req)
                            end;
                        false ->
                            glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Cannot delete other users' messages">>, Req)
                    end;
                {error, not_found} ->
                    glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Message not found">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% GET /api/channels/:channel_id/messages/:message_id/thread
handle(<<"GET">>, thread, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ChannelId = cowboy_req:binding(channel_id, Req),
            MessageId = cowboy_req:binding(message_id, Req),
            case glack_db_channel:is_member(ChannelId, User#user.id) of
                true ->
                    %% Get root message
                    RootResult = case glack_db_message:find_by_id(MessageId) of
                        {ok, RootMsg} ->
                            RootMap = case glack_db_user:find_by_id(RootMsg#message.user_id) of
                                {ok, RootAuthor} -> glack_db_message:to_map_with_user(RootMsg, RootAuthor);
                                {error, _} -> glack_db_message:to_map(RootMsg)
                            end,
                            %% Attach reactions to root
                            RootWithReactions = case glack_db_reaction:list_by_message(RootMsg#message.id) of
                                {ok, RootReactions} when length(RootReactions) > 0 ->
                                    RootMap#{reactions => [glack_db_reaction:to_map(R) || R <- RootReactions]};
                                _ -> RootMap
                            end,
                            {ok, RootWithReactions};
                        {error, _} = Err -> Err
                    end,
                    case RootResult of
                        {ok, RootMessageMap} ->
                            %% Get thread replies
                            case glack_db_message:list_thread_replies(MessageId, 200) of
                                {ok, Replies} ->
                                    ReplyMaps = lists:map(
                                        fun(Msg) ->
                                            BaseMap = case glack_db_user:find_by_id(Msg#message.user_id) of
                                                {ok, Author} -> glack_db_message:to_map_with_user(Msg, Author);
                                                {error, _} -> glack_db_message:to_map(Msg)
                                            end,
                                            case glack_db_reaction:list_by_message(Msg#message.id) of
                                                {ok, Reactions} when length(Reactions) > 0 ->
                                                    BaseMap#{reactions => [glack_db_reaction:to_map(R) || R <- Reactions]};
                                                _ -> BaseMap
                                            end
                                        end,
                                        Replies
                                    ),
                                    glack_json:reply(200, #{root_message => RootMessageMap, messages => ReplyMaps}, Req);
                                {error, _} ->
                                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to fetch thread">>, Req)
                            end;
                        {error, not_found} ->
                            glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Message not found">>, Req)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"No access to channel">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, _, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
