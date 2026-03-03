-module(glack_db_pin).

-include("glack.hrl").

-export([pin/3, unpin/2, list_by_channel/1, is_pinned/2]).
-export([to_map/1]).

pin(ChannelId, MessageId, PinnedBy) ->
    Id = glack_uuid:generate(),
    case glack_db:execute(
        "INSERT OR IGNORE INTO pins (id, channel_id, message_id, pinned_by) VALUES (?, ?, ?, ?)",
        [Id, ChannelId, MessageId, PinnedBy]
    ) of
        ok -> {ok, Id};
        {error, _} = Error -> Error
    end.

unpin(ChannelId, MessageId) ->
    glack_db:execute(
        "DELETE FROM pins WHERE channel_id = ? AND message_id = ?",
        [ChannelId, MessageId]
    ).

list_by_channel(ChannelId) ->
    case glack_db:query(
        "SELECT p.id, p.channel_id, p.message_id, p.pinned_by, p.created_at "
        "FROM pins p WHERE p.channel_id = ? ORDER BY p.created_at DESC",
        [ChannelId]
    ) of
        {ok, Rows} ->
            {ok, [#pin{id=Id, channel_id=CId, message_id=MId, pinned_by=By, created_at=At}
                  || [Id, CId, MId, By, At] <- Rows]};
        {error, _} = Error -> Error
    end.

is_pinned(ChannelId, MessageId) ->
    case glack_db:query(
        "SELECT 1 FROM pins WHERE channel_id = ? AND message_id = ?",
        [ChannelId, MessageId]
    ) of
        {ok, [[1]]} -> true;
        _ -> false
    end.

to_map(#pin{} = P) ->
    #{
        id => P#pin.id,
        channel_id => P#pin.channel_id,
        message_id => P#pin.message_id,
        pinned_by => P#pin.pinned_by,
        created_at => P#pin.created_at
    }.
