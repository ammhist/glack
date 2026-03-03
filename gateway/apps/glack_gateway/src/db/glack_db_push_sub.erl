-module(glack_db_push_sub).

-export([save/4, delete_by_endpoint/1, get_by_user/1, get_subs_for_channel/2]).

%% Save (upsert) a push subscription for a user
save(UserId, Endpoint, P256dh, Auth) ->
    Id = glack_uuid:generate(),
    glack_db:execute(
        "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth) "
        "VALUES (?, ?, ?, ?, ?) "
        "ON CONFLICT(user_id, endpoint) DO UPDATE SET p256dh=excluded.p256dh, auth=excluded.auth",
        [Id, UserId, Endpoint, P256dh, Auth]
    ).

%% Remove a push subscription by endpoint
delete_by_endpoint(Endpoint) ->
    glack_db:execute(
        "DELETE FROM push_subscriptions WHERE endpoint = ?",
        [Endpoint]
    ).

%% Get all push subscriptions for a specific user
get_by_user(UserId) ->
    case glack_db:query(
        "SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?",
        [UserId]
    ) of
        {ok, Rows} ->
            {ok, [row_to_sub(Row) || Row <- Rows]};
        {error, _} = Error ->
            Error
    end.

%% Get all push subscriptions relevant for a channel message (excluding the sender)
%% For DMs: only the partner's subscriptions
%% For public channels: all subscriptions except the sender's
get_subs_for_channel(ChannelId, ExcludeUserId) ->
    IsDm = case glack_db:query("SELECT is_dm FROM channels WHERE id = ?", [ChannelId]) of
        {ok, [[1]]}        -> true;
        {ok, [[<<"1">>]]}  -> true;
        _                  -> false
    end,
    case IsDm of
        true ->
            %% DM: send only to the other participant
            case glack_db:query(
                "SELECT ps.endpoint, ps.p256dh, ps.auth "
                "FROM push_subscriptions ps "
                "JOIN dm_channels dc ON dc.channel_id = ? "
                "WHERE ps.user_id = CASE WHEN dc.user1_id = ? THEN dc.user2_id ELSE dc.user1_id END",
                [ChannelId, ExcludeUserId]
            ) of
                {ok, Rows} -> {ok, [row_to_sub(Row) || Row <- Rows]};
                Error      -> Error
            end;
        false ->
            %% Public channel: all subscribed users except the sender
            case glack_db:query(
                "SELECT endpoint, p256dh, auth "
                "FROM push_subscriptions "
                "WHERE user_id != ?",
                [ExcludeUserId]
            ) of
                {ok, Rows} -> {ok, [row_to_sub(Row) || Row <- Rows]};
                Error      -> Error
            end
    end.

%% Internal

row_to_sub([Endpoint, P256dh, Auth]) ->
    #{endpoint => Endpoint, p256dh => P256dh, auth_secret => Auth}.
