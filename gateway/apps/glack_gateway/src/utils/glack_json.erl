-module(glack_json).

-export([encode/1, decode/1]).
-export([reply/3, reply/4, error_reply/3, error_reply/4]).

encode(Term) ->
    jiffy:encode(Term).

decode(Json) ->
    jiffy:decode(Json, [return_maps]).

%% HTTP response helpers

reply(StatusCode, Body, Req) ->
    reply(StatusCode, Body, #{}, Req).

reply(StatusCode, Body, Headers, Req) ->
    Headers1 = maps:merge(#{<<"content-type">> => <<"application/json">>}, Headers),
    Json = encode(Body),
    cowboy_req:reply(StatusCode, Headers1, Json, Req).

error_reply(StatusCode, Message, Req) ->
    error_reply(StatusCode, <<"ERROR">>, Message, Req).

error_reply(StatusCode, Code, Message, Req) ->
    Body = #{
        error => #{
            code => Code,
            message => Message
        }
    },
    reply(StatusCode, Body, Req).
