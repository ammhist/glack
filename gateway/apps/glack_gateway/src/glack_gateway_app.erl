-module(glack_gateway_app).
-behaviour(application).

-export([start/2, stop/1]).

start(_StartType, _StartArgs) ->
    %% Start HTTP client for Web Push delivery
    ok = application:ensure_started(inets),
    ok = application:ensure_started(ssl),

    %% Initialize database
    ok = glack_db:init(),

    %% Ensure upload directories exist
    filelib:ensure_dir("./data/uploads/emoji/"),
    filelib:ensure_dir("./data/uploads/media/"),

    %% Set up Cowboy routes
    Dispatch = cowboy_router:compile([
        {'_', [
            %% Auth routes
            {"/api/auth/register", glack_auth_handler, #{action => register}},
            {"/api/auth/login", glack_auth_handler, #{action => login}},
            {"/api/auth/logout", glack_auth_handler, #{action => logout}},
            {"/api/auth/me", glack_auth_handler, #{action => me}},

            %% Role routes
            {"/api/roles", glack_role_handler, #{action => list}},
            {"/api/roles/:id", glack_role_handler, #{action => detail}},

            %% User routes
            {"/api/users", glack_user_handler, #{}},
            {"/api/users/:id/ban",  glack_user_handler, #{action => ban}},
            {"/api/users/:id/kick", glack_user_handler, #{action => kick}},
            {"/api/users/:id/admin", glack_user_handler, #{action => set_admin}},
            {"/api/users/:id/roles", glack_user_handler, #{action => assign_role}},
            {"/api/users/:id/roles/:role_id", glack_user_handler, #{action => remove_role}},
            {"/api/users/me/profile", glack_user_handler, #{action => update_me_profile}},
            {"/api/users/me/password", glack_user_handler, #{action => update_me_password}},
            {"/api/users/me/settings", glack_user_settings_handler, #{}},
            {"/api/users/me/themes", glack_theme_handler, #{action => list_or_create}},
            {"/api/users/me/themes/:id", glack_theme_handler, #{action => single}},
            {"/api/users/me/blocks", glack_block_handler, #{action => list_or_add}},
            {"/api/users/me/blocks/:user_id", glack_block_handler, #{action => remove}},
            {"/api/users/me/unread", glack_read_status_handler, #{action => unread_counts}},

            %% Channel routes
            {"/api/channels", glack_channel_handler, #{action => list_or_create}},
            {"/api/channels/:id", glack_channel_handler, #{action => get_or_update}},
            {"/api/dms", glack_dm_handler, #{}},

            %% Channel mute
            {"/api/channels/:channel_id/mute", glack_channel_mute_handler, #{}},

            %% Channel pins
            {"/api/channels/:channel_id/pins", glack_pin_handler, #{}},
            {"/api/channels/:channel_id/pins/:message_id", glack_pin_handler, #{}},

            %% Channel read status
            {"/api/channels/:channel_id/read", glack_read_status_handler, #{}},

            %% Message routes
            {"/api/channels/:channel_id/messages", glack_message_handler, #{action => list_or_create}},
            {"/api/channels/:channel_id/messages/:message_id", glack_message_handler, #{action => single}},
            {"/api/channels/:channel_id/messages/:message_id/thread", glack_message_handler, #{action => thread}},

            %% Reaction routes
            {"/api/messages/:message_id/reactions", glack_reaction_handler, #{action => list_or_add}},
            {"/api/messages/:message_id/reactions/:emoji", glack_reaction_handler, #{action => remove}},

            %% Report route
            {"/api/messages/:message_id/report", glack_report_handler, #{}},

            %% Search route
            {"/api/search/messages", glack_search_handler, #{}},

            %% Emoji routes
            {"/api/emoji", glack_emoji_handler, #{action => list_or_create}},
            {"/api/emoji/:id", glack_emoji_handler, #{action => single}},
            {"/api/upload/emoji", glack_emoji_upload_handler, #{}},
            {"/api/upload/media", glack_media_upload_handler, #{}},

            %% Voice routes
            {"/api/voice/:channel_id/token", glack_voice_handler, #{}},
            {"/api/voice/:channel_id/participants", glack_voice_handler, #{}},

            %% Whiteboard routes
            {"/api/channels/:channel_id/whiteboard", glack_whiteboard_handler, #{}},

            %% Static file serving for uploaded emoji
            {"/uploads/emoji/[...]", cowboy_static, {dir, "./data/uploads/emoji"}},
            {"/uploads/media/[...]", cowboy_static, {dir, "./data/uploads/media"}},

            %% Push notification endpoints
            {"/api/push/vapid-public-key", glack_push_handler, #{action => vapid_key}},
            {"/api/push/subscribe", glack_push_handler, #{action => subscribe}},

            %% WebSocket
            {"/ws", glack_ws_handler, []}
        ]}
    ]),

    {ok, Port} = application:get_env(glack_gateway, http_port),

    {ok, _} = cowboy:start_clear(
        glack_http_listener,
        [{port, Port}, {ip, {0, 0, 0, 0}}],
        #{
            env => #{dispatch => Dispatch},
            middlewares => [cowboy_router, glack_cors_middleware, cowboy_handler]
        }
    ),

    io:format("Glack Gateway started on port ~p~n", [Port]),

    glack_gateway_sup:start_link().

stop(_State) ->
    ok = cowboy:stop_listener(glack_http_listener),
    ok.
