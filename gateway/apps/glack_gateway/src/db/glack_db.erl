-module(glack_db).

-export([init/0, get_connection/0, return_connection/1]).
-export([query/2, query/3, execute/2, execute/3]).

-define(POOL_NAME, glack_db_pool).

%% Initialize database and connection pool
init() ->
    {ok, DbPath} = application:get_env(glack_gateway, database_path),

    %% Ensure directory exists
    filelib:ensure_dir(DbPath),

    %% Create pool
    PoolArgs = [
        {name, {local, ?POOL_NAME}},
        {worker_module, glack_db_worker},
        {size, 5},
        {max_overflow, 10}
    ],
    WorkerArgs = [{db_path, DbPath}],

    {ok, _} = poolboy:start_link(PoolArgs, WorkerArgs),

    %% Run schema
    ok = run_schema(DbPath),

    %% Run migrations for new features
    ok = run_migrations(DbPath),

    %% Create default channel if none exist
    ok = create_default_channel(),

    ok.

run_schema(DbPath) ->
    {ok, Conn} = esqlite3:open(DbPath),
    SchemaPath = code:priv_dir(glack_gateway) ++ "/schema.sql",
    {ok, Schema} = file:read_file(SchemaPath),
    Statements = binary:split(Schema, <<";">>, [global, trim_all]),
    lists:foreach(
        fun(Stmt) ->
            case string:trim(binary_to_list(Stmt)) of
                "" -> ok;
                _ -> esqlite3:q(Conn, Stmt)
            end
        end,
        Statements
    ),
    esqlite3:close(Conn),
    ok.

run_migrations(DbPath) ->
    {ok, Conn} = esqlite3:open(DbPath),
    %% Migration 1: Add message edit/delete/reply columns
    migrate_messages(Conn),
    %% Migration 1b: Add admin column on users and bootstrap first admin
    migrate_users_admin(Conn),
    %% Migration 1c: Add DM support on channels
    migrate_channels_dm(Conn),
    %% Migration 1d: Add thread_id column to messages
    migrate_messages_threads(Conn),
    %% Migration 1e: Add user themes tables
    migrate_user_themes(Conn),
    %% Migration 1f: Add whiteboard channel support
    migrate_whiteboard(Conn),
    %% Migration 1g: Clean zombie records
    clean_zombie_records(Conn),
    %% Migration 1h: Add roles tables
    migrate_roles(Conn),
    %% Migration 1i: Add is_banned column to users
    migrate_banned(Conn),
    %% Migration 1j: Add push_subscriptions table
    migrate_push_subscriptions(Conn),
    %% Migration 2: Run schema_v2.sql for new tables
    MigrationPath = code:priv_dir(glack_gateway) ++ "/schema_v2.sql",
    case file:read_file(MigrationPath) of
        {ok, Schema} ->
            Statements = binary:split(Schema, <<";">>, [global, trim_all]),
            lists:foreach(
                fun(Stmt) ->
                    case string:trim(binary_to_list(Stmt)) of
                        "" -> ok;
                        _ -> catch esqlite3:q(Conn, Stmt)
                    end
                end,
                Statements
            );
        {error, _} -> ok
    end,
    esqlite3:close(Conn),
    ok.

migrate_messages(Conn) ->
    case esqlite3:q(Conn, "PRAGMA table_info(messages)") of
        Rows when is_list(Rows) ->
            ColumnNames = [column_name(R) || R <- Rows, column_name(R) =/= undefined],
            case lists:member(<<"edited_at">>, ColumnNames) of
                false ->
                    catch esqlite3:q(Conn, "ALTER TABLE messages ADD COLUMN edited_at TEXT"),
                    catch esqlite3:q(Conn, "ALTER TABLE messages ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0"),
                    catch esqlite3:q(Conn, "ALTER TABLE messages ADD COLUMN reply_to_id TEXT");
                true -> ok
            end;
        _ -> ok
    end.

migrate_users_admin(Conn) ->
    case esqlite3:q(Conn, "PRAGMA table_info(users)") of
        Rows when is_list(Rows) ->
            ColumnNames = [column_name(R) || R <- Rows, column_name(R) =/= undefined],
            case lists:member(<<"is_admin">>, ColumnNames) of
                false ->
                    catch esqlite3:q(Conn, "ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0");
                true ->
                    ok
            end,
            bootstrap_first_admin(Conn);
        _ -> ok
    end.

migrate_channels_dm(Conn) ->
    case esqlite3:q(Conn, "PRAGMA table_info(channels)") of
        Rows when is_list(Rows) ->
            ColumnNames = [column_name(R) || R <- Rows, column_name(R) =/= undefined],
            case lists:member(<<"is_dm">>, ColumnNames) of
                false ->
                    catch esqlite3:q(Conn, "ALTER TABLE channels ADD COLUMN is_dm INTEGER NOT NULL DEFAULT 0");
                true ->
                    ok
            end;
        _ ->
            ok
    end,

    catch esqlite3:q(
        Conn,
        "CREATE TABLE IF NOT EXISTS dm_channels ("
        "channel_id TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,"
        "user1_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
        "user2_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
        "created_at TEXT NOT NULL DEFAULT (datetime('now'))," 
        "CHECK (user1_id <> user2_id),"
        "UNIQUE(user1_id, user2_id)"
        ")"
    ),
    catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_dm_channels_user1 ON dm_channels(user1_id)"),
    catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_dm_channels_user2 ON dm_channels(user2_id)").

bootstrap_first_admin(Conn) ->
    case esqlite3:q(Conn, "SELECT COUNT(*) FROM users WHERE is_admin = 1") of
        [[Count]] when Count > 0 ->
            ok;
        [[0]] ->
            case esqlite3:q(Conn, "SELECT id FROM users ORDER BY created_at ASC LIMIT 1") of
                [[UserId]] when UserId =/= undefined ->
                    catch esqlite3:q(Conn, "UPDATE users SET is_admin = 1 WHERE id = ?", [UserId]),
                    ok;
                _ -> ok
            end;
        _ -> ok
    end.

column_name(Row) when is_tuple(Row), tuple_size(Row) >= 2 ->
    element(2, Row);
column_name(Row) when is_list(Row), length(Row) >= 2 ->
    lists:nth(2, Row);
column_name(_) ->
    undefined.

migrate_messages_threads(Conn) ->
    case esqlite3:q(Conn, "PRAGMA table_info(messages)") of
        Rows when is_list(Rows) ->
            ColumnNames = [column_name(R) || R <- Rows, column_name(R) =/= undefined],
            case lists:member(<<"thread_id">>, ColumnNames) of
                false ->
                    catch esqlite3:q(Conn, "ALTER TABLE messages ADD COLUMN thread_id TEXT"),
                    catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_messages_thread_id ON messages(thread_id)");
                true -> ok
            end;
        _ -> ok
    end.

migrate_user_themes(Conn) ->
    %% Create user_themes table
    catch esqlite3:q(
        Conn,
        "CREATE TABLE IF NOT EXISTS user_themes ("
        "id TEXT PRIMARY KEY,"
        "user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
        "name TEXT NOT NULL,"
        "css_content TEXT NOT NULL,"
        "created_at TEXT NOT NULL DEFAULT (datetime('now'))"
        ")"
    ),
    catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_user_themes_user_id ON user_themes(user_id)").

migrate_whiteboard(Conn) ->
    %% Create whiteboard_snapshots table
    catch esqlite3:q(
        Conn,
        "CREATE TABLE IF NOT EXISTS whiteboard_snapshots ("
        "channel_id TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,"
        "snapshot TEXT NOT NULL DEFAULT '{}',"
        "updated_at TEXT NOT NULL DEFAULT (datetime('now'))"
        ")"
    ),
    %% Update channels CHECK constraint to allow 'whiteboard' type.
    %% SQLite doesn't support ALTER CONSTRAINT, so we recreate the table.
    %% Only do this if the current CHECK doesn't include 'whiteboard'.
    case esqlite3:q(Conn, "SELECT sql FROM sqlite_master WHERE type='table' AND name='channels'") of
        [[CreateSql]] when is_binary(CreateSql) ->
            case binary:match(CreateSql, <<"whiteboard">>) of
                nomatch ->
                    catch esqlite3:q(Conn, "PRAGMA foreign_keys = OFF"),
                    catch esqlite3:q(Conn, "BEGIN TRANSACTION"),
                    catch esqlite3:q(Conn, "ALTER TABLE channels RENAME TO channels_old"),
                    catch esqlite3:q(Conn,
                        "CREATE TABLE channels ("
                        "id TEXT PRIMARY KEY,"
                        "name TEXT NOT NULL,"
                        "type TEXT NOT NULL CHECK (type IN ('text', 'voice', 'whiteboard')),"
                        "is_dm INTEGER NOT NULL DEFAULT 0,"
                        "description TEXT,"
                        "position INTEGER NOT NULL DEFAULT 0,"
                        "created_at TEXT NOT NULL DEFAULT (datetime('now'))"
                        ")"
                    ),
                    catch esqlite3:q(Conn,
                        "INSERT INTO channels SELECT * FROM channels_old"
                    ),
                    catch esqlite3:q(Conn, "DROP TABLE channels_old"),
                    catch esqlite3:q(Conn, "COMMIT"),
                    catch esqlite3:q(Conn, "PRAGMA foreign_keys = ON"),
                    repair_channels_foreign_keys(Conn),
                    ok;
                _ ->
                    repair_channels_foreign_keys(Conn),
                    ok
            end;
        _ ->
            repair_channels_foreign_keys(Conn),
            ok
    end.

clean_zombie_records(Conn) ->
    %% Remove DM channels that reference non-existent channels
    catch esqlite3:q(Conn,
        "DELETE FROM dm_channels WHERE channel_id NOT IN (SELECT id FROM channels)"
    ),
    %% Remove messages that reference non-existent channels
    catch esqlite3:q(Conn,
        "DELETE FROM messages WHERE channel_id NOT IN (SELECT id FROM channels)"
    ),
    %% Remove messages that reference non-existent users
    catch esqlite3:q(Conn,
        "DELETE FROM messages WHERE user_id NOT IN (SELECT id FROM users)"
    ),
    %% Remove pins that reference non-existent channels or messages
    catch esqlite3:q(Conn,
        "DELETE FROM pins WHERE channel_id NOT IN (SELECT id FROM channels)"
    ),
    catch esqlite3:q(Conn,
        "DELETE FROM pins WHERE message_id NOT IN (SELECT id FROM messages)"
    ),
    %% Remove read_status that reference non-existent channels
    catch esqlite3:q(Conn,
        "DELETE FROM read_status WHERE channel_id NOT IN (SELECT id FROM channels)"
    ),
    %% Remove channel_user_settings that reference non-existent channels
    catch esqlite3:q(Conn,
        "DELETE FROM channel_user_settings WHERE channel_id NOT IN (SELECT id FROM channels)"
    ),
    %% Remove whiteboard snapshots that reference non-existent channels
    catch esqlite3:q(Conn,
        "DELETE FROM whiteboard_snapshots WHERE channel_id NOT IN (SELECT id FROM channels)"
    ),
    ok.

repair_channels_foreign_keys(Conn) ->
    %% Historical migration bug: renaming channels -> channels_old can leave
    %% dependent tables still referencing channels_old in FK clauses.
    %% Repair any such tables in-place while preserving data.
    case esqlite3:q(
        Conn,
        "SELECT name FROM sqlite_master WHERE type='table' AND sql LIKE '%channels_old%'"
    ) of
        [] ->
            ok;
        _ ->
            catch esqlite3:q(Conn, "PRAGMA foreign_keys = OFF"),
            catch esqlite3:q(Conn, "BEGIN TRANSACTION"),

            %% messages
            case has_channels_old_fk(Conn, <<"messages">>) of
                true ->
                    catch esqlite3:q(Conn, "ALTER TABLE messages RENAME TO messages_old_fk"),
                    catch esqlite3:q(Conn,
                        "CREATE TABLE messages ("
                        "id TEXT PRIMARY KEY,"
                        "channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,"
                        "user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
                        "content TEXT NOT NULL,"
                        "created_at TEXT NOT NULL DEFAULT (datetime('now')),"
                        "edited_at TEXT,"
                        "deleted INTEGER NOT NULL DEFAULT 0,"
                        "reply_to_id TEXT,"
                        "thread_id TEXT"
                        ")"
                    ),
                    catch esqlite3:q(Conn,
                        "INSERT INTO messages (id, channel_id, user_id, content, created_at, edited_at, deleted, reply_to_id, thread_id) "
                        "SELECT id, channel_id, user_id, content, created_at, edited_at, deleted, reply_to_id, thread_id FROM messages_old_fk"
                    ),
                    catch esqlite3:q(Conn, "DROP TABLE messages_old_fk");
                false ->
                    ok
            end,

            %% dm_channels
            case has_channels_old_fk(Conn, <<"dm_channels">>) of
                true ->
                    catch esqlite3:q(Conn, "ALTER TABLE dm_channels RENAME TO dm_channels_old_fk"),
                    catch esqlite3:q(Conn,
                        "CREATE TABLE dm_channels ("
                        "channel_id TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,"
                        "user1_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
                        "user2_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
                        "created_at TEXT NOT NULL DEFAULT (datetime('now')),"
                        "CHECK (user1_id <> user2_id),"
                        "UNIQUE(user1_id, user2_id)"
                        ")"
                    ),
                    catch esqlite3:q(Conn,
                        "INSERT INTO dm_channels (channel_id, user1_id, user2_id, created_at) "
                        "SELECT channel_id, user1_id, user2_id, created_at FROM dm_channels_old_fk"
                    ),
                    catch esqlite3:q(Conn, "DROP TABLE dm_channels_old_fk");
                false ->
                    ok
            end,

            %% whiteboard_snapshots
            case has_channels_old_fk(Conn, <<"whiteboard_snapshots">>) of
                true ->
                    catch esqlite3:q(Conn, "ALTER TABLE whiteboard_snapshots RENAME TO whiteboard_snapshots_old_fk"),
                    catch esqlite3:q(Conn,
                        "CREATE TABLE whiteboard_snapshots ("
                        "channel_id TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,"
                        "snapshot TEXT NOT NULL DEFAULT '{}',"
                        "updated_at TEXT NOT NULL DEFAULT (datetime('now'))"
                        ")"
                    ),
                    catch esqlite3:q(Conn,
                        "INSERT INTO whiteboard_snapshots (channel_id, snapshot, updated_at) "
                        "SELECT channel_id, snapshot, updated_at FROM whiteboard_snapshots_old_fk"
                    ),
                    catch esqlite3:q(Conn, "DROP TABLE whiteboard_snapshots_old_fk");
                false ->
                    ok
            end,

            %% pins
            case has_channels_old_fk(Conn, <<"pins">>) of
                true ->
                    catch esqlite3:q(Conn, "ALTER TABLE pins RENAME TO pins_old_fk"),
                    catch esqlite3:q(Conn,
                        "CREATE TABLE pins ("
                        "id TEXT PRIMARY KEY,"
                        "channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,"
                        "message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,"
                        "pinned_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
                        "created_at TEXT NOT NULL DEFAULT (datetime('now')),"
                        "UNIQUE(channel_id, message_id)"
                        ")"
                    ),
                    catch esqlite3:q(Conn,
                        "INSERT INTO pins (id, channel_id, message_id, pinned_by, created_at) "
                        "SELECT id, channel_id, message_id, pinned_by, created_at FROM pins_old_fk"
                    ),
                    catch esqlite3:q(Conn, "DROP TABLE pins_old_fk");
                false ->
                    ok
            end,

            %% channel_user_settings
            case has_channels_old_fk(Conn, <<"channel_user_settings">>) of
                true ->
                    catch esqlite3:q(Conn, "ALTER TABLE channel_user_settings RENAME TO channel_user_settings_old_fk"),
                    catch esqlite3:q(Conn,
                        "CREATE TABLE channel_user_settings ("
                        "user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
                        "channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,"
                        "muted INTEGER NOT NULL DEFAULT 0,"
                        "PRIMARY KEY(user_id, channel_id)"
                        ")"
                    ),
                    catch esqlite3:q(Conn,
                        "INSERT INTO channel_user_settings (user_id, channel_id, muted) "
                        "SELECT user_id, channel_id, muted FROM channel_user_settings_old_fk"
                    ),
                    catch esqlite3:q(Conn, "DROP TABLE channel_user_settings_old_fk");
                false ->
                    ok
            end,

            %% read_status
            case has_channels_old_fk(Conn, <<"read_status">>) of
                true ->
                    catch esqlite3:q(Conn, "ALTER TABLE read_status RENAME TO read_status_old_fk"),
                    catch esqlite3:q(Conn,
                        "CREATE TABLE read_status ("
                        "user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
                        "channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,"
                        "last_read_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,"
                        "last_read_at TEXT NOT NULL DEFAULT (datetime('now')),"
                        "PRIMARY KEY(user_id, channel_id)"
                        ")"
                    ),
                    catch esqlite3:q(Conn,
                        "INSERT INTO read_status (user_id, channel_id, last_read_message_id, last_read_at) "
                        "SELECT user_id, channel_id, last_read_message_id, last_read_at FROM read_status_old_fk"
                    ),
                    catch esqlite3:q(Conn, "DROP TABLE read_status_old_fk");
                false ->
                    ok
            end,

            %% Recreate relevant indexes/triggers if absent
            catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel_id, created_at DESC)"),
            catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_messages_user ON messages(user_id)"),
            catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_messages_thread_id ON messages(thread_id)"),
            catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_dm_channels_user1 ON dm_channels(user1_id)"),
            catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_dm_channels_user2 ON dm_channels(user2_id)"),
            catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_pins_channel ON pins(channel_id, created_at DESC)"),
            catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_read_status_channel ON read_status(channel_id)"),

            catch esqlite3:q(Conn, "COMMIT"),
            catch esqlite3:q(Conn, "PRAGMA foreign_keys = ON"),
            ok
    end.

has_channels_old_fk(Conn, TableName) ->
    QuerySql = lists:flatten(
        io_lib:format(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name = '~s'",
            [binary_to_list(TableName)]
        )
    ),
    case esqlite3:q(
        Conn,
        QuerySql
    ) of
        [[TableSql]] when is_binary(TableSql) ->
            case binary:match(TableSql, <<"channels_old">>) of
                nomatch -> false;
                _ -> true
            end;
        _ ->
            false
    end.

migrate_roles(Conn) ->
    case esqlite3:q(Conn, "SELECT name FROM sqlite_master WHERE type='table' AND name='roles'") of
        [] ->
            catch esqlite3:q(Conn,
                "CREATE TABLE roles ("
                "id TEXT PRIMARY KEY,"
                "name TEXT NOT NULL UNIQUE,"
                "color TEXT NOT NULL DEFAULT '#99aab5',"
                "permissions TEXT NOT NULL DEFAULT '[]',"
                "position INTEGER NOT NULL DEFAULT 0,"
                "created_at TEXT NOT NULL DEFAULT (datetime('now'))"
                ")"
            ),
            catch esqlite3:q(Conn,
                "CREATE TABLE user_roles ("
                "user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
                "role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,"
                "assigned_at TEXT NOT NULL DEFAULT (datetime('now')),"
                "PRIMARY KEY (user_id, role_id)"
                ")"
            ),
            catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON user_roles(user_id)"),
            catch esqlite3:q(Conn, "CREATE INDEX IF NOT EXISTS idx_user_roles_role_id ON user_roles(role_id)");
        _ ->
            ok
    end.

migrate_banned(Conn) ->
    case esqlite3:q(Conn, "PRAGMA table_info(users)") of
        Rows when is_list(Rows) ->
            ColumnNames = [column_name(R) || R <- Rows, column_name(R) =/= undefined],
            case lists:member(<<"is_banned">>, ColumnNames) of
                false ->
                    catch esqlite3:q(Conn, "ALTER TABLE users ADD COLUMN is_banned INTEGER NOT NULL DEFAULT 0");
                true -> ok
            end;
        _ -> ok
    end.

migrate_push_subscriptions(Conn) ->
    catch esqlite3:q(Conn,
        "CREATE TABLE IF NOT EXISTS push_subscriptions ("
        "  id         TEXT PRIMARY KEY,"
        "  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
        "  endpoint   TEXT NOT NULL,"
        "  p256dh     TEXT NOT NULL,"
        "  auth       TEXT NOT NULL,"
        "  created_at TEXT NOT NULL DEFAULT (datetime('now')),"
        "  UNIQUE(user_id, endpoint)"
        ")"
    ),
    catch esqlite3:q(Conn,
        "CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id)"
    ).

create_default_channel() ->
    case query("SELECT id FROM channels WHERE name = ?", [<<"general">>]) of
        {ok, []} ->
            Id = glack_uuid:generate(),
            execute(
                "INSERT INTO channels (id, name, type, description, position) VALUES (?, ?, ?, ?, ?)",
                [Id, <<"general">>, <<"text">>, <<"General discussion">>, 0]
            ),
            ok;
        {ok, _} ->
            ok
    end.

get_connection() ->
    poolboy:checkout(?POOL_NAME).

return_connection(Worker) ->
    poolboy:checkin(?POOL_NAME, Worker).

%% Query helpers
query(Sql, Params) ->
    Worker = get_connection(),
    try
        gen_server:call(Worker, {query, Sql, Params})
    after
        return_connection(Worker)
    end.

query(Sql, Params, Opts) ->
    Worker = get_connection(),
    try
        gen_server:call(Worker, {query, Sql, Params, Opts})
    after
        return_connection(Worker)
    end.

execute(Sql, Params) ->
    Worker = get_connection(),
    try
        gen_server:call(Worker, {execute, Sql, Params})
    after
        return_connection(Worker)
    end.

execute(Sql, Params, Opts) ->
    Worker = get_connection(),
    try
        gen_server:call(Worker, {execute, Sql, Params, Opts})
    after
        return_connection(Worker)
    end.
