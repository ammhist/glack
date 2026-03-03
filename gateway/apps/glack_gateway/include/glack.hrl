%% User record
-record(user, {
    id :: binary(),
    username :: binary(),
    display_name :: binary(),
    password_hash :: binary(),
    is_admin :: 0 | 1,
    is_banned :: 0 | 1,
    avatar_url :: binary() | undefined,
    created_at :: binary()
}).

%% Session record
-record(session, {
    id :: binary(),
    user_id :: binary(),
    expires_at :: binary(),
    created_at :: binary()
}).

%% Channel record
-record(channel, {
    id :: binary(),
    name :: binary(),
    type :: text | voice | whiteboard,
    is_dm :: 0 | 1,
    description :: binary() | undefined,
    position :: integer(),
    created_at :: binary()
}).

%% Message record
-record(message, {
    id :: binary(),
    channel_id :: binary(),
    user_id :: binary(),
    content :: binary(),
    created_at :: binary(),
    edited_at :: binary() | undefined,
    deleted :: 0 | 1,
    reply_to_id :: binary() | undefined,
    thread_id :: binary() | undefined
}).

%% Presence record (in-memory)
-record(presence, {
    user_id :: binary(),
    status :: online | offline,
    voice_channel_id :: binary() | undefined,
    ws_pid :: pid() | undefined
}).

%% Reaction record
-record(reaction, {
    id :: binary(),
    message_id :: binary(),
    user_id :: binary(),
    emoji :: binary(),
    created_at :: binary()
}).

%% Pin record
-record(pin, {
    id :: binary(),
    channel_id :: binary(),
    message_id :: binary(),
    pinned_by :: binary(),
    created_at :: binary()
}).

%% Custom emoji record
-record(custom_emoji, {
    id :: binary(),
    name :: binary(),
    image_url :: binary(),
    uploaded_by :: binary(),
    created_at :: binary()
}).

%% Block record
-record(block, {
    blocker_id :: binary(),
    blocked_id :: binary(),
    created_at :: binary()
}).

%% Report record
-record(report, {
    id :: binary(),
    reporter_id :: binary(),
    message_id :: binary(),
    reason :: binary(),
    created_at :: binary()
}).

%% Read status record
-record(read_status, {
    user_id :: binary(),
    channel_id :: binary(),
    last_read_message_id :: binary() | undefined,
    last_read_at :: binary()
}).

%% Role record
-record(role, {
    id :: binary(),
    name :: binary(),
    color :: binary(),
    permissions :: binary(),   % raw JSON string, decoded on use
    position :: integer(),
    created_at :: binary()
}).
