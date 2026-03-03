-module(glack_push_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, #{action := Action} = State) ->
    Method = cowboy_req:method(Req),
    Req2   = handle(Method, Action, Req),
    {ok, Req2, State}.

%% GET /api/push/vapid-public-key  (no auth required – needed before login for SW)
handle(<<"GET">>, vapid_key, Req) ->
    PubKey = glack_push:vapid_public_key(),
    glack_json:reply(200, #{vapid_public_key => PubKey}, Req);

%% POST /api/push/subscribe
handle(<<"POST">>, subscribe, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"endpoint">> := Endpoint,
                  <<"p256dh">>   := P256dh,
                  <<"auth">>     := Auth} ->
                    case glack_db_push_sub:save(
                            User#user.id, Endpoint, P256dh, Auth) of
                        ok ->
                            glack_json:reply(201, #{success => true}, Req2);
                        {error, _} ->
                            glack_json:error_reply(500, <<"SERVER_ERROR">>,
                                <<"Failed to save subscription">>, Req2)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>,
                        <<"Missing endpoint, p256dh or auth">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>,
                <<"Not authenticated">>, Req2)
    end;

%% DELETE /api/push/subscribe  – body: {"endpoint": "..."}
handle(<<"DELETE">>, subscribe, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, _User} ->
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"endpoint">> := Endpoint} ->
                    glack_db_push_sub:delete_by_endpoint(Endpoint),
                    glack_json:reply(200, #{success => true}, Req2);
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>,
                        <<"Missing endpoint">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>,
                <<"Not authenticated">>, Req2)
    end;

handle(_, _, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>,
        <<"Method not allowed">>, Req).
