-module(glack_search_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Req),
    {ok, Req2, State}.

%% GET /api/search/messages?q=keyword&channel_id=xxx&limit=25
handle(<<"GET">>, Req) ->
    case glack_auth:require_auth(Req, fun(_User) -> {ok, ok} end) of
        {ok, ok} ->
            Qs = cowboy_req:parse_qs(Req),
            case lists:keyfind(<<"q">>, 1, Qs) of
                {_, Query} when byte_size(Query) > 0 ->
                    ChannelId = case lists:keyfind(<<"channel_id">>, 1, Qs) of
                        {_, CId} -> CId;
                        false -> undefined
                    end,
                    Limit = case lists:keyfind(<<"limit">>, 1, Qs) of
                        {_, LimitBin} -> min(binary_to_integer(LimitBin), 50);
                        false -> 25
                    end,
                    case glack_db_message:search(Query, ChannelId, Limit) of
                        {ok, Messages} ->
                            MessageMaps = lists:map(
                                fun(Msg) ->
                                    case glack_db_user:find_by_id(Msg#message.user_id) of
                                        {ok, User} -> glack_db_message:to_map_with_user(Msg, User);
                                        {error, _} -> glack_db_message:to_map(Msg)
                                    end
                                end,
                                Messages
                            ),
                            glack_json:reply(200, #{messages => MessageMaps}, Req);
                        {error, _} ->
                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Search failed">>, Req)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing search query">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
