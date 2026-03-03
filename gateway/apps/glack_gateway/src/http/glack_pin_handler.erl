-module(glack_pin_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Req),
    {ok, Req2, State}.

%% GET /api/channels/:channel_id/pins
handle(<<"GET">>, Req) ->
    ChannelId = cowboy_req:binding(channel_id, Req),
    case glack_db_pin:list_by_channel(ChannelId) of
        {ok, Pins} ->
            PinMaps = lists:map(
                fun(Pin) ->
                    PinMap = glack_db_pin:to_map(Pin),
                    case glack_db_message:find_by_id(Pin#pin.message_id) of
                        {ok, Msg} ->
                            MsgMap = case glack_db_user:find_by_id(Msg#message.user_id) of
                                {ok, User} -> glack_db_message:to_map_with_user(Msg, User);
                                {error, _} -> glack_db_message:to_map(Msg)
                            end,
                            PinMap#{message => MsgMap};
                        {error, _} ->
                            PinMap
                    end
                end,
                Pins
            ),
            glack_json:reply(200, #{pins => PinMaps}, Req);
        {error, _} ->
            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to fetch pins">>, Req)
    end;

%% POST /api/channels/:channel_id/pins
handle(<<"POST">>, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ChannelId = cowboy_req:binding(channel_id, Req),
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"message_id">> := MessageId} ->
                    case glack_db_pin:pin(ChannelId, MessageId, User#user.id) of
                        {ok, _} ->
                            glack_presence_server:broadcast_to_channel(ChannelId, #{
                                type => pin_add,
                                channel_id => ChannelId,
                                message_id => MessageId,
                                pinned_by => User#user.id
                            }),
                            glack_json:reply(201, #{success => true}, Req2);
                        {error, _} ->
                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to pin message">>, Req2)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing message_id">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% DELETE /api/channels/:channel_id/pins/:message_id
handle(<<"DELETE">>, Req) ->
    case glack_auth:require_auth(Req, fun(_User) -> {ok, ok} end) of
        {ok, ok} ->
            ChannelId = cowboy_req:binding(channel_id, Req),
            MessageId = cowboy_req:binding(message_id, Req),
            case glack_db_pin:unpin(ChannelId, MessageId) of
                ok ->
                    glack_presence_server:broadcast_to_channel(ChannelId, #{
                        type => pin_remove,
                        channel_id => ChannelId,
                        message_id => MessageId
                    }),
                    glack_json:reply(200, #{success => true}, Req);
                {error, _} ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to unpin message">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
