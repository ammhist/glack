-module(glack_channel_mute_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Req),
    {ok, Req2, State}.

%% POST /api/channels/:channel_id/mute
handle(<<"POST">>, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ChannelId = cowboy_req:binding(channel_id, Req),
            case glack_db_user_settings:mute_channel(User#user.id, ChannelId) of
                ok -> glack_json:reply(200, #{success => true, muted => true}, Req);
                {error, _} -> glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to mute channel">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% DELETE /api/channels/:channel_id/mute
handle(<<"DELETE">>, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ChannelId = cowboy_req:binding(channel_id, Req),
            case glack_db_user_settings:unmute_channel(User#user.id, ChannelId) of
                ok -> glack_json:reply(200, #{success => true, muted => false}, Req);
                {error, _} -> glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to unmute channel">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
