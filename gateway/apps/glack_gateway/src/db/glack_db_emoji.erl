-module(glack_db_emoji).

-include("glack.hrl").

-export([create/3, delete/1, find_by_id/1, find_by_name/1, list_all/0]).
-export([to_map/1]).

create(Name, ImageUrl, UploadedBy) ->
    Id = glack_uuid:generate(),
    case glack_db:execute(
        "INSERT INTO custom_emoji (id, name, image_url, uploaded_by) VALUES (?, ?, ?, ?)",
        [Id, Name, ImageUrl, UploadedBy]
    ) of
        ok -> find_by_id(Id);
        {error, _} = Error -> Error
    end.

find_by_id(Id) ->
    case glack_db:query(
        "SELECT id, name, image_url, uploaded_by, created_at FROM custom_emoji WHERE id = ?",
        [Id]
    ) of
        {ok, [[EId, Name, Url, By, At]]} ->
            {ok, #custom_emoji{id=EId, name=Name, image_url=Url, uploaded_by=By, created_at=At}};
        {ok, []} -> {error, not_found}
    end.

find_by_name(Name) ->
    case glack_db:query(
        "SELECT id, name, image_url, uploaded_by, created_at FROM custom_emoji WHERE name = ?",
        [Name]
    ) of
        {ok, [[EId, N, Url, By, At]]} ->
            {ok, #custom_emoji{id=EId, name=N, image_url=Url, uploaded_by=By, created_at=At}};
        {ok, []} -> {error, not_found}
    end.

delete(Id) ->
    glack_db:execute("DELETE FROM custom_emoji WHERE id = ?", [Id]).

list_all() ->
    case glack_db:query(
        "SELECT id, name, image_url, uploaded_by, created_at FROM custom_emoji ORDER BY name",
        []
    ) of
        {ok, Rows} ->
            {ok, [#custom_emoji{id=Id, name=N, image_url=Url, uploaded_by=By, created_at=At}
                  || [Id, N, Url, By, At] <- Rows]};
        {error, _} = Error -> Error
    end.

to_map(#custom_emoji{} = E) ->
    #{
        id => E#custom_emoji.id,
        name => E#custom_emoji.name,
        image_url => E#custom_emoji.image_url,
        uploaded_by => E#custom_emoji.uploaded_by,
        created_at => E#custom_emoji.created_at
    }.
