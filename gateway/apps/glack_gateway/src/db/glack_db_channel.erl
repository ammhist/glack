-module(glack_db_channel).

-include("glack.hrl").

-export([
    create/3,
    create_dm/2,
    find_by_id/1,
    find_by_id_for_user/2,
    list_all/0,
    list_all_for_user/1,
    is_member/2,
    update/2,
    delete/1
]).
-export([to_map/1, to_map_for_user/2]).

create(Name, Type, Description) ->
    Id = glack_uuid:generate(),
    Position = next_position(),
    case glack_db:execute(
        "INSERT INTO channels (id, name, type, is_dm, description, position) VALUES (?, ?, ?, 0, ?, ?)",
        [Id, Name, Type, Description, Position]
    ) of
        ok -> {ok, Id};
        {error, _} = Error -> Error
    end.

create_dm(UserAId, UserBId) when UserAId =:= UserBId ->
    {error, same_user};
create_dm(UserAId, UserBId) ->
    {User1Id, User2Id} = normalize_pair(UserAId, UserBId),
    case glack_db:query(
        "SELECT channel_id FROM dm_channels WHERE user1_id = ? AND user2_id = ?",
        [User1Id, User2Id]
    ) of
        {ok, [[ChannelId]]} ->
            %% Ensure channel exists (handle zombie records)
            case glack_db:query("SELECT 1 FROM channels WHERE id = ?", [ChannelId]) of
                {ok, [[1]]} -> {ok, ChannelId};
                {ok, [[<<"1">>]]} -> {ok, ChannelId};
                _ ->
                    %% Zombie record in dm_channels, clean up and retry
                    glack_db:execute("DELETE FROM dm_channels WHERE channel_id = ?", [ChannelId]),
                    create_dm(UserAId, UserBId)
            end;
        {ok, []} ->
            ChannelId = glack_uuid:generate(),

            Position = next_position(),
            case glack_db:execute(
                "INSERT INTO channels (id, name, type, is_dm, description, position) VALUES (?, ?, ?, 1, ?, ?)",
                [ChannelId, <<"dm">>, <<"text">>, undefined, Position]
            ) of
                ok ->
                    case glack_db:execute(
                        "INSERT INTO dm_channels (channel_id, user1_id, user2_id) VALUES (?, ?, ?)",
                        [ChannelId, User1Id, User2Id]
                    ) of
                        ok -> {ok, ChannelId};
                        {error, _} = Error ->
                            _ = glack_db:execute("DELETE FROM channels WHERE id = ?", [ChannelId]),
                            Error
                    end;
                {error, _} = Error ->
                    Error
            end;
        {error, _} = Error ->
            Error
    end.

find_by_id(Id) ->
    case glack_db:query(
        "SELECT id, name, type, is_dm, description, position, created_at FROM channels WHERE id = ?",
        [Id]
    ) of
        {ok, [[CId, Name, Type, IsDm, Desc, Pos, CreatedAt]]} ->
            {ok, row_to_channel([CId, Name, Type, IsDm, Desc, Pos, CreatedAt])};
        {ok, []} ->
            {error, not_found}
    end.

find_by_id_for_user(UserId, ChannelId) ->
    case find_by_id(ChannelId) of
        {ok, Channel} ->
            case is_member(ChannelId, UserId) of
                true -> {ok, Channel};
                false -> {error, forbidden}
            end;
        {error, _} = Error ->
            Error
    end.

list_all() ->
    case glack_db:query(
        "SELECT id, name, type, is_dm, description, position, created_at FROM channels ORDER BY position",
        []
    ) of
        {ok, Rows} ->
            Channels = [row_to_channel(Row) || Row <- Rows],
            {ok, Channels};
        {error, _} = Error ->
            Error
    end.

list_all_for_user(UserId) ->
    case glack_db:query(
        "SELECT id, name, type, is_dm, description, position, created_at "
        "FROM channels "
        "WHERE is_dm = 0 OR id IN ("
            "SELECT channel_id FROM dm_channels WHERE user1_id = ? OR user2_id = ?"
        ") "
        "ORDER BY is_dm ASC, position ASC, created_at ASC",
        [UserId, UserId]
    ) of
        {ok, Rows} ->
            {ok, [row_to_channel(Row) || Row <- Rows]};
        {error, _} = Error ->
            Error
    end.

is_member(ChannelId, UserId) ->
    case glack_db:query("SELECT is_dm FROM channels WHERE id = ?", [ChannelId]) of
        {ok, [[IsDm]]} when IsDm =:= 0 ->
            true;
        {ok, [[IsDm]]} when IsDm =:= <<"0">> ->
            true;
        {ok, [[_]]} ->
            case glack_db:query(
                "SELECT 1 FROM dm_channels WHERE channel_id = ? AND (user1_id = ? OR user2_id = ?) LIMIT 1",
                [ChannelId, UserId, UserId]
            ) of
                {ok, [[1]]} -> true;
                {ok, [[<<"1">>]]} -> true;
                _ -> false
            end;
        _ ->
            false
    end.

update(Id, Updates) ->
    %% Build dynamic UPDATE query
    Fields = maps:to_list(Updates),
    SetClauses = [io_lib:format("~s = ?", [Key]) || {Key, _} <- Fields],
    Values = [Value || {_, Value} <- Fields] ++ [Id],
    Sql = io_lib:format("UPDATE channels SET ~s WHERE id = ?", [string:join(SetClauses, ", ")]),
    glack_db:execute(lists:flatten(Sql), Values).

delete(Id) ->
    glack_db:execute("DELETE FROM channels WHERE id = ?", [Id]).

to_map(#channel{} = Channel) ->
    #{
        id => Channel#channel.id,
        name => Channel#channel.name,
        type => channel_type(Channel),
        description => Channel#channel.description,
        position => Channel#channel.position,
        created_at => Channel#channel.created_at
    }.

to_map_for_user(#channel{} = Channel, UserId) ->
    Base = to_map(Channel),
    case Channel#channel.is_dm of
        1 ->
            case get_dm_partner(Channel#channel.id, UserId) of
                {ok, Partner} ->
                    Base#{
                        dm_user => glack_db_user:to_public_map(Partner),
                        name => Partner#user.display_name
                    };
                _ ->
                    Base
            end;
        _ ->
            Base
    end.

%% Internal helpers

next_position() ->
    {ok, Rows} = glack_db:query("SELECT COALESCE(MAX(position), -1) + 1 FROM channels", []),
    case Rows of
        [[null]] -> 0;
        [[Pos]] when is_integer(Pos) -> Pos;
        [[Pos]] when is_binary(Pos) -> binary_to_integer(Pos);
        _ -> 0
    end.

normalize_pair(A, B) ->
    case A =< B of
        true -> {A, B};
        false -> {B, A}
    end.

row_to_channel([Id, Name, Type, IsDm, Desc, Pos, CreatedAt]) ->
    #channel{
        id = Id,
        name = Name,
        type = binary_to_atom(Type, utf8),
        is_dm = normalize_int(IsDm),
        description = Desc,
        position = normalize_pos(Pos),
        created_at = CreatedAt
    }.

normalize_int(V) when is_integer(V) ->
    V;
normalize_int(V) when is_binary(V) ->
    try binary_to_integer(V) catch _:_ -> 0 end;
normalize_int(_) ->
    0.

normalize_pos(V) when is_integer(V) ->
    V;
normalize_pos(V) when is_binary(V) ->
    try binary_to_integer(V) catch _:_ -> 0 end;
normalize_pos(_) ->
    0.

channel_type(#channel{is_dm = 1}) ->
    dm;
channel_type(#channel{type = Type}) ->
    Type.

get_dm_partner(ChannelId, UserId) ->
    case glack_db:query(
        "SELECT CASE WHEN user1_id = ? THEN user2_id ELSE user1_id END "
        "FROM dm_channels "
        "WHERE channel_id = ? AND (user1_id = ? OR user2_id = ?) "
        "LIMIT 1",
        [UserId, ChannelId, UserId, UserId]
    ) of
        {ok, [[PartnerId]]} ->
            glack_db_user:find_by_id(PartnerId);
        _ ->
            {error, not_found}
    end.
