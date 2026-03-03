-module(glack_role_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, #{action := Action} = State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Action, Req),
    {ok, Req2, State}.

%% GET /api/roles — list all roles (any authenticated user)
handle(<<"GET">>, list, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, _User} ->
            case glack_db_role:list_all() of
                {ok, Roles} ->
                    glack_json:reply(200, #{roles => [glack_db_role:to_map(R) || R <- Roles]}, Req);
                {error, _} ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to fetch roles">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% POST /api/roles — create role (admin or manage_roles)
handle(<<"POST">>, list, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_permissions:has(User, <<"manage_roles">>) of
                true ->
                    {ok, Body, Req2} = cowboy_req:read_body(Req),
                    case glack_json:decode(Body) of
                        #{<<"name">> := Name} = Data when byte_size(Name) > 0 ->
                            Color = maps:get(<<"color">>, Data, <<"#99aab5">>),
                            Permissions = maps:get(<<"permissions">>, Data, []),
                            case glack_db_role:create(Name, Color, Permissions) of
                                {ok, RoleId} ->
                                    {ok, Role} = glack_db_role:find_by_id(RoleId),
                                    RoleMap = glack_db_role:to_map(Role),
                                    glack_presence_server:broadcast(#{
                                        type => role_create,
                                        role => RoleMap
                                    }),
                                    glack_json:reply(201, #{role => RoleMap}, Req2);
                                {error, _} ->
                                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to create role">>, Req2)
                            end;
                        _ ->
                            glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing name">>, Req)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Requires manage_roles permission">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% GET /api/roles/:id
handle(<<"GET">>, detail, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, _User} ->
            RoleId = cowboy_req:binding(id, Req),
            case glack_db_role:find_by_id(RoleId) of
                {ok, Role} ->
                    glack_json:reply(200, #{role => glack_db_role:to_map(Role)}, Req);
                {error, not_found} ->
                    glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Role not found">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% PATCH /api/roles/:id
handle(<<"PATCH">>, detail, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_permissions:has(User, <<"manage_roles">>) of
                true ->
                    RoleId = cowboy_req:binding(id, Req),
                    {ok, Body, Req2} = cowboy_req:read_body(Req),
                    Updates = glack_json:decode(Body),
                    case glack_db_role:find_by_id(RoleId) of
                        {ok, _} ->
                            case glack_db_role:update(RoleId, Updates) of
                                ok ->
                                    {ok, Updated} = glack_db_role:find_by_id(RoleId),
                                    RoleMap = glack_db_role:to_map(Updated),
                                    glack_presence_server:broadcast(#{
                                        type => role_update,
                                        role => RoleMap
                                    }),
                                    glack_json:reply(200, #{role => RoleMap}, Req2);
                                {error, _} ->
                                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to update role">>, Req2)
                            end;
                        {error, not_found} ->
                            glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Role not found">>, Req2)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Requires manage_roles permission">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% DELETE /api/roles/:id
handle(<<"DELETE">>, detail, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_permissions:has(User, <<"manage_roles">>) of
                true ->
                    RoleId = cowboy_req:binding(id, Req),
                    case glack_db_role:find_by_id(RoleId) of
                        {ok, _} ->
                            case glack_db_role:delete(RoleId) of
                                ok ->
                                    glack_presence_server:broadcast(#{
                                        type => role_delete,
                                        role_id => RoleId
                                    }),
                                    glack_json:reply(200, #{success => true}, Req);
                                {error, _} ->
                                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to delete role">>, Req)
                            end;
                        {error, not_found} ->
                            glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Role not found">>, Req)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Requires manage_roles permission">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, _, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
