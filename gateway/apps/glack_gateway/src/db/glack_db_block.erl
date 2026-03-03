-module(glack_db_block).

-export([block/2, unblock/2, is_blocked/2, list_blocked/1]).

block(BlockerId, BlockedId) ->
    glack_db:execute(
        "INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?, ?)",
        [BlockerId, BlockedId]
    ).

unblock(BlockerId, BlockedId) ->
    glack_db:execute(
        "DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?",
        [BlockerId, BlockedId]
    ).

is_blocked(BlockerId, BlockedId) ->
    case glack_db:query(
        "SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?",
        [BlockerId, BlockedId]
    ) of
        {ok, [[1]]} -> true;
        _ -> false
    end.

list_blocked(UserId) ->
    case glack_db:query(
        "SELECT blocked_id, created_at FROM blocks WHERE blocker_id = ? ORDER BY created_at DESC",
        [UserId]
    ) of
        {ok, Rows} -> {ok, [{BId, At} || [BId, At] <- Rows]};
        {error, _} = Error -> Error
    end.
