-module(glack_uuid).

-export([generate/0]).

generate() ->
    list_to_binary(uuid:uuid_to_string(uuid:get_v4())).
