-module(glack_password).

-export([hash/1, verify/2]).

-define(ITERATIONS, 100000).
-define(HASH_LENGTH, 32).

%% Hash a password using PBKDF2-SHA256
hash(Password) when is_binary(Password) ->
    Salt = crypto:strong_rand_bytes(16),
    Hash = pbkdf2(Password, Salt),
    %% Format: $pbkdf2$iterations$salt$hash (base64 encoded)
    SaltB64 = base64:encode(Salt),
    HashB64 = base64:encode(Hash),
    iolist_to_binary([
        <<"$pbkdf2$">>,
        integer_to_binary(?ITERATIONS),
        <<"$">>,
        SaltB64,
        <<"$">>,
        HashB64
    ]).

%% Verify a password against a stored hash
verify(Password, StoredHash) when is_binary(Password), is_binary(StoredHash) ->
    case parse_hash(StoredHash) of
        {ok, Iterations, Salt, ExpectedHash} ->
            ComputedHash = pbkdf2(Password, Salt, Iterations),
            crypto:hash_equals(ExpectedHash, ComputedHash);
        error ->
            false
    end.

%% Internal functions

pbkdf2(Password, Salt) ->
    pbkdf2(Password, Salt, ?ITERATIONS).

pbkdf2(Password, Salt, Iterations) ->
    crypto:pbkdf2_hmac(sha256, Password, Salt, Iterations, ?HASH_LENGTH).

parse_hash(<<"$pbkdf2$", Rest/binary>>) ->
    case binary:split(Rest, <<"$">>, [global]) of
        [IterBin, SaltB64, HashB64] ->
            try
                Iterations = binary_to_integer(IterBin),
                Salt = base64:decode(SaltB64),
                Hash = base64:decode(HashB64),
                {ok, Iterations, Salt, Hash}
            catch
                _:_ -> error
            end;
        _ ->
            error
    end;
parse_hash(_) ->
    error.
