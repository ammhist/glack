-module(glack_channel_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, #{action := Action} = State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Action, Req),
    {ok, Req2, State}.

handle(<<"GET">>, list_or_create, Req) ->
    %% List channels visible to current user (includes own DMs)
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_db_channel:list_all_for_user(User#user.id) of
                {ok, Channels} ->
                    ChannelMaps = [glack_db_channel:to_map_for_user(C, User#user.id) || C <- Channels],
                    glack_json:reply(200, #{channels => ChannelMaps}, Req);
                {error, _} ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to fetch channels">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(<<"POST">>, list_or_create, Req) ->
    %% Create a new channel (admin or manage_channels)
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_permissions:has(User, <<"manage_channels">>) of
                true ->
                    {ok, Body, Req2} = cowboy_req:read_body(Req),
                    case glack_json:decode(Body) of
                        #{<<"name">> := Name, <<"type">> := Type} = Data when Type =:= <<"text">>; Type =:= <<"voice">>; Type =:= <<"whiteboard">> ->
                            Description = maps:get(<<"description">>, Data, undefined),
                            case glack_db_channel:create(Name, Type, Description) of
                                {ok, ChannelId} ->
                                    {ok, Channel} = glack_db_channel:find_by_id(ChannelId),
                                    ChannelMap = glack_db_channel:to_map(Channel),
                                    %% Broadcast channel creation
                                    glack_presence_server:broadcast(#{
                                        type => channel_create,
                                        channel => ChannelMap
                                    }),
                                    glack_json:reply(201, #{channel => ChannelMap}, Req2);
                                {error, _} ->
                                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to create channel">>, Req2)
                            end;
                        _ ->
                            glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing name or type (text/voice/whiteboard)">>, Req)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Requires manage_channels permission">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(<<"GET">>, get_or_update, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ChannelId = cowboy_req:binding(id, Req),
            case glack_db_channel:find_by_id_for_user(User#user.id, ChannelId) of
                {ok, Channel} ->
                    glack_json:reply(200, #{channel => glack_db_channel:to_map_for_user(Channel, User#user.id)}, Req);
                {error, forbidden} ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"No access to channel">>, Req);
                {error, not_found} ->
                    glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Channel not found">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(<<"PATCH">>, get_or_update, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_permissions:has(User, <<"manage_channels">>) of
                true ->
                    ChannelId = cowboy_req:binding(id, Req),
                    {ok, Body, Req2} = cowboy_req:read_body(Req),
                    Updates = glack_json:decode(Body),
                    case glack_db_channel:find_by_id(ChannelId) of
                        {ok, #channel{is_dm = 1}} ->
                            glack_json:error_reply(403, <<"FORBIDDEN">>, <<"DM channels cannot be edited">>, Req2);
                        {ok, _Channel} ->
                            case glack_db_channel:update(ChannelId, Updates) of
                                ok ->
                                    {ok, Updated} = glack_db_channel:find_by_id(ChannelId),
                                    ChannelMap = glack_db_channel:to_map(Updated),
                                    glack_presence_server:broadcast(#{
                                        type => channel_update,
                                        channel => ChannelMap
                                    }),
                                    glack_json:reply(200, #{channel => ChannelMap}, Req2);
                                {error, _} ->
                                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to update channel">>, Req2)
                            end;
                        {error, not_found} ->
                            glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Channel not found">>, Req2)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Requires manage_channels permission">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(<<"DELETE">>, get_or_update, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_permissions:has(User, <<"manage_channels">>) of
                true ->
                    ChannelId = cowboy_req:binding(id, Req),
                    case glack_db_channel:find_by_id(ChannelId) of
                        {ok, #channel{is_dm = 1}} ->
                            glack_json:error_reply(403, <<"FORBIDDEN">>, <<"DM channels cannot be deleted">>, Req);
                        {ok, _Channel} ->
                            case glack_db_channel:delete(ChannelId) of
                                ok ->
                                    glack_presence_server:broadcast(#{
                                        type => channel_delete,
                                        channel_id => ChannelId
                                    }),
                                    glack_json:reply(200, #{success => true}, Req);
                                {error, _} ->
                                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to delete channel">>, Req)
                            end;
                        {error, not_found} ->
                            glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Channel not found">>, Req)
                    end;
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Requires manage_channels permission">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, _, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
