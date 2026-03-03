-module(glack_livekit).

-export([generate_token/2]).

%% Generate a LiveKit JWT token for a user to join a room
generate_token(UserId, RoomName) ->
    {ok, ApiKey} = application:get_env(glack_gateway, livekit_api_key),
    {ok, ApiSecret} = application:get_env(glack_gateway, livekit_api_secret),

    %% Create JWK from secret
    SecretBin = if
        is_list(ApiSecret) -> list_to_binary(ApiSecret);
        is_binary(ApiSecret) -> ApiSecret
    end,
    JWK = #{
        <<"kty">> => <<"oct">>,
        <<"k">> => base64url_encode(SecretBin)
    },

    %% JWT header
    JWS = #{<<"alg">> => <<"HS256">>},

    %% Current time
    Now = erlang:system_time(second),

    %% API Key as issuer
    ApiKeyBin = if
        is_list(ApiKey) -> list_to_binary(ApiKey);
        is_binary(ApiKey) -> ApiKey
    end,

    %% Participant display name for LiveKit UI labels
    DisplayName = resolve_display_name(UserId),

    %% JWT claims (LiveKit format)
    BaseClaims = #{
        <<"iss">> => ApiKeyBin,
        <<"sub">> => UserId,
        <<"iat">> => Now,
        <<"exp">> => Now + 3600,  %% 1 hour
        <<"nbf">> => Now,
        <<"video">> => #{
            <<"room">> => RoomName,
            <<"roomJoin">> => true,
            <<"canPublish">> => true,
            <<"canSubscribe">> => true,
            <<"canPublishData">> => true
        }
    },

    Claims = case DisplayName of
        undefined -> BaseClaims;
        <<>> -> BaseClaims;
        _ -> BaseClaims#{<<"name">> => DisplayName}
    end,

    %% Sign and return compact token
    Signed = jose_jwt:sign(JWK, JWS, Claims),
    {_, Token} = jose_jws:compact(Signed),
    Token.

%% Base64 URL encode without padding
base64url_encode(Bin) ->
    B64 = base64:encode(Bin),
    %% Replace + with -, / with _, remove =
    B64_1 = binary:replace(B64, <<"+">>, <<"-">>, [global]),
    B64_2 = binary:replace(B64_1, <<"/">>, <<"_">>, [global]),
    binary:replace(B64_2, <<"=">>, <<>>, [global]).

resolve_display_name(UserId) ->
    case glack_db_user:find_by_id(UserId) of
        {ok, User} ->
            Public = glack_db_user:to_public_map(User),
            DisplayName = to_binary(maps:get(display_name, Public, undefined)),
            Username = to_binary(maps:get(username, Public, undefined)),
            pick_first_non_empty([DisplayName, Username, to_binary(UserId)]);
        _ ->
            undefined
    end.

pick_first_non_empty([]) ->
    undefined;
pick_first_non_empty([undefined | Rest]) ->
    pick_first_non_empty(Rest);
pick_first_non_empty([<<>> | Rest]) ->
    pick_first_non_empty(Rest);
pick_first_non_empty([Value | _Rest]) ->
    Value.

to_binary(undefined) ->
    undefined;
to_binary(Bin) when is_binary(Bin) ->
    Bin;
to_binary(List) when is_list(List) ->
    list_to_binary(List);
to_binary(Other) ->
    iolist_to_binary(io_lib:format("~p", [Other])).
