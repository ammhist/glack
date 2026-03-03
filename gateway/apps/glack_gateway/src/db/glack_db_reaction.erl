-module(glack_db_reaction).

-include("glack.hrl").

-export([add/3, remove/3, list_by_message/1, list_by_messages/1]).
-export([to_map/1]).

add(MessageId, UserId, Emoji) ->
    Id = glack_uuid:generate(),
    case glack_db:execute(
        "INSERT OR IGNORE INTO reactions (id, message_id, user_id, emoji) VALUES (?, ?, ?, ?)",
        [Id, MessageId, UserId, Emoji]
    ) of
        ok -> {ok, Id};
        {error, _} = Error -> Error
    end.

remove(MessageId, UserId, Emoji) ->
    glack_db:execute(
        "DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?",
        [MessageId, UserId, Emoji]
    ).

list_by_message(MessageId) ->
    case glack_db:query(
        "SELECT id, message_id, user_id, emoji, created_at FROM reactions WHERE message_id = ? ORDER BY created_at",
        [MessageId]
    ) of
        {ok, Rows} -> {ok, [row_to_reaction(R) || R <- Rows]};
        {error, _} = Error -> Error
    end.

list_by_messages(MessageIds) when is_list(MessageIds), length(MessageIds) > 0 ->
    Placeholders = string:join(lists:duplicate(length(MessageIds), "?"), ","),
    Sql = "SELECT id, message_id, user_id, emoji, created_at FROM reactions WHERE message_id IN (" ++ Placeholders ++ ") ORDER BY created_at",
    case glack_db:query(Sql, MessageIds) of
        {ok, Rows} -> {ok, [row_to_reaction(R) || R <- Rows]};
        {error, _} = Error -> Error
    end;
list_by_messages([]) -> {ok, []}.

%% Internal

row_to_reaction([Id, MessageId, UserId, Emoji, CreatedAt]) ->
    #reaction{id = Id, message_id = MessageId, user_id = UserId, emoji = Emoji, created_at = CreatedAt}.

to_map(#reaction{} = R) ->
    #{
        id => R#reaction.id,
        message_id => R#reaction.message_id,
        user_id => R#reaction.user_id,
        emoji => R#reaction.emoji,
        created_at => R#reaction.created_at
    }.
