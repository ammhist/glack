-module(glack_presence_server).
-behaviour(gen_server).

-include("glack.hrl").

-export([start_link/0]).
-export([register_connection/2, unregister_connection/2]).
-export([get_online_users/0, is_online/1, get_user_pid/1]).
-export([get_channel_subscribers/1, subscribe_channel/2, unsubscribe_channel/2]).
-export([set_voice_channel/2, get_voice_participants/1, get_all_voice_members/0]).
-export([broadcast/1, broadcast_to_channel/2, broadcast_except/2]).
-export([kick_user/1, send_to_user/2]).

-export([init/1, handle_call/3, handle_cast/2, handle_info/2, terminate/2]).

-record(state, {}).

%% API

start_link() ->
    gen_server:start_link({local, ?MODULE}, ?MODULE, [], []).

register_connection(UserId, Pid) ->
    gen_server:call(?MODULE, {register, UserId, Pid}).

unregister_connection(UserId, Pid) ->
    gen_server:call(?MODULE, {unregister, UserId, Pid}).

get_online_users() ->
    gen_server:call(?MODULE, get_online_users).

is_online(UserId) ->
    gen_server:call(?MODULE, {is_online, UserId}).

get_user_pid(UserId) ->
    gen_server:call(?MODULE, {get_user_pid, UserId}).

get_channel_subscribers(ChannelId) ->
    gen_server:call(?MODULE, {get_channel_subscribers, ChannelId}).

subscribe_channel(UserId, ChannelId) ->
    gen_server:call(?MODULE, {subscribe_channel, UserId, ChannelId}).

unsubscribe_channel(UserId, ChannelId) ->
    gen_server:call(?MODULE, {unsubscribe_channel, UserId, ChannelId}).

set_voice_channel(UserId, ChannelId) ->
    gen_server:call(?MODULE, {set_voice_channel, UserId, ChannelId}).

get_voice_participants(ChannelId) ->
    gen_server:call(?MODULE, {get_voice_participants, ChannelId}).

get_all_voice_members() ->
    gen_server:call(?MODULE, get_all_voice_members).

broadcast(Message) ->
    gen_server:cast(?MODULE, {broadcast, Message}).

broadcast_to_channel(ChannelId, Message) ->
    gen_server:cast(?MODULE, {broadcast_to_channel, ChannelId, Message}).

broadcast_except(UserId, Message) ->
    gen_server:cast(?MODULE, {broadcast_except, UserId, Message}).

kick_user(UserId) ->
    case ets:lookup(glack_connections, UserId) of
        [{UserId, Pid, _}] ->
            Pid ! {send, jiffy:encode(#{type => kicked})},
            Pid ! force_disconnect;
        [] -> ok
    end.

%% Send a message directly to a specific user's WebSocket (bypasses subscriptions).
send_to_user(UserId, Message) ->
    case ets:lookup(glack_connections, UserId) of
        [{_, Pid, _}] ->
            Pid ! {send, jiffy:encode(Message)},
            ok;
        [] ->
            {error, not_connected}
    end.

%% gen_server callbacks

init([]) ->
    %% ETS table for user connections: {user_id, pid, monitor_ref}
    ets:new(glack_connections, [named_table, set, public]),
    %% ETS table for channel subscriptions: {channel_id, user_id}
    ets:new(glack_subscriptions, [named_table, bag, public]),
    %% ETS table for voice channel membership: {user_id, channel_id}
    ets:new(glack_voice, [named_table, set, public]),
    %% ETS table for delayed voice cleanup timers: {user_id, timer_ref}
    ets:new(glack_voice_cleanup, [named_table, set, public]),
    %% ETS table for active DM call tracking: {channel_id, started_at_seconds, caller_id, msg_id}
    ets:new(glack_call_log, [named_table, set, public]),
    %% ETS table for pending call-end timers: {channel_id, timer_ref}
    ets:new(glack_call_cleanup, [named_table, set, public]),
    {ok, #state{}}.

handle_call({register, UserId, Pid}, _From, State) ->
    %% Replace old connection for same user safely
    case ets:lookup(glack_connections, UserId) of
        [{_, OldPid, OldMonitorRef}] when OldPid =/= Pid ->
            demonitor(OldMonitorRef, [flush]);
        _ ->
            ok
    end,

    %% Cancel pending voice cleanup (e.g. fast page refresh reconnect)
    cancel_voice_cleanup(UserId),

    MonitorRef = monitor(process, Pid),
    ets:insert(glack_connections, {UserId, Pid, MonitorRef}),
    %% Broadcast user came online
    broadcast_presence_update(UserId, online),
    {reply, ok, State};

handle_call({unregister, UserId, Pid}, _From, State) ->
    case ets:lookup(glack_connections, UserId) of
        %% Only unregister if this exact websocket is still current.
        [{_, Pid, MonitorRef}] ->
            demonitor(MonitorRef, [flush]),
            ets:delete(glack_connections, UserId),
            %% Clean up subscriptions
            ets:match_delete(glack_subscriptions, {'_', UserId}),
            %% Delay voice cleanup to survive quick page refresh reconnects
            schedule_voice_cleanup(UserId),
            %% Broadcast user went offline
            broadcast_presence_update(UserId, offline);
        %% A newer socket replaced this one; do not clear presence/voice.
        [{_, _OtherPid, _OtherMonitorRef}] ->
            ok;
        [] ->
            ok
    end,
    {reply, ok, State};

handle_call(get_online_users, _From, State) ->
    Users = [UserId || {UserId, _, _} <- ets:tab2list(glack_connections)],
    {reply, Users, State};

handle_call({is_online, UserId}, _From, State) ->
    Result = ets:lookup(glack_connections, UserId) =/= [],
    {reply, Result, State};

handle_call({get_user_pid, UserId}, _From, State) ->
    case ets:lookup(glack_connections, UserId) of
        [{_, Pid, _}] -> {reply, {ok, Pid}, State};
        [] -> {reply, {error, not_found}, State}
    end;

handle_call({get_channel_subscribers, ChannelId}, _From, State) ->
    UserIds = [UserId || {_, UserId} <- ets:lookup(glack_subscriptions, ChannelId)],
    Pids = lists:filtermap(
        fun(UserId) ->
            case ets:lookup(glack_connections, UserId) of
                [{_, Pid, _}] -> {true, Pid};
                [] -> false
            end
        end,
        UserIds
    ),
    {reply, Pids, State};

handle_call({subscribe_channel, UserId, ChannelId}, _From, State) ->
    ets:insert(glack_subscriptions, {ChannelId, UserId}),
    {reply, ok, State};

handle_call({unsubscribe_channel, UserId, ChannelId}, _From, State) ->
    ets:delete_object(glack_subscriptions, {ChannelId, UserId}),
    {reply, ok, State};

handle_call({set_voice_channel, UserId, undefined}, _From, State) ->
    ets:delete(glack_voice, UserId),
    {reply, ok, State};

handle_call({set_voice_channel, UserId, ChannelId}, _From, State) ->
    ets:insert(glack_voice, {UserId, ChannelId}),
    {reply, ok, State};

handle_call({get_voice_participants, ChannelId}, _From, State) ->
    Users = [UserId || {UserId, CId} <- ets:tab2list(glack_voice), CId =:= ChannelId],
    {reply, Users, State};

handle_call(get_all_voice_members, _From, State) ->
    {reply, ets:tab2list(glack_voice), State}.

handle_cast({broadcast, Message}, State) ->
    Json = jiffy:encode(Message),
    lists:foreach(
        fun({_UserId, Pid, _}) ->
            Pid ! {send, Json}
        end,
        ets:tab2list(glack_connections)
    ),
    {noreply, State};

handle_cast({broadcast_to_channel, ChannelId, Message}, State) ->
    Json = jiffy:encode(Message),
    UserIds = [UserId || {_, UserId} <- ets:lookup(glack_subscriptions, ChannelId)],
    lists:foreach(
        fun(UserId) ->
            case ets:lookup(glack_connections, UserId) of
                [{_, Pid, _}] -> Pid ! {send, Json};
                [] -> ok
            end
        end,
        UserIds
    ),
    {noreply, State};

handle_cast({broadcast_except, ExcludeUserId, Message}, State) ->
    Json = jiffy:encode(Message),
    lists:foreach(
        fun({UserId, Pid, _}) when UserId =/= ExcludeUserId ->
            Pid ! {send, Json};
           (_) -> ok
        end,
        ets:tab2list(glack_connections)
    ),
    {noreply, State}.

handle_info({'DOWN', _MonitorRef, process, Pid, _Reason}, State) ->
    %% Find and remove the user associated with this pid
    case ets:match(glack_connections, {'$1', Pid, '_'}) of
        [[UserId]] ->
            ets:delete(glack_connections, UserId),
            ets:match_delete(glack_subscriptions, {'_', UserId}),
            schedule_voice_cleanup(UserId),
            broadcast_presence_update(UserId, offline);
        [] ->
            ok
    end,
    {noreply, State};

handle_info({cleanup_voice, UserId}, State) ->
    ets:delete(glack_voice_cleanup, UserId),
    case ets:lookup(glack_connections, UserId) of
        [] ->
            broadcast_voice_leave(UserId),
            ets:delete(glack_voice, UserId);
        _ ->
            ok
    end,
    {noreply, State};

handle_info({finalize_call, ChannelId}, State) ->
    ets:delete(glack_call_cleanup, ChannelId),
    case ets:take(glack_call_log, ChannelId) of
        [{ChannelId, StartedAt, CallerId, PartnerId, MsgId}] ->
            Duration = erlang:system_time(second) - StartedAt,
            Content = case Duration < 5 of
                true  -> <<"__call_missed__">>;
                false -> iolist_to_binary([<<"__call_ended__:">>, integer_to_binary(Duration)])
            end,
            glack_db_message:update_content(MsgId, Content),
            case {glack_db_message:find_by_id(MsgId), glack_db_user:find_by_id(CallerId)} of
                {{ok, Msg}, {ok, CallerUser}} ->
                    MsgMap = glack_db_message:to_map_with_user(Msg, CallerUser),
                    WsMsg = #{type => message_update, message => MsgMap},
                    send_to_user(CallerId, WsMsg),
                    send_to_user(PartnerId, WsMsg);
                _ -> ok
            end;
        [] ->
            ok
    end,
    {noreply, State};

handle_info(_Info, State) ->
    {noreply, State}.

terminate(_Reason, _State) ->
    ok.

%% Internal functions

broadcast_presence_update(UserId, Status) ->
    Message = #{
        type => presence_update,
        user_id => UserId,
        status => Status
    },
    broadcast(Message).

broadcast_voice_leave(UserId) ->
    case ets:lookup(glack_voice, UserId) of
        [{_, _ChannelId}] ->
            broadcast(#{
                type => voice_state_update,
                user_id => UserId,
                channel_id => null
            });
        [] ->
            ok
    end.

schedule_voice_cleanup(UserId) ->
    cancel_voice_cleanup(UserId),
    %% 8s grace period: enough for browser refresh reconnect sequence.
    TimerRef = erlang:send_after(8000, self(), {cleanup_voice, UserId}),
    ets:insert(glack_voice_cleanup, {UserId, TimerRef}).

cancel_voice_cleanup(UserId) ->
    case ets:lookup(glack_voice_cleanup, UserId) of
        [{_, TimerRef}] ->
            erlang:cancel_timer(TimerRef),
            ets:delete(glack_voice_cleanup, UserId);
        [] ->
            ok
    end.
