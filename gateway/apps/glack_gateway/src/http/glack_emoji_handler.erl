-module(glack_emoji_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, #{action := Action} = State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Action, Req),
    {ok, Req2, State}.

%% GET /api/emoji
handle(<<"GET">>, list_or_create, Req) ->
    case glack_db_emoji:list_all() of
        {ok, Emoji} ->
            glack_json:reply(200, #{emoji => [glack_db_emoji:to_map(E) || E <- Emoji]}, Req);
        {error, _} ->
            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to fetch emoji">>, Req)
    end;

%% POST /api/emoji (create from URL, not upload)
handle(<<"POST">>, list_or_create, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, #user{is_admin = 1} = User} ->
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"name">> := Name, <<"image_url">> := ImageUrl} when byte_size(Name) > 0 ->
                    case glack_db_emoji:create(Name, ImageUrl, User#user.id) of
                        {ok, Emoji} ->
                            EmojiMap = glack_db_emoji:to_map(Emoji),
                            glack_presence_server:broadcast(#{type => emoji_create, emoji => EmojiMap}),
                            glack_json:reply(201, #{emoji => EmojiMap}, Req2);
                        {error, _} ->
                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to create emoji">>, Req2)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing name or image_url">>, Req)
            end;
        {ok, _User} ->
            glack_json:error_reply(403, <<"FORBIDDEN">>, <<"Admin only">>, Req);
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% DELETE /api/emoji/:id
handle(<<"DELETE">>, single, Req) ->
    case glack_auth:require_auth(Req, fun(_User) -> {ok, ok} end) of
        {ok, ok} ->
            EmojiId = cowboy_req:binding(id, Req),
            case glack_db_emoji:delete(EmojiId) of
                ok ->
                    glack_presence_server:broadcast(#{type => emoji_delete, emoji_id => EmojiId}),
                    glack_json:reply(200, #{success => true}, Req);
                {error, _} ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to delete emoji">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, _, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
