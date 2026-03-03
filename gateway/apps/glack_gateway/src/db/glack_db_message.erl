-module(glack_db_message).

-include("glack.hrl").

-export([create/3, create/4, create/5, find_by_id/1, list_by_channel/2, list_by_channel/3, delete/1]).
-export([update_content/2, soft_delete/1, search/3]).
-export([list_thread_replies/2, thread_summary/1]).
-export([to_map/1, to_map_with_user/2]).

-define(SELECT_COLS, "id, channel_id, user_id, content, created_at, edited_at, deleted, reply_to_id, thread_id").

create(ChannelId, UserId, Content) ->
    create(ChannelId, UserId, Content, undefined, undefined).

create(ChannelId, UserId, Content, ReplyToId) ->
    create(ChannelId, UserId, Content, ReplyToId, undefined).

create(ChannelId, UserId, Content, ReplyToId, ThreadId) ->
    Id = glack_uuid:generate(),
    {Sql, Params} = case {ReplyToId, ThreadId} of
        {undefined, undefined} ->
            {"INSERT INTO messages (id, channel_id, user_id, content) VALUES (?, ?, ?, ?)",
             [Id, ChannelId, UserId, Content]};
        {_, undefined} ->
            {"INSERT INTO messages (id, channel_id, user_id, content, reply_to_id) VALUES (?, ?, ?, ?, ?)",
             [Id, ChannelId, UserId, Content, ReplyToId]};
        {undefined, _} ->
            {"INSERT INTO messages (id, channel_id, user_id, content, thread_id) VALUES (?, ?, ?, ?, ?)",
             [Id, ChannelId, UserId, Content, ThreadId]};
        {_, _} ->
            {"INSERT INTO messages (id, channel_id, user_id, content, reply_to_id, thread_id) VALUES (?, ?, ?, ?, ?, ?)",
             [Id, ChannelId, UserId, Content, ReplyToId, ThreadId]}
    end,
    case glack_db:execute(Sql, Params) of
        ok ->
            find_by_id(Id);
        {error, _} = Error ->
            Error
    end.

find_by_id(Id) ->
    case glack_db:query(
        "SELECT " ++ ?SELECT_COLS ++ " FROM messages WHERE id = ?",
        [Id]
    ) of
        {ok, [Row]} ->
            {ok, row_to_message(Row)};
        {ok, []} ->
            {error, not_found}
    end.

list_by_channel(ChannelId, Limit) ->
    list_by_channel(ChannelId, Limit, undefined).

list_by_channel(ChannelId, Limit, Before) ->
    {Sql, Params} = case Before of
        undefined ->
            {"SELECT " ++ ?SELECT_COLS ++ " FROM messages WHERE channel_id = ? AND deleted = 0 ORDER BY created_at DESC LIMIT ?",
             [ChannelId, Limit]};
        BeforeId ->
            case glack_db:query("SELECT created_at FROM messages WHERE id = ?", [BeforeId]) of
                {ok, [[BeforeCreatedAt]]} ->
                    {"SELECT " ++ ?SELECT_COLS ++ " FROM messages WHERE channel_id = ? AND created_at < ? AND deleted = 0 ORDER BY created_at DESC LIMIT ?",
                     [ChannelId, BeforeCreatedAt, Limit]};
                _ ->
                    {"SELECT " ++ ?SELECT_COLS ++ " FROM messages WHERE channel_id = ? AND deleted = 0 ORDER BY created_at DESC LIMIT ?",
                     [ChannelId, Limit]}
            end
    end,
    case glack_db:query(Sql, Params) of
        {ok, Rows} ->
            Messages = [row_to_message(R) || R <- Rows],
            {ok, lists:reverse(Messages)};
        {error, _} = Error ->
            Error
    end.

update_content(Id, NewContent) ->
    glack_db:execute(
        "UPDATE messages SET content = ?, edited_at = datetime('now') WHERE id = ?",
        [NewContent, Id]
    ).

soft_delete(Id) ->
    glack_db:execute(
        "UPDATE messages SET deleted = 1, content = '' WHERE id = ?",
        [Id]
    ).

delete(Id) ->
    glack_db:execute("DELETE FROM messages WHERE id = ?", [Id]).

search(Query, ChannelId, Limit) ->
    {Sql, Params} = case ChannelId of
        undefined ->
            {"SELECT m." ++ ?SELECT_COLS ++ " "
             "FROM messages_fts fts JOIN messages m ON fts.message_id = m.id "
             "WHERE messages_fts MATCH ? AND m.deleted = 0 "
             "ORDER BY m.created_at DESC LIMIT ?",
             [Query, Limit]};
        _ ->
            {"SELECT m." ++ ?SELECT_COLS ++ " "
             "FROM messages_fts fts JOIN messages m ON fts.message_id = m.id "
             "WHERE messages_fts MATCH ? AND fts.channel_id = ? AND m.deleted = 0 "
             "ORDER BY m.created_at DESC LIMIT ?",
             [Query, ChannelId, Limit]}
    end,
    case glack_db:query(Sql, Params) of
        {ok, Rows} -> {ok, [row_to_message(R) || R <- Rows]};
        {error, _} = Error -> Error
    end.

%% Internal

row_to_message([Id, CId, UserId, Content, CreatedAt, EditedAt, Deleted, ReplyToId, ThreadId]) ->
    #message{
        id = Id,
        channel_id = CId,
        user_id = UserId,
        content = Content,
        created_at = CreatedAt,
        edited_at = null_to_undefined(EditedAt),
        deleted = case Deleted of null -> 0; D -> D end,
        reply_to_id = null_to_undefined(ReplyToId),
        thread_id = null_to_undefined(ThreadId)
    }.

null_to_undefined(null) -> undefined;
null_to_undefined(V) -> V.

to_map(#message{} = Message) ->
    Base = #{
        id => Message#message.id,
        channel_id => Message#message.channel_id,
        user_id => Message#message.user_id,
        content => Message#message.content,
        created_at => Message#message.created_at,
        deleted => (Message#message.deleted =:= 1)
    },
    Base1 = case Message#message.edited_at of
        undefined -> Base;
        EditedAt -> Base#{edited_at => EditedAt}
    end,
    Base2 = case Message#message.reply_to_id of
        undefined -> Base1;
        ReplyToId -> Base1#{reply_to_id => ReplyToId}
    end,
    Base3 = case Message#message.thread_id of
        undefined -> Base2;
        ThreadId -> Base2#{thread_id => ThreadId}
    end,
    Base3.

to_map_with_user(#message{} = Message, User) ->
    Map = to_map(Message),
    Map#{user => glack_db_user:to_public_map(User)}.

%% List all replies in a thread (thread_id = root message id)
list_thread_replies(ThreadId, Limit) ->
    case glack_db:query(
        "SELECT " ++ ?SELECT_COLS ++ " FROM messages WHERE thread_id = ? AND deleted = 0 ORDER BY created_at ASC LIMIT ?",
        [ThreadId, Limit]
    ) of
        {ok, Rows} ->
            {ok, [row_to_message(R) || R <- Rows]};
        {error, _} = Error ->
            Error
    end.

%% Get reply count and latest reply timestamp for a thread root
thread_summary(ThreadId) ->
    case glack_db:query(
        "SELECT COUNT(*), MAX(created_at) FROM messages WHERE thread_id = ? AND deleted = 0",
        [ThreadId]
    ) of
        {ok, [[Count, LatestAt]]} when Count > 0 ->
            {ok, #{reply_count => Count, latest_reply_at => LatestAt}};
        {ok, _} ->
            {ok, #{reply_count => 0}};
        {error, _} = Error ->
            Error
    end.
