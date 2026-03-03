-module(glack_db_role).

-include("glack.hrl").

-export([
    create/3,
    find_by_id/1,
    list_all/0,
    update/2,
    delete/1,
    get_roles_for_user/1,
    get_permissions_for_user/1,
    assign_to_user/2,
    remove_from_user/2,
    to_map/1
]).

create(Name, Color, Permissions) ->
    Id = glack_uuid:generate(),
    PermsJson = jiffy:encode(Permissions),
    case glack_db:execute(
        "INSERT INTO roles (id, name, color, permissions) VALUES (?, ?, ?, ?)",
        [Id, Name, Color, PermsJson]
    ) of
        ok -> {ok, Id};
        {error, _} = Error -> Error
    end.

find_by_id(Id) ->
    case glack_db:query(
        "SELECT id, name, color, permissions, position, created_at FROM roles WHERE id = ?",
        [Id]
    ) of
        {ok, [[RId, Name, Color, Perms, Position, CreatedAt]]} ->
            {ok, #role{
                id = RId,
                name = Name,
                color = Color,
                permissions = Perms,
                position = Position,
                created_at = CreatedAt
            }};
        {ok, []} ->
            {error, not_found}
    end.

list_all() ->
    case glack_db:query(
        "SELECT id, name, color, permissions, position, created_at FROM roles ORDER BY position DESC, name ASC",
        []
    ) of
        {ok, Rows} ->
            Roles = lists:map(fun row_to_role/1, Rows),
            {ok, Roles};
        {error, _} = Error ->
            Error
    end.

update(Id, Updates) ->
    Fields = maps:to_list(Updates),
    {SetClauses, Values} = lists:unzip(lists:filtermap(
        fun({<<"name">>, V}) -> {true, {"name = ?", V}};
           ({<<"color">>, V}) -> {true, {"color = ?", V}};
           ({<<"permissions">>, V}) when is_list(V) ->
               {true, {"permissions = ?", jiffy:encode(V)}};
           ({<<"permissions">>, V}) when is_binary(V) ->
               {true, {"permissions = ?", V}};
           ({<<"position">>, V}) -> {true, {"position = ?", V}};
           (_) -> false
        end,
        Fields
    )),
    case SetClauses of
        [] -> ok;
        _ ->
            Sql = "UPDATE roles SET " ++ string:join(SetClauses, ", ") ++ " WHERE id = ?",
            glack_db:execute(Sql, Values ++ [Id])
    end.

delete(Id) ->
    glack_db:execute("DELETE FROM roles WHERE id = ?", [Id]).

get_roles_for_user(UserId) ->
    case glack_db:query(
        "SELECT r.id, r.name, r.color, r.permissions, r.position, r.created_at "
        "FROM roles r "
        "JOIN user_roles ur ON ur.role_id = r.id "
        "WHERE ur.user_id = ? "
        "ORDER BY r.position DESC, r.name ASC",
        [UserId]
    ) of
        {ok, Rows} ->
            Roles = lists:map(fun row_to_role/1, Rows),
            {ok, Roles};
        {error, _} = Error ->
            Error
    end.

get_permissions_for_user(UserId) ->
    case get_roles_for_user(UserId) of
        {ok, Roles} ->
            AllPerms = lists:flatmap(
                fun(#role{permissions = PermsJson}) ->
                    case jiffy:decode(PermsJson, [return_maps]) of
                        Perms when is_list(Perms) -> Perms;
                        _ -> []
                    end
                end,
                Roles
            ),
            Deduped = lists:usort(AllPerms),
            {ok, Deduped};
        {error, _} = Error ->
            Error
    end.

assign_to_user(RoleId, UserId) ->
    case glack_db:execute(
        "INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)",
        [UserId, RoleId]
    ) of
        ok -> ok;
        {error, _} = Error -> Error
    end.

remove_from_user(RoleId, UserId) ->
    glack_db:execute(
        "DELETE FROM user_roles WHERE user_id = ? AND role_id = ?",
        [UserId, RoleId]
    ).

to_map(#role{} = Role) ->
    Perms = case jiffy:decode(Role#role.permissions, [return_maps]) of
        P when is_list(P) -> P;
        _ -> []
    end,
    #{
        id => Role#role.id,
        name => Role#role.name,
        color => Role#role.color,
        permissions => Perms,
        position => Role#role.position,
        created_at => Role#role.created_at
    }.

%% Internal

row_to_role([Id, Name, Color, Perms, Position, CreatedAt]) ->
    #role{
        id = Id,
        name = Name,
        color = Color,
        permissions = Perms,
        position = Position,
        created_at = CreatedAt
    }.
