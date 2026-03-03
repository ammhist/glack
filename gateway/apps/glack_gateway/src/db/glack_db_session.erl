-module(glack_db_session).

-include("glack.hrl").

-export([create/1, find_by_id/1, delete/1, delete_expired/0]).
-export([is_valid/1]).

create(UserId) ->
    Id = glack_uuid:generate(),
    {ok, ExpiryHours} = application:get_env(glack_gateway, session_expiry_hours),
    ExpiresAt = format_datetime(calendar:gregorian_seconds_to_datetime(
        calendar:datetime_to_gregorian_seconds(calendar:universal_time()) + (ExpiryHours * 3600)
    )),
    case glack_db:execute(
        "INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)",
        [Id, UserId, ExpiresAt]
    ) of
        ok -> {ok, Id, ExpiresAt};
        {error, _} = Error -> Error
    end.

find_by_id(Id) ->
    case glack_db:query(
        "SELECT id, user_id, expires_at, created_at FROM sessions WHERE id = ?",
        [Id]
    ) of
        {ok, [[SId, UserId, ExpiresAt, CreatedAt]]} ->
            {ok, #session{
                id = SId,
                user_id = UserId,
                expires_at = ExpiresAt,
                created_at = CreatedAt
            }};
        {ok, []} ->
            {error, not_found}
    end.

delete(Id) ->
    glack_db:execute("DELETE FROM sessions WHERE id = ?", [Id]).

delete_expired() ->
    Now = format_datetime(calendar:universal_time()),
    glack_db:execute("DELETE FROM sessions WHERE expires_at < ?", [Now]).

is_valid(#session{expires_at = ExpiresAt}) ->
    Now = format_datetime(calendar:universal_time()),
    ExpiresAt > Now.

%% Internal functions

format_datetime({{Y, M, D}, {H, Mi, S}}) ->
    iolist_to_binary(io_lib:format("~4..0B-~2..0B-~2..0B ~2..0B:~2..0B:~2..0B", [Y, M, D, H, Mi, S])).
