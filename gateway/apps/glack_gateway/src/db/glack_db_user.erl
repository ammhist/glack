-module(glack_db_user).

-include("glack.hrl").

-export([
    create/3,
    find_by_id/1,
    find_by_username/1,
    list_all/0,
    set_admin/2,
    set_banned/2,
    count_admins/0,
    update_profile/3,
    update_password_hash/2
]).
-export([to_map/1, to_public_map/1]).

create(Username, DisplayName, PasswordHash) ->
    Id = glack_uuid:generate(),
    case glack_db:execute(
        "INSERT INTO users (id, username, display_name, password_hash, is_admin) VALUES (?, ?, ?, ?, ?)",
        [Id, Username, DisplayName, PasswordHash, 0]
    ) of
        ok -> {ok, Id};
        {error, _} = Error -> Error
    end.

find_by_id(Id) ->
    case glack_db:query(
        "SELECT id, username, display_name, password_hash, is_admin, is_banned, avatar_url, created_at FROM users WHERE id = ?",
        [Id]
    ) of
        {ok, [[UId, Username, DisplayName, Hash, IsAdmin, IsBanned, Avatar, CreatedAt]]} ->
            {ok, #user{
                id = UId,
                username = Username,
                display_name = DisplayName,
                password_hash = Hash,
                is_admin = IsAdmin,
                is_banned = IsBanned,
                avatar_url = Avatar,
                created_at = CreatedAt
            }};
        {ok, []} ->
            {error, not_found}
    end.

find_by_username(Username) ->
    case glack_db:query(
        "SELECT id, username, display_name, password_hash, is_admin, is_banned, avatar_url, created_at FROM users WHERE username = ?",
        [Username]
    ) of
        {ok, [[Id, UName, DisplayName, Hash, IsAdmin, IsBanned, Avatar, CreatedAt]]} ->
            {ok, #user{
                id = Id,
                username = UName,
                display_name = DisplayName,
                password_hash = Hash,
                is_admin = IsAdmin,
                is_banned = IsBanned,
                avatar_url = Avatar,
                created_at = CreatedAt
            }};
        {ok, []} ->
            {error, not_found}
    end.

list_all() ->
    case glack_db:query(
        "SELECT id, username, display_name, password_hash, is_admin, is_banned, avatar_url, created_at FROM users ORDER BY username",
        []
    ) of
        {ok, Rows} ->
            Users = lists:map(
                fun([Id, Username, DisplayName, Hash, IsAdmin, IsBanned, Avatar, CreatedAt]) ->
                    #user{
                        id = Id,
                        username = Username,
                        display_name = DisplayName,
                        password_hash = Hash,
                        is_admin = IsAdmin,
                        is_banned = IsBanned,
                        avatar_url = Avatar,
                        created_at = CreatedAt
                    }
                end,
                Rows
            ),
            {ok, Users};
        {error, _} = Error ->
            Error
    end.

set_admin(UserId, IsAdmin) ->
    Value = case IsAdmin of
        true -> 1;
        false -> 0;
        1 -> 1;
        _ -> 0
    end,
    glack_db:execute(
        "UPDATE users SET is_admin = ? WHERE id = ?",
        [Value, UserId]
    ).

set_banned(UserId, IsBanned) ->
    Value = case IsBanned of
        true -> 1;
        false -> 0;
        1 -> 1;
        _ -> 0
    end,
    glack_db:execute(
        "UPDATE users SET is_banned = ? WHERE id = ?",
        [Value, UserId]
    ).

count_admins() ->
    case glack_db:query("SELECT COUNT(*) FROM users WHERE is_admin = 1", []) of
        {ok, [[Count]]} -> {ok, Count};
        {ok, _} -> {ok, 0};
        {error, _} = Error -> Error
    end.

update_profile(UserId, DisplayName, AvatarUrl) ->
    glack_db:execute(
        "UPDATE users SET display_name = ?, avatar_url = ? WHERE id = ?",
        [DisplayName, AvatarUrl, UserId]
    ).

update_password_hash(UserId, PasswordHash) ->
    glack_db:execute(
        "UPDATE users SET password_hash = ? WHERE id = ?",
        [PasswordHash, UserId]
    ).

to_map(#user{} = User) ->
    #{
        id => User#user.id,
        username => User#user.username,
        display_name => User#user.display_name,
        is_admin => User#user.is_admin =:= 1,
        is_banned => User#user.is_banned =:= 1,
        avatar_url => User#user.avatar_url,
        created_at => User#user.created_at
    }.

to_public_map(#user{} = User) ->
    #{
        id => User#user.id,
        username => User#user.username,
        display_name => User#user.display_name,
        is_admin => User#user.is_admin =:= 1,
        is_banned => User#user.is_banned =:= 1,
        avatar_url => User#user.avatar_url
    }.
