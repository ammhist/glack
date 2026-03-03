-module(glack_db_read_status).

-include("glack.hrl").

-export([mark_read/3, get_read_status/2, get_all_for_user/1, get_unread_count/2, get_unread_counts/1]).

mark_read(UserId, ChannelId, MessageId) ->
    glack_db:execute(
        "INSERT INTO read_status (user_id, channel_id, last_read_message_id, last_read_at) "
        "VALUES (?, ?, ?, datetime('now')) "
        "ON CONFLICT(user_id, channel_id) DO UPDATE SET "
        "last_read_message_id = excluded.last_read_message_id, "
        "last_read_at = excluded.last_read_at",
        [UserId, ChannelId, MessageId]
    ).

get_read_status(UserId, ChannelId) ->
    case glack_db:query(
        "SELECT user_id, channel_id, last_read_message_id, last_read_at "
        "FROM read_status WHERE user_id = ? AND channel_id = ?",
        [UserId, ChannelId]
    ) of
        {ok, [[UId, CId, MId, At]]} ->
            {ok, #read_status{user_id=UId, channel_id=CId, last_read_message_id=MId, last_read_at=At}};
        {ok, []} -> {error, not_found}
    end.

get_all_for_user(UserId) ->
    case glack_db:query(
        "SELECT user_id, channel_id, last_read_message_id, last_read_at "
        "FROM read_status WHERE user_id = ?",
        [UserId]
    ) of
        {ok, Rows} ->
            {ok, [#read_status{user_id=UId, channel_id=CId, last_read_message_id=MId, last_read_at=At}
                  || [UId, CId, MId, At] <- Rows]};
        {error, _} = Error -> Error
    end.

get_unread_count(UserId, ChannelId) ->
    case glack_db:query(
        "SELECT COUNT(*) FROM messages m "
        "WHERE m.channel_id = ? AND m.deleted = 0 AND m.created_at > "
        "COALESCE((SELECT last_read_at FROM read_status WHERE user_id = ? AND channel_id = ?), '1970-01-01')",
        [ChannelId, UserId, ChannelId]
    ) of
        {ok, [[Count]]} -> {ok, Count};
        _ -> {ok, 0}
    end.

get_unread_counts(UserId) ->
    case glack_db:query(
        "SELECT c.id, "
        "  (SELECT COUNT(*) FROM messages m WHERE m.channel_id = c.id AND m.deleted = 0 "
        "   AND m.created_at > COALESCE("
        "     (SELECT last_read_at FROM read_status rs WHERE rs.user_id = ? AND rs.channel_id = c.id), "
        "     '1970-01-01')) as unread_count "
        "FROM channels c WHERE c.type = 'text'",
        [UserId]
    ) of
        {ok, Rows} ->
            {ok, [#{channel_id => CId, count => Count} || [CId, Count] <- Rows, Count > 0]};
        {error, _} = Error -> Error
    end.
