-- Glack Database Schema V2 - Discord-like features
PRAGMA foreign_keys = ON;

-- Reactions table
CREATE TABLE IF NOT EXISTS reactions (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(message_id, user_id, emoji)
);
CREATE INDEX IF NOT EXISTS idx_reactions_message ON reactions(message_id);
CREATE INDEX IF NOT EXISTS idx_reactions_user ON reactions(user_id);

-- Pinned messages
CREATE TABLE IF NOT EXISTS pins (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    pinned_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(channel_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_pins_channel ON pins(channel_id, created_at DESC);

-- Custom emoji
CREATE TABLE IF NOT EXISTS custom_emoji (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    image_url TEXT NOT NULL,
    uploaded_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_custom_emoji_name ON custom_emoji(name);

-- User settings (generic key-value per user)
CREATE TABLE IF NOT EXISTS user_settings (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    setting_key TEXT NOT NULL,
    setting_value TEXT NOT NULL,
    PRIMARY KEY(user_id, setting_key)
);

-- Channel-specific user settings (mute, notification preferences)
CREATE TABLE IF NOT EXISTS channel_user_settings (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    muted INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(user_id, channel_id)
);

-- Blocked users
CREATE TABLE IF NOT EXISTS blocks (
    blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY(blocker_id, blocked_id)
);

-- Reports
CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Read status (last read message per channel per user)
CREATE TABLE IF NOT EXISTS read_status (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    last_read_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
    last_read_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY(user_id, channel_id)
);
CREATE INDEX IF NOT EXISTS idx_read_status_channel ON read_status(channel_id);

-- Full-text search virtual table for messages
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
    content, message_id UNINDEXED, channel_id UNINDEXED, user_id UNINDEXED
);

-- Triggers to keep FTS in sync with messages
CREATE TRIGGER IF NOT EXISTS messages_fts_insert AFTER INSERT ON messages BEGIN
    INSERT INTO messages_fts(content, message_id, channel_id, user_id)
    VALUES (NEW.content, NEW.id, NEW.channel_id, NEW.user_id);
END;

CREATE TRIGGER IF NOT EXISTS messages_fts_update AFTER UPDATE OF content ON messages BEGIN
    DELETE FROM messages_fts WHERE message_id = OLD.id;
    INSERT INTO messages_fts(content, message_id, channel_id, user_id)
    VALUES (NEW.content, NEW.id, NEW.channel_id, NEW.user_id);
END;

CREATE TRIGGER IF NOT EXISTS messages_fts_delete AFTER DELETE ON messages BEGIN
    DELETE FROM messages_fts WHERE message_id = OLD.id;
END;
