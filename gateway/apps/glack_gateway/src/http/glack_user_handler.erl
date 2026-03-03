-module(glack_user_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, #{action := Action} = State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Action, Req),
    {ok, Req2, State};
init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, list, Req),
    {ok, Req2, State}.

%% GET /api/users - List all users (for mentions autocomplete)
handle(<<"GET">>, list, Req) ->
    case glack_auth:require_auth(Req, fun(_User) -> {ok, ok} end) of
        {ok, ok} ->
            case glack_db_user:list_all() of
                {ok, Users} ->
                    UserMaps = lists:map(
                        fun(U) ->
                            BaseMap = glack_db_user:to_public_map(U),
                            {ok, Roles} = glack_db_role:get_roles_for_user(U#user.id),
                            BaseMap#{<<"roles">> => [glack_db_role:to_map(R) || R <- Roles]}
                        end,
                        Users
                    ),
                    glack_json:reply(200, #{users => UserMaps}, Req);
                {error, _} ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to fetch users">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% PATCH /api/users/:id/admin {"is_admin": true|false}
handle(<<"PATCH">>, set_admin, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, #user{is_admin = 1, id = RequesterId}} ->
            TargetUserId = cowboy_req:binding(id, Req),
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"is_admin">> := IsAdmin} when is_boolean(IsAdmin) ->
                    case {RequesterId =:= TargetUserId, IsAdmin} of
                        {true, false} ->
                            case glack_db_user:count_admins() of
                                {ok, Count} when Count =< 1 ->
                                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Cannot remove the last admin">>, Req2);
                                _ ->
                                    update_admin(TargetUserId, IsAdmin, Req2)
                            end;
                        _ ->
                            update_admin(TargetUserId, IsAdmin, Req2)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing is_admin boolean">>, Req2)
            end;
        {ok, _} ->
            glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Admin only">>, Req);
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% PATCH /api/users/me/profile {"display_name": "...", "avatar_url": "..."}
handle(<<"PATCH">>, update_me_profile, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                Data = #{<<"display_name">> := DisplayName} when is_binary(DisplayName), byte_size(DisplayName) > 0 ->
                    AvatarRaw = maps:get(<<"avatar_url">>, Data, <<>>),
                    AvatarUrl = normalize_avatar_url(AvatarRaw),
                    case glack_db_user:update_profile(User#user.id, DisplayName, AvatarUrl) of
                        ok ->
                            case glack_db_user:find_by_id(User#user.id) of
                                {ok, UpdatedUser} ->
                                    glack_json:reply(200, #{user => glack_db_user:to_map(UpdatedUser)}, Req2);
                                {error, _} ->
                                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to load updated user">>, Req2)
                            end;
                        {error, _} ->
                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to update profile">>, Req2)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"display_name is required">>, Req2)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% PATCH /api/users/me/password {"current_password":"...", "new_password":"..."}
handle(<<"PATCH">>, update_me_password, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"current_password">> := CurrentPassword, <<"new_password">> := NewPassword}
                    when is_binary(CurrentPassword), is_binary(NewPassword) ->
                    case byte_size(NewPassword) >= 6 of
                        false ->
                            glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"New password must be at least 6 characters">>, Req2);
                        true ->
                            case glack_password:verify(CurrentPassword, User#user.password_hash) of
                                false ->
                                    glack_json:error_reply(401, <<"INVALID_CREDENTIALS">>, <<"Current password is incorrect">>, Req2);
                                true ->
                                    NewHash = glack_password:hash(NewPassword),
                                    case glack_db_user:update_password_hash(User#user.id, NewHash) of
                                        ok ->
                                            glack_json:reply(200, #{success => true}, Req2);
                                        {error, _} ->
                                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to update password">>, Req2)
                                    end
                            end
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing current_password or new_password">>, Req2)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% POST /api/users/:id/roles — assign role to user
handle(<<"POST">>, assign_role, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_permissions:has(User, <<"manage_roles">>) of
                true ->
                    TargetUserId = cowboy_req:binding(id, Req),
                    {ok, Body, Req2} = cowboy_req:read_body(Req),
                    case glack_json:decode(Body) of
                        #{<<"role_id">> := RoleId} ->
                            case glack_db_role:find_by_id(RoleId) of
                                {ok, Role} ->
                                    case glack_db_role:assign_to_user(RoleId, TargetUserId) of
                                        ok ->
                                            RoleMap = glack_db_role:to_map(Role),
                                            glack_presence_server:broadcast(#{
                                                type => role_member_add,
                                                user_id => TargetUserId,
                                                role => RoleMap
                                            }),
                                            glack_json:reply(200, #{success => true, role => RoleMap}, Req2);
                                        {error, _} ->
                                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to assign role">>, Req2)
                                    end;
                                {error, not_found} ->
                                    glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Role not found">>, Req2)
                            end;
                        _ ->
                            glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing role_id">>, Req)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Requires manage_roles permission">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% DELETE /api/users/:id/roles/:role_id — remove role from user
handle(<<"DELETE">>, remove_role, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_permissions:has(User, <<"manage_roles">>) of
                true ->
                    TargetUserId = cowboy_req:binding(id, Req),
                    RoleId = cowboy_req:binding(role_id, Req),
                    case glack_db_role:remove_from_user(RoleId, TargetUserId) of
                        ok ->
                            glack_presence_server:broadcast(#{
                                type => role_member_remove,
                                user_id => TargetUserId,
                                role_id => RoleId
                            }),
                            glack_json:reply(200, #{success => true}, Req);
                        {error, _} ->
                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to remove role">>, Req)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Requires manage_roles permission">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% PATCH /api/users/:id/ban {"is_banned": true|false}
handle(<<"PATCH">>, ban, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, #user{is_admin = 1}} ->
            TargetUserId = cowboy_req:binding(id, Req),
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"is_banned">> := IsBanned} when is_boolean(IsBanned) ->
                    case glack_db_user:set_banned(TargetUserId, IsBanned) of
                        ok ->
                            case IsBanned of
                                true -> glack_presence_server:kick_user(TargetUserId);
                                false -> ok
                            end,
                            case glack_db_user:find_by_id(TargetUserId) of
                                {ok, UpdatedUser} ->
                                    UserMap = glack_db_user:to_public_map(UpdatedUser),
                                    glack_presence_server:broadcast(#{type => user_update, user => UserMap}),
                                    glack_json:reply(200, #{user => UserMap}, Req2);
                                {error, not_found} ->
                                    glack_json:error_reply(404, <<"NOT_FOUND">>, <<"User not found">>, Req2)
                            end;
                        {error, _} ->
                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to update ban status">>, Req2)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing is_banned boolean">>, Req2)
            end;
        {ok, _} ->
            glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Admin only">>, Req);
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% POST /api/users/:id/kick
handle(<<"POST">>, kick, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, #user{is_admin = 1}} ->
            TargetUserId = cowboy_req:binding(id, Req),
            glack_presence_server:kick_user(TargetUserId),
            glack_json:reply(200, #{success => true}, Req);
        {ok, _} ->
            glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Admin only">>, Req);
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, _, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).

normalize_avatar_url(undefined) ->
    <<>>;
normalize_avatar_url(null) ->
    <<>>;
normalize_avatar_url(AvatarUrl) when is_binary(AvatarUrl) ->
    AvatarUrl;
normalize_avatar_url(_) ->
    <<>>.

update_admin(TargetUserId, IsAdmin, Req) ->
    case glack_db_user:set_admin(TargetUserId, IsAdmin) of
        ok ->
            case glack_db_user:find_by_id(TargetUserId) of
                {ok, User} ->
                    glack_json:reply(200, #{user => glack_db_user:to_public_map(User)}, Req);
                {error, not_found} ->
                    glack_json:error_reply(404, <<"NOT_FOUND">>, <<"User not found">>, Req)
            end;
        {error, _} ->
            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to update admin role">>, Req)
    end.
