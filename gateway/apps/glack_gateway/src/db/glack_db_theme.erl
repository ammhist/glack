-module(glack_db_theme).

-include("glack.hrl").

-export([
    list_user_themes/1,
    get_theme/2,
    save_theme/3,
    delete_theme/2
]).

%% List all themes for a user
list_user_themes(UserId) ->
    SQL = "SELECT id, name, created_at FROM user_themes WHERE user_id = ? ORDER BY created_at DESC",
    case glack_db:query(SQL, [UserId]) of
        {ok, Rows} ->
            Themes = lists:map(
                fun([Id, Name, CreatedAt]) ->
                    #{
                        id => Id,
                        name => Name,
                        created_at => CreatedAt
                    }
                end,
                Rows
            ),
            {ok, Themes};
        {error, _} = Err ->
            Err
    end.

%% Get a specific theme
get_theme(UserId, ThemeId) ->
    SQL = "SELECT css_content FROM user_themes WHERE id = ? AND user_id = ?",
    case glack_db:query(SQL, [ThemeId, UserId]) of
        {ok, [[CssContent]]} ->
            {ok, CssContent};
        {ok, []} ->
            {error, not_found};
        {error, _} = Err ->
            Err
    end.

%% Save a new theme
save_theme(UserId, Name, CssContent) ->
    ThemeId = glack_uuid:generate(),
    SQL = "INSERT INTO user_themes (id, user_id, name, css_content) VALUES (?, ?, ?, ?)",
    case glack_db:execute(SQL, [ThemeId, UserId, Name, CssContent]) of
        ok ->
            %% Get the created_at timestamp from the database
            case glack_db:query("SELECT name, created_at FROM user_themes WHERE id = ?", [ThemeId]) of
                {ok, [[DbName, CreatedAt]]} ->
                    {ok, #{
                        id => ThemeId,
                        name => DbName,
                        created_at => CreatedAt
                    }};
                _ ->
                    {ok, #{
                        id => ThemeId,
                        name => Name,
                        created_at => <<"unknown">>
                    }}
            end;
        {error, _} = Err ->
            Err
    end.

%% Delete a theme
delete_theme(UserId, ThemeId) ->
    SQL = "DELETE FROM user_themes WHERE id = ? AND user_id = ?",
    glack_db:execute(SQL, [ThemeId, UserId]).
