-- +goose Up
-- What every edit of the agent replaced, so it can be undone. An edit belongs
-- to the message of the user that led to it, also when a subagent made it.
CREATE TABLE IF NOT EXISTS file_edits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id TEXT NOT NULL,
    path TEXT NOT NULL,
    before BLOB,  -- NULL when there was no file
    after BLOB NOT NULL,
    created_at INTEGER NOT NULL,  -- Unix timestamp in seconds
    FOREIGN KEY (message_id) REFERENCES messages (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_file_edits_message_id ON file_edits (message_id);

-- +goose Down
DROP INDEX IF EXISTS idx_file_edits_message_id;
DROP TABLE IF EXISTS file_edits;
