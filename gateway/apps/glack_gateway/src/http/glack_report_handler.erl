-module(glack_report_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Req),
    {ok, Req2, State}.

%% POST /api/messages/:message_id/report
handle(<<"POST">>, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            MessageId = cowboy_req:binding(message_id, Req),
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"reason">> := Reason} when byte_size(Reason) > 0 ->
                    case glack_db_report:create(User#user.id, MessageId, Reason) of
                        {ok, _} -> glack_json:reply(201, #{success => true}, Req2);
                        {error, _} -> glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to submit report">>, Req2)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing reason">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
