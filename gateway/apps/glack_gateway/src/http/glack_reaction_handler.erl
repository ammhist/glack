-module(glack_reaction_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, #{action := Action} = State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Action, Req),
    {ok, Req2, State}.

%% GET /api/messages/:message_id/reactions
handle(<<"GET">>, list_or_add, Req) ->
    MessageId = cowboy_req:binding(message_id, Req),
    case glack_db_reaction:list_by_message(MessageId) of
        {ok, Reactions} ->
            glack_json:reply(200, #{reactions => [glack_db_reaction:to_map(R) || R <- Reactions]}, Req);
        {error, _} ->
            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to fetch reactions">>, Req)
    end;

%% POST /api/messages/:message_id/reactions
handle(<<"POST">>, list_or_add, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            MessageId = cowboy_req:binding(message_id, Req),
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"emoji">> := Emoji} when byte_size(Emoji) > 0 ->
                    case glack_db_reaction:add(MessageId, User#user.id, Emoji) of
                        {ok, _} ->
                            case glack_db_message:find_by_id(MessageId) of
                                {ok, #message{channel_id = ChannelId}} ->
                                    glack_presence_server:broadcast_to_channel(ChannelId, #{
                                        type => reaction_add,
                                        message_id => MessageId,
                                        channel_id => ChannelId,
                                        emoji => Emoji,
                                        user_id => User#user.id,
                                        user => glack_db_user:to_public_map(User)
                                    });
                                _ -> ok
                            end,
                            glack_json:reply(201, #{success => true}, Req2);
                        {error, _} ->
                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to add reaction">>, Req2)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing emoji">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% DELETE /api/messages/:message_id/reactions/:emoji
handle(<<"DELETE">>, remove, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            MessageId = cowboy_req:binding(message_id, Req),
            Emoji = cowboy_req:binding(emoji, Req),
            DecodedEmoji = cow_qs:urldecode(Emoji),
            case glack_db_reaction:remove(MessageId, User#user.id, DecodedEmoji) of
                ok ->
                    case glack_db_message:find_by_id(MessageId) of
                        {ok, #message{channel_id = ChannelId}} ->
                            glack_presence_server:broadcast_to_channel(ChannelId, #{
                                type => reaction_remove,
                                message_id => MessageId,
                                channel_id => ChannelId,
                                emoji => DecodedEmoji,
                                user_id => User#user.id
                            });
                        _ -> ok
                    end,
                    glack_json:reply(200, #{success => true}, Req);
                {error, _} ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to remove reaction">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, _, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
