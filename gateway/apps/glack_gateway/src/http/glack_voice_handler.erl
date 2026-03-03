-module(glack_voice_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Req),
    {ok, Req2, State}.

handle(<<"POST">>, Req) ->
    %% Generate LiveKit token for voice channel
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ChannelId = cowboy_req:binding(channel_id, Req),
            case glack_db_channel:find_by_id_for_user(User#user.id, ChannelId) of
                {ok, #channel{type = voice}} ->
                    issue_voice_token(Req, User, ChannelId);
                {ok, #channel{type = text, is_dm = 1}} ->
                    %% DM private call room
                    issue_voice_token(Req, User, ChannelId);
                {ok, #channel{type = text}} ->
                    glack_json:error_reply(400, <<"NOT_VOICE_CHANNEL">>, <<"Channel is not a voice channel">>, Req);
                {error, forbidden} ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"No access to channel">>, Req);
                {error, not_found} ->
                    glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Channel not found">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(<<"GET">>, Req) ->
    %% Get voice channel participants
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ChannelId = cowboy_req:binding(channel_id, Req),
            case glack_db_channel:is_member(ChannelId, User#user.id) of
                true ->
                    UserIds = glack_presence_server:get_voice_participants(ChannelId),
                    Participants = lists:filtermap(
                        fun(UserId) ->
                            case glack_db_user:find_by_id(UserId) of
                                {ok, U} -> {true, glack_db_user:to_public_map(U)};
                                {error, _} -> false
                            end
                        end,
                        UserIds
                    ),
                    glack_json:reply(200, #{participants => Participants}, Req);
                false ->
                    glack_json:error_reply(403, <<"FORBIDDEN">>, <<"No access to channel">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).

issue_voice_token(Req, User, ChannelId) ->
    Token = glack_livekit:generate_token(User#user.id, ChannelId),
    %% Use the host from the request to ensure clients can connect
    %% When accessed through reverse proxy, use base URL (nginx will route /rtc/*)
    %% When accessed directly (local/IP/hostname), include LiveKit port.
    Host = cowboy_req:host(Req),
    Protocol = case cowboy_req:header(<<"x-forwarded-proto">>, Req, <<"http">>) of
        <<"https">> -> <<"wss://">>;
        _ -> <<"ws://">>
    end,
    ForwardedProto = cowboy_req:header(<<"x-forwarded-proto">>, Req),
    ForwardedHost = cowboy_req:header(<<"x-forwarded-host">>, Req),
    IsProxied = (ForwardedProto =/= undefined) orelse (ForwardedHost =/= undefined),
    {ok, LiveKitPort} = application:get_env(glack_gateway, livekit_port),
    ServerUrl = case IsProxied of
        true ->
            %% Proxied domain access - nginx handles /rtc/* routing
            iolist_to_binary([Protocol, Host]);
        false ->
            %% Direct local/network access - connect to mapped LiveKit port
            iolist_to_binary([Protocol, Host, <<":">>, integer_to_binary(LiveKitPort)])
    end,
    glack_json:reply(200, #{
        token => Token,
        server_url => ServerUrl
    }, Req).
