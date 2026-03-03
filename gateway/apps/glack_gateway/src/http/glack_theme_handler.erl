-module(glack_theme_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, #{action := Action} = State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Action, Req),
    {ok, Req2, State};
init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, list_or_create, Req),
    {ok, Req2, State}.

%% GET /api/users/me/themes - List all user's themes
handle(<<"GET">>, list_or_create, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            case glack_db_theme:list_user_themes(User#user.id) of
                {ok, Themes} ->
                    glack_json:reply(200, #{themes => Themes}, Req);
                {error, _} ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to fetch themes">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% POST /api/users/me/themes - Create a new theme
handle(<<"POST">>, list_or_create, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            {ok, Body, Req2} = cowboy_req:read_body(Req),
            case glack_json:decode(Body) of
                #{<<"name">> := Name, <<"css_content">> := CssContent} ->
                    case glack_db_theme:save_theme(User#user.id, Name, CssContent) of
                        {ok, Theme} ->
                            glack_json:reply(200, #{theme => Theme}, Req2);
                        {error, _} ->
                            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to save theme">>, Req2)
                    end;
                _ ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, <<"Missing name or css_content">>, Req2)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% OPTIONS - CORS preflight
handle(<<"OPTIONS">>, _, Req) ->
    Req2 = cowboy_req:set_resp_headers(#{
        <<"access-control-allow-methods">> => <<"GET, POST, PATCH, DELETE, OPTIONS">>,
        <<"access-control-allow-headers">> => <<"content-type, authorization">>,
        <<"access-control-max-age">> => <<"86400">>
    }, Req),
    cowboy_req:reply(204, Req2);

%% GET /api/users/me/themes/:id - Get a specific theme
handle(<<"GET">>, single, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ThemeId = cowboy_req:binding(id, Req),
            case glack_db_theme:get_theme(User#user.id, ThemeId) of
                {ok, CssContent} ->
                    glack_json:reply(200, #{css_content => CssContent}, Req);
                {error, not_found} ->
                    glack_json:error_reply(404, <<"NOT_FOUND">>, <<"Theme not found">>, Req);
                {error, _} ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to fetch theme">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% DELETE /api/users/me/themes/:id - Delete a theme
handle(<<"DELETE">>, single, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            ThemeId = cowboy_req:binding(id, Req),
            case glack_db_theme:delete_theme(User#user.id, ThemeId) of
                ok ->
                    glack_json:reply(200, #{success => true}, Req);
                {error, _} ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to delete theme">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

%% Catch-all for unsupported methods
handle(_, _, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).
