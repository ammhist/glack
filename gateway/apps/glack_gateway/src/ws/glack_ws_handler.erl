-module(glack_ws_handler).

-include("glack.hrl").

-export([init/2, websocket_init/1, websocket_handle/2, websocket_info/2, terminate/3]).

-record(state, {
    user_id :: binary() | undefined,
    user :: #user{} | undefined,
    subscribed_channels :: [binary()]
}).

init(Req, _State) ->
    %% Get token from query string
    Qs = cowboy_req:parse_qs(Req),
    case lists:keyfind(<<"token">>, 1, Qs) of
        {_, Token} ->
            case glack_auth:validate_session(Token) of
                {ok, User, _Session} ->
                    {cowboy_websocket, Req, #state{
                        user_id = User#user.id,
                        user = User,
                        subscribed_channels = []
                    }, #{idle_timeout => 60000}};
                {error, _} ->
                    Req2 = cowboy_req:reply(401, #{}, <<"Unauthorized">>, Req),
                    {ok, Req2, #state{}}
            end;
        false ->
            Req2 = cowboy_req:reply(401, #{}, <<"Missing token">>, Req),
            {ok, Req2, #state{}}
    end.

websocket_init(#state{user_id = undefined} = State) ->
    {stop, State};

websocket_init(#state{user_id = UserId, user = User} = State) ->
    %% Reject banned users
    case User#user.is_banned of
        1 -> {stop, State};
        _ ->

    %% Register this connection
    glack_presence_server:register_connection(UserId, self()),

    VoiceMembers = glack_presence_server:get_all_voice_members(),
    VoiceStates = lists:filtermap(
        fun({VoiceUserId, ChannelId}) ->
            case glack_db_user:find_by_id(VoiceUserId) of
                {ok, VoiceUser} ->
                    {true, #{
                        user_id => VoiceUserId,
                        channel_id => ChannelId,
                        user => glack_db_user:to_public_map(VoiceUser)
                    }};
                {error, _} ->
                    false
            end
        end,
        VoiceMembers
    ),

    OnlineUserIds = glack_presence_server:get_online_users(),

    {ok, AllRoles} = glack_db_role:list_all(),

    %% Send ready message
    ReadyMsg = jiffy:encode(#{
        type => ready,
        user => glack_db_user:to_map(User),
        session_id => UserId,
        voice_states => VoiceStates,
        online_user_ids => OnlineUserIds,
        roles => [glack_db_role:to_map(R) || R <- AllRoles]
    }),
    {reply, {text, ReadyMsg}, State}
    end.

websocket_handle({text, Json}, State) ->
    case jiffy:decode(Json, [return_maps]) of
        #{<<"type">> := Type} = Msg ->
            handle_message(Type, Msg, State);
        _ ->
            {ok, State}
    end;

websocket_handle(_Frame, State) ->
    {ok, State}.

websocket_info({send, Json}, State) ->
    {reply, {text, Json}, State};

websocket_info(force_disconnect, State) ->
    {stop, State};

websocket_info(_Info, State) ->
    {ok, State}.

terminate(_Reason, _PartialReq, #state{user_id = undefined}) ->
    ok;
terminate(_Reason, _PartialReq, #state{user_id = UserId}) ->
    glack_presence_server:unregister_connection(UserId, self()),
    ok.

%% Message handlers

handle_message(<<"ping">>, _Msg, State) ->
    Reply = jiffy:encode(#{type => pong, timestamp => erlang:system_time(millisecond)}),
    {reply, {text, Reply}, State};

handle_message(<<"channel_subscribe">>, #{<<"channel_id">> := ChannelId}, #state{user_id = UserId, subscribed_channels = Subs} = State) ->
    case glack_db_channel:is_member(ChannelId, UserId) of
        true ->
            glack_presence_server:subscribe_channel(UserId, ChannelId),
            {ok, State#state{subscribed_channels = [ChannelId | Subs]}};
        false ->
            {ok, State}
    end;

handle_message(<<"channel_unsubscribe">>, #{<<"channel_id">> := ChannelId}, #state{user_id = UserId, subscribed_channels = Subs} = State) ->
    glack_presence_server:unsubscribe_channel(UserId, ChannelId),
    {ok, State#state{subscribed_channels = lists:delete(ChannelId, Subs)}};

handle_message(<<"message_send">>, #{<<"channel_id">> := ChannelId, <<"content">> := Content} = Msg, #state{user_id = UserId, user = User} = State) ->
    ReplyToId = case maps:get(<<"reply_to_id">>, Msg, undefined) of
        undefined -> undefined;
        null -> undefined;
        Id -> Id
    end,
    ThreadId = case maps:get(<<"thread_id">>, Msg, undefined) of
        undefined -> undefined;
        null -> undefined;
        TId -> TId
    end,
    AlsoSendToChannel = maps:get(<<"also_send_to_channel">>, Msg, false) =:= true,
    case glack_db_channel:is_member(ChannelId, UserId) of
        true ->
            case glack_db_message:create(ChannelId, UserId, Content, ReplyToId, ThreadId) of
                {ok, Message} ->
                    MessageMap = glack_db_message:to_map_with_user(Message, User),
                    BroadcastMap = case AlsoSendToChannel andalso ThreadId =/= undefined of
                        true -> MessageMap#{also_send_to_channel => true};
                        false -> MessageMap
                    end,
                    glack_presence_server:broadcast_to_channel(ChannelId, #{
                        type => message_create,
                        message => BroadcastMap
                    }),
                    ok;
                {error, _} ->
                    ok
            end;
        false ->
            ok
    end,
    {ok, State};

%% Edit message via WS
handle_message(<<"message_edit">>, #{<<"message_id">> := MessageId, <<"content">> := Content},
               #state{user_id = UserId, user = User} = State) ->
    case glack_db_message:find_by_id(MessageId) of
        {ok, #message{user_id = UserId, channel_id = ChannelId}} ->
            ok = glack_db_message:update_content(MessageId, Content),
            {ok, Updated} = glack_db_message:find_by_id(MessageId),
            glack_presence_server:broadcast_to_channel(ChannelId, #{
                type => message_update,
                message => glack_db_message:to_map_with_user(Updated, User)
            });
        _ -> ok
    end,
    {ok, State};

%% Delete message via WS
handle_message(<<"message_delete">>, #{<<"message_id">> := MessageId},
               #state{user_id = UserId} = State) ->
    case glack_db_message:find_by_id(MessageId) of
        {ok, #message{user_id = UserId, channel_id = ChannelId}} ->
            ok = glack_db_message:soft_delete(MessageId),
            glack_presence_server:broadcast_to_channel(ChannelId, #{
                type => message_delete,
                message_id => MessageId,
                channel_id => ChannelId
            });
        _ -> ok
    end,
    {ok, State};

%% Add reaction via WS
handle_message(<<"reaction_add">>, #{<<"message_id">> := MessageId, <<"emoji">> := Emoji},
               #state{user_id = UserId, user = User} = State) ->
    case glack_db_reaction:add(MessageId, UserId, Emoji) of
        {ok, _} ->
            case glack_db_message:find_by_id(MessageId) of
                {ok, #message{channel_id = ChannelId}} ->
                    glack_presence_server:broadcast_to_channel(ChannelId, #{
                        type => reaction_add,
                        message_id => MessageId,
                        channel_id => ChannelId,
                        emoji => Emoji,
                        user_id => UserId,
                        user => glack_db_user:to_public_map(User)
                    });
                _ -> ok
            end;
        _ -> ok
    end,
    {ok, State};

%% Remove reaction via WS
handle_message(<<"reaction_remove">>, #{<<"message_id">> := MessageId, <<"emoji">> := Emoji},
               #state{user_id = UserId} = State) ->
    case glack_db_reaction:remove(MessageId, UserId, Emoji) of
        ok ->
            case glack_db_message:find_by_id(MessageId) of
                {ok, #message{channel_id = ChannelId}} ->
                    glack_presence_server:broadcast_to_channel(ChannelId, #{
                        type => reaction_remove,
                        message_id => MessageId,
                        channel_id => ChannelId,
                        emoji => Emoji,
                        user_id => UserId
                    });
                _ -> ok
            end;
        _ -> ok
    end,
    {ok, State};

%% Mark channel as read via WS
handle_message(<<"mark_read">>, #{<<"channel_id">> := ChannelId, <<"message_id">> := MessageId},
               #state{user_id = UserId} = State) ->
    case glack_db_channel:is_member(ChannelId, UserId) of
        true -> glack_db_read_status:mark_read(UserId, ChannelId, MessageId);
        false -> ok
    end,
    {ok, State};

handle_message(<<"typing_start">>, #{<<"channel_id">> := ChannelId}, #state{user_id = UserId, user = User} = State) ->
    case glack_db_channel:is_member(ChannelId, UserId) of
        true ->
            glack_presence_server:broadcast_to_channel(ChannelId, #{
                type => typing_start,
                channel_id => ChannelId,
                user_id => UserId,
                user => glack_db_user:to_public_map(User)
            });
        false -> ok
    end,
    {ok, State};

handle_message(<<"typing_stop">>, #{<<"channel_id">> := ChannelId}, #state{user_id = UserId} = State) ->
    case glack_db_channel:is_member(ChannelId, UserId) of
        true ->
            glack_presence_server:broadcast_to_channel(ChannelId, #{
                type => typing_stop,
                channel_id => ChannelId,
                user_id => UserId
            });
        false -> ok
    end,
    {ok, State};

handle_message(<<"voice_join">>, #{<<"channel_id">> := ChannelId}, #state{user_id = UserId, user = User} = State) ->
    glack_presence_server:set_voice_channel(UserId, ChannelId),
    glack_presence_server:broadcast(#{
        type => voice_state_update,
        user_id => UserId,
        channel_id => ChannelId,
        user => glack_db_user:to_public_map(User)
    }),
    %% If joining a DM voice channel, ring the other participant
    maybe_ring_dm_partner(ChannelId, UserId, User),
    {ok, State};

handle_message(<<"voice_leave">>, _Msg, #state{user_id = UserId} = State) ->
    %% Before clearing voice state, notify the DM partner (caller hung up)
    case ets:lookup(glack_voice, UserId) of
        [{_, ChannelId}] -> maybe_end_dm_call(ChannelId, UserId);
        [] -> ok
    end,
    glack_presence_server:set_voice_channel(UserId, undefined),
    glack_presence_server:broadcast(#{
        type => voice_state_update,
        user_id => UserId,
        channel_id => null
    }),
    {ok, State};

handle_message(<<"call_decline">>, #{<<"channel_id">> := ChannelId}, #state{user_id = UserId} = State) ->
    %% Notify the caller that the call was declined
    case dm_partner(ChannelId, UserId) of
        {ok, CallerId} ->
            glack_presence_server:send_to_user(CallerId, #{
                type => call_declined,
                channel_id => ChannelId
            }),
            %% Post a missed-call message (callee declined without answering)
            post_call_log_message(ChannelId);
        _ -> ok
    end,
    {ok, State};

%% Whiteboard sync: relay drawing changes to channel subscribers
handle_message(<<"whiteboard_update">>, #{<<"channel_id">> := ChannelId, <<"changes">> := Changes},
               #state{user_id = UserId} = State) ->
    case glack_db_channel:is_member(ChannelId, UserId) of
        true ->
            glack_presence_server:broadcast_to_channel(ChannelId, #{
                type => whiteboard_update,
                channel_id => ChannelId,
                user_id => UserId,
                changes => Changes
            });
        false -> ok
    end,
    {ok, State};

handle_message(<<"voice_state_update">>, Msg, #state{user_id = UserId} = State) ->
    glack_presence_server:broadcast(#{
        type => voice_state_update,
        user_id => UserId,
        is_muted => maps:get(<<"is_muted">>, Msg, false),
        is_deafened => maps:get(<<"is_deafened">>, Msg, false),
        is_screen_sharing => maps:get(<<"is_screen_sharing">>, Msg, false)
    }),
    {ok, State};

handle_message(_Type, _Msg, State) ->
    {ok, State}.

%% ---------------------------------------------------------------
%% Internal helpers
%% ---------------------------------------------------------------

%% Return the partner's user_id in a DM channel, or error if not a DM.
dm_partner(ChannelId, UserId) ->
    case glack_db:query(
        "SELECT CASE WHEN user1_id = ? THEN user2_id ELSE user1_id END "
        "FROM dm_channels WHERE channel_id = ?",
        [UserId, ChannelId]
    ) of
        {ok, [[PartnerId]]} -> {ok, PartnerId};
        _ -> {error, not_a_dm}
    end.

%% If ChannelId is a DM, post a __call_started__ message and ring the partner.
%% On reconnect (ETS entry exists): cancel pending end timer and re-ring — no new message.
maybe_ring_dm_partner(ChannelId, CallerId, CallerUser) ->
    case dm_partner(ChannelId, CallerId) of
        {ok, PartnerId} ->
            %% Cancel any pending call-end timer from a brief voice_leave (reconnect)
            case ets:take(glack_call_cleanup, ChannelId) of
                [{ChannelId, TimerRef}] -> erlang:cancel_timer(TimerRef);
                [] -> ok
            end,
            case ets:lookup(glack_call_log, ChannelId) of
                [{ChannelId, _, _, _, _}] ->
                    %% Reconnected mid-call — re-ring partner but don't post a new message
                    glack_presence_server:send_to_user(PartnerId, #{
                        type => call_incoming,
                        channel_id => ChannelId,
                        caller => glack_db_user:to_public_map(CallerUser)
                    });
                [] ->
                    %% New call — post __call_started__ placeholder
                    MsgId = case glack_db_message:create(ChannelId, CallerId, <<"__call_started__">>) of
                        {ok, StartMsg} ->
                            StartMsgMap = glack_db_message:to_map_with_user(StartMsg, CallerUser),
                            glack_presence_server:broadcast_to_channel(ChannelId, #{
                                type => message_create,
                                message => StartMsgMap
                            }),
                            maps:get(id, StartMsgMap);
                        _ ->
                            undefined
                    end,
                    ets:insert(glack_call_log, {ChannelId, erlang:system_time(second), CallerId, PartnerId, MsgId}),
                    glack_presence_server:send_to_user(PartnerId, #{
                        type => call_incoming,
                        channel_id => ChannelId,
                        caller => glack_db_user:to_public_map(CallerUser)
                    })
            end;
        _ ->
            ok
    end.

%% If ChannelId is a DM, notify partner and schedule a 5-second delayed finalization.
%% The grace period allows voice_join reconnects to cancel the end without creating a new message.
maybe_end_dm_call(ChannelId, LeavingUserId) ->
    case dm_partner(ChannelId, LeavingUserId) of
        {ok, PartnerId} ->
            glack_presence_server:send_to_user(PartnerId, #{
                type => call_ended,
                channel_id => ChannelId
            }),
            %% Schedule finalization via presence server (long-lived process, registered name)
            TimerRef = erlang:send_after(5000, glack_presence_server, {finalize_call, ChannelId}),
            ets:insert(glack_call_cleanup, {ChannelId, TimerRef});
        _ ->
            ok
    end.

%% Update the in-chat call message and push to both users directly via send_to_user.
update_call_message(_CallerId, _PartnerId, undefined, _Content) ->
    ok;
update_call_message(CallerId, PartnerId, MsgId, Content) ->
    glack_db_message:update_content(MsgId, Content),
    case {glack_db_message:find_by_id(MsgId), glack_db_user:find_by_id(CallerId)} of
        {{ok, Msg}, {ok, CallerUser}} ->
            MsgMap = glack_db_message:to_map_with_user(Msg, CallerUser),
            WsMsg = #{type => message_update, message => MsgMap},
            glack_presence_server:send_to_user(CallerId, WsMsg),
            glack_presence_server:send_to_user(PartnerId, WsMsg);
        _ ->
            ok
    end.

%% For call_decline: cancel any pending end timer, then immediately finalize as missed.
post_call_log_message(ChannelId) ->
    case ets:take(glack_call_cleanup, ChannelId) of
        [{ChannelId, TimerRef}] -> erlang:cancel_timer(TimerRef);
        [] -> ok
    end,
    case ets:take(glack_call_log, ChannelId) of
        [{ChannelId, _StartedAt, CallerId, PartnerId, MsgId}] ->
            update_call_message(CallerId, PartnerId, MsgId, <<"__call_missed__">>);
        [] ->
            ok
    end.