-- +goose Up
-- What every request to a model used. It has no foreign key, so what was spent
-- stays known after its chat is deleted.
CREATE TABLE IF NOT EXISTS usage_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at INTEGER NOT NULL,  -- Unix timestamp in seconds
    session_id TEXT NOT NULL,  -- The chat, also for a request of its subagent
    kind TEXT NOT NULL,  -- chat, helper or service
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,  -- Without the cached ones
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    cost REAL NOT NULL DEFAULT 0,
    chat_cost REAL NOT NULL DEFAULT 0  -- The same request on the chat's model
);
CREATE INDEX IF NOT EXISTS idx_usage_log_created_at ON usage_log (created_at);
CREATE INDEX IF NOT EXISTS idx_usage_log_session_id ON usage_log (session_id);

-- Earlier requests left only their messages. What a session used in all is
-- known from its last request alone, and its cost includes its subagents'.
INSERT INTO usage_log (created_at, session_id, kind, provider, model, input_tokens, output_tokens, cost, chat_cost)
SELECT
    created_at,
    COALESCE(NULLIF(parent_session_id, ''), session_id),
    CASE WHEN COALESCE(parent_session_id, '') = '' THEN 'chat' ELSE 'helper' END,
    provider,
    model,
    CASE WHEN nth = 1 THEN prompt_tokens ELSE 0 END,
    CASE WHEN nth = 1 THEN completion_tokens ELSE 0 END,
    CASE WHEN nth = 1 AND COALESCE(parent_session_id, '') = '' THEN cost ELSE 0 END,
    CASE WHEN nth = 1 AND COALESCE(parent_session_id, '') = '' THEN cost ELSE 0 END
FROM (
    SELECT
        m.created_at, m.session_id, m.provider, m.model,
        s.parent_session_id, s.prompt_tokens, s.completion_tokens, s.cost,
        ROW_NUMBER() OVER (PARTITION BY m.session_id ORDER BY m.created_at DESC, m.rowid DESC) AS nth
    FROM messages m
    JOIN sessions s ON s.id = m.session_id
    WHERE m.role = 'assistant' AND COALESCE(m.model, '') <> '' AND COALESCE(m.provider, '') <> ''
);

-- +goose Down
DROP INDEX IF EXISTS idx_usage_log_session_id;
DROP INDEX IF EXISTS idx_usage_log_created_at;
DROP TABLE IF EXISTS usage_log;
