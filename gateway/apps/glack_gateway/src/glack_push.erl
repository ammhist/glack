%% glack_push.erl
%% Implements Web Push notifications (RFC 8291 / RFC 8188)
%% with VAPID authentication (RFC 8292).
%%
%% Uses Erlang's built-in crypto module for:
%%   - ECDH key generation (P-256)
%%   - HMAC-SHA256 (HKDF extract/expand)
%%   - AES-128-GCM encryption
%%   - ECDSA-P256-SHA256 signing (for VAPID JWT)
%%
-module(glack_push).

-export([send_for_message/3, vapid_public_key/0]).

%%--------------------------------------------------------------------
%% Public API
%%--------------------------------------------------------------------

%% Send push notifications to all relevant subscribers for a new message.
%% ChannelId   - the channel the message was posted in
%% SenderId    - user ID of the sender (excluded from push targets)
%% MessageMap  - the full message map (as returned by to_map_with_user)
send_for_message(ChannelId, SenderId, MessageMap) ->
    case glack_db_push_sub:get_subs_for_channel(ChannelId, SenderId) of
        {ok, []} ->
            ok;
        {ok, Subs} ->
            Payload = build_payload(MessageMap, ChannelId),
            lists:foreach(
                fun(Sub) -> spawn(fun() -> deliver(Sub, Payload) end) end,
                Subs
            );
        _ ->
            ok
    end.

%% Return the VAPID public key as a base64url binary (for the frontend).
vapid_public_key() ->
    {ok, Key} = application:get_env(glack_gateway, vapid_public_key),
    list_to_binary(Key).

%%--------------------------------------------------------------------
%% Internal helpers
%%--------------------------------------------------------------------

build_payload(MessageMap, ChannelId) ->
    SenderMap  = maps:get(user, MessageMap, #{}),
    SenderName = maps:get(display_name, SenderMap, <<"Someone">>),
    Content    = maps:get(content, MessageMap, <<"">>),
    MsgId      = maps:get(id, MessageMap, <<"">>),
    Preview    = binary:part(Content, 0, min(byte_size(Content), 120)),
    jiffy:encode(#{
        title      => SenderName,
        body       => Preview,
        channel_id => ChannelId,
        message_id => MsgId
    }).

deliver(#{endpoint := Endpoint, p256dh := P256dh, auth_secret := AuthSec}, Payload) ->
    try
        EncBody = encrypt(Payload, P256dh, AuthSec),
        JWT     = make_vapid_jwt(Endpoint),
        PubKey  = vapid_public_key(),
        VapidHdr = <<"vapid t=", JWT/binary, ",k=", PubKey/binary>>,
        do_request(Endpoint, VapidHdr, EncBody)
    catch
        E:R:ST ->
            io:format("[glack_push] delivery failed for ~s: ~p ~p~n~p~n",
                      [Endpoint, E, R, ST])
    end.

do_request(Endpoint, VapidHdr, Body) ->
    URL = binary_to_list(Endpoint),
    Headers = [
        {"Authorization", binary_to_list(VapidHdr)},
        {"Content-Encoding", "aes128gcm"},
        {"TTL", "86400"}
    ],
    case httpc:request(post,
            {URL, Headers, "application/octet-stream", Body},
            [{ssl, [{verify, verify_none}]}, {timeout, 10000}],
            []) of
        {ok, {{_, Status, _}, _, _}} when Status >= 200, Status < 300 ->
            ok;
        {ok, {{_, 410, _}, _, _}} ->
            %% Subscription is gone; clean it up
            glack_db_push_sub:delete_by_endpoint(Endpoint);
        {ok, {{_, Status, _}, _, RBody}} ->
            io:format("[glack_push] push service returned ~p: ~s~n", [Status, RBody]);
        {error, Err} ->
            io:format("[glack_push] HTTP error: ~p~n", [Err])
    end.

%%--------------------------------------------------------------------
%% VAPID JWT (ES256 = ECDSA P-256 SHA-256)
%%--------------------------------------------------------------------

make_vapid_jwt(Endpoint) ->
    {ok, PrivKeyB64} = application:get_env(glack_gateway, vapid_private_key),
    {ok, Subject}    = application:get_env(glack_gateway, vapid_subject),
    PrivKey = b64url_decode(list_to_binary(PrivKeyB64)),

    Aud = endpoint_aud(Endpoint),
    Exp = erlang:system_time(second) + 43200,   %% 12 hours

    HeaderJson = jiffy:encode(#{<<"alg">> => <<"ES256">>, <<"typ">> => <<"JWT">>}),
    ClaimsJson = jiffy:encode(#{
        <<"aud">> => Aud,
        <<"exp">> => Exp,
        <<"sub">> => list_to_binary(Subject)
    }),

    HeaderB64 = b64url_encode(HeaderJson),
    ClaimsB64 = b64url_encode(ClaimsJson),
    Signing    = <<HeaderB64/binary, ".", ClaimsB64/binary>>,

    DerSig = crypto:sign(ecdsa, sha256, Signing, [PrivKey, prime256v1]),
    RawSig = der_sig_to_raw(DerSig),
    SigB64 = b64url_encode(RawSig),

    <<HeaderB64/binary, ".", ClaimsB64/binary, ".", SigB64/binary>>.

endpoint_aud(Endpoint) ->
    EndpointStr = binary_to_list(Endpoint),
    case uri_string:parse(EndpointStr) of
        #{scheme := Scheme, host := Host} ->
            list_to_binary(Scheme ++ "://" ++ Host);
        _ ->
            Endpoint
    end.

%% Convert DER-encoded ECDSA signature to raw 64-byte (r || s) format.
der_sig_to_raw(<<48, _Len, 2, RLen, Rest/binary>>) ->
    <<RBytes:RLen/binary, 2, SLen, SBytes:SLen/binary>> = Rest,
    <<(pad32(RBytes))/binary, (pad32(SBytes))/binary>>.

pad32(B) when byte_size(B) > 32 ->
    Drop = byte_size(B) - 32,
    binary:part(B, Drop, 32);
pad32(B) when byte_size(B) < 32 ->
    Pad = 32 - byte_size(B),
    <<0:Pad/unit:8, B/binary>>;
pad32(B) ->
    B.

%%--------------------------------------------------------------------
%% RFC 8291 Web Push payload encryption (aes128gcm content encoding)
%%--------------------------------------------------------------------

encrypt(Plaintext, P256dhB64, AuthB64) ->
    ClientPub = b64url_decode(P256dhB64),   %% 65 bytes uncompressed P-256 point
    AuthSec   = b64url_decode(AuthB64),     %% 16-byte auth secret

    %% Generate ephemeral server key pair
    {ServerPub, ServerPriv} = crypto:generate_key(ecdh, prime256v1),

    %% ECDH shared secret (x-coordinate of the shared point)
    EcdhSecret = crypto:compute_key(ecdh, ClientPub, ServerPriv, prime256v1),

    %% Random 16-byte salt (included in the content-coding header)
    Salt = crypto:strong_rand_bytes(16),

    %% ----- RFC 8291 §3.1 key derivation -----
    %% PRK_key = HMAC-SHA256(auth_secret, ecdh_secret)
    PrkKey = crypto:mac(hmac, sha256, AuthSec, EcdhSecret),

    %% key_info = "WebPush: info\x00" || ua_public || as_public
    KeyInfo = <<"WebPush: info", 0, ClientPub/binary, ServerPub/binary, 1>>,
    IKM = crypto:mac(hmac, sha256, PrkKey, KeyInfo),

    %% ----- RFC 8188 §2.3 content-coding key derivation -----
    PRK   = crypto:mac(hmac, sha256, Salt, IKM),
    CEK   = binary:part(crypto:mac(hmac, sha256, PRK,
                <<"Content-Encoding: aes128gcm", 0, 1>>), 0, 16),
    Nonce = binary:part(crypto:mac(hmac, sha256, PRK,
                <<"Content-Encoding: nonce", 0, 1>>), 0, 12),

    %% Pad with 0x02 (last-record delimiter per RFC 8188)
    Padded = <<Plaintext/binary, 2>>,

    %% AES-128-GCM encryption
    {CipherText, Tag} =
        crypto:crypto_one_time_aead(aes_128_gcm, CEK, Nonce, Padded, <<>>, true),

    %% RFC 8188 content-coding header:
    %%   salt (16) || rs (4, big-endian) || keyid_len (1) || keyid (server pub, 65)
    RS     = 4096,
    KeyLen = byte_size(ServerPub),
    Header = <<Salt:16/binary, RS:32/big, KeyLen:8, ServerPub/binary>>,

    <<Header/binary, CipherText/binary, Tag/binary>>.

%%--------------------------------------------------------------------
%% Base64url helpers
%%--------------------------------------------------------------------

b64url_encode(Bin) ->
    B64  = base64:encode(Bin),
    Url  = binary:replace(
               binary:replace(B64, <<"+">>, <<"-">>, [global]),
               <<"/">>, <<"_">>, [global]),
    binary:replace(Url, <<"=">>, <<"">>, [global]).

b64url_decode(B64Url) ->
    Std = binary:replace(
              binary:replace(B64Url, <<"-">>, <<"+">>, [global]),
              <<"_">>, <<"/">>, [global]),
    Padded = case byte_size(Std) rem 4 of
        0 -> Std;
        2 -> <<Std/binary, "==">>;
        3 -> <<Std/binary, "=">>
    end,
    base64:decode(Padded).
