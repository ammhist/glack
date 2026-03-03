-module(glack_db_report).

-include("glack.hrl").

-export([create/3, list_all/0]).

create(ReporterId, MessageId, Reason) ->
    Id = glack_uuid:generate(),
    case glack_db:execute(
        "INSERT INTO reports (id, reporter_id, message_id, reason) VALUES (?, ?, ?, ?)",
        [Id, ReporterId, MessageId, Reason]
    ) of
        ok -> {ok, Id};
        {error, _} = Error -> Error
    end.

list_all() ->
    glack_db:query(
        "SELECT id, reporter_id, message_id, reason, created_at FROM reports ORDER BY created_at DESC",
        []
    ).
