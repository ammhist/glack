-module(glack_cors_middleware).
-behaviour(cowboy_middleware).

-export([execute/2]).

execute(Req, Env) ->
    %% Add CORS headers to all responses
    Req1 = cowboy_req:set_resp_header(<<"access-control-allow-origin">>, <<"*">>, Req),
    Req2 = cowboy_req:set_resp_header(<<"access-control-allow-methods">>, <<"GET, POST, PUT, PATCH, DELETE, OPTIONS">>, Req1),
    Req3 = cowboy_req:set_resp_header(<<"access-control-allow-headers">>, <<"content-type, authorization">>, Req2),
    Req4 = cowboy_req:set_resp_header(<<"access-control-max-age">>, <<"86400">>, Req3),

    %% Handle preflight requests
    case cowboy_req:method(Req4) of
        <<"OPTIONS">> ->
            Req5 = cowboy_req:reply(204, Req4),
            {stop, Req5};
        _ ->
            {ok, Req4, Env}
    end.
