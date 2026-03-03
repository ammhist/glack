-module(glack_db_user_settings).

-export([set/3, get/2, get_all/1, delete/2]).
-export([mute_channel/2, unmute_channel/2, is_channel_muted/2, get_muted_channels/1]).
-export([set_notification_keywords/2, get_notification_keywords/1]).

set(UserId, Key, Value) ->
    glack_db:execute(
        "INSERT INTO user_settings (user_id, setting_key, setting_value) VALUES (?, ?, ?) "
        "ON CONFLICT(user_id, setting_key) DO UPDATE SET setting_value = excluded.setting_value",
        [UserId, Key, Value]
    ).

get(UserId, Key) ->
    case glack_db:query(
        "SELECT setting_value FROM user_settings WHERE user_id = ? AND setting_key = ?",
        [UserId, Key]
    ) of
        {ok, [[Value]]} -> {ok, Value};
        {ok, []} -> {error, not_found}
    end.

get_all(UserId) ->
    case glack_db:query(
        "SELECT setting_key, setting_value FROM user_settings WHERE user_id = ?",
        [UserId]
    ) of
        {ok, Rows} -> {ok, maps:from_list([{K, V} || [K, V] <- Rows])};
        {error, _} = Error -> Error
    end.

delete(UserId, Key) ->
    glack_db:execute(
        "DELETE FROM user_settings WHERE user_id = ? AND setting_key = ?",
        [UserId, Key]
    ).

mute_channel(UserId, ChannelId) ->
    glack_db:execute(
        "INSERT INTO channel_user_settings (user_id, channel_id, muted) VALUES (?, ?, 1) "
        "ON CONFLICT(user_id, channel_id) DO UPDATE SET muted = 1",
        [UserId, ChannelId]
    ).

unmute_channel(UserId, ChannelId) ->
    glack_db:execute(
        "INSERT INTO channel_user_settings (user_id, channel_id, muted) VALUES (?, ?, 0) "
        "ON CONFLICT(user_id, channel_id) DO UPDATE SET muted = 0",
        [UserId, ChannelId]
    ).

is_channel_muted(UserId, ChannelId) ->
    case glack_db:query(
        "SELECT muted FROM channel_user_settings WHERE user_id = ? AND channel_id = ?",
        [UserId, ChannelId]
    ) of
        {ok, [[1]]} -> true;
        _ -> false
    end.

get_muted_channels(UserId) ->
    case glack_db:query(
        "SELECT channel_id FROM channel_user_settings WHERE user_id = ? AND muted = 1",
        [UserId]
    ) of
        {ok, Rows} -> {ok, [CId || [CId] <- Rows]};
        {error, _} = Error -> Error
    end.

set_notification_keywords(UserId, Keywords) ->
    set(UserId, <<"notification_keywords">>, jiffy:encode(Keywords)).

get_notification_keywords(UserId) ->
    case get(UserId, <<"notification_keywords">>) of
        {ok, Value} -> {ok, jiffy:decode(Value, [return_maps])};
        {error, not_found} -> {ok, []}
    end.
