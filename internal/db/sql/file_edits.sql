-- name: LatestPromptID :one
-- The latest message of the user in the top session, which is found by walking
-- up from a session, such as that of a subagent.
WITH RECURSIVE up (id, parent_session_id) AS (
    SELECT s.id, s.parent_session_id FROM sessions s WHERE s.id = sqlc.arg(session_id)
    UNION
    SELECT p.id, p.parent_session_id FROM sessions p JOIN up ON p.id = up.parent_session_id
)
SELECT m.id
FROM messages m
JOIN up ON up.id = m.session_id
WHERE COALESCE(up.parent_session_id, '') = '' AND m.role = 'user'
ORDER BY m.created_at DESC, m.rowid DESC
LIMIT 1;

-- name: CreateFileEdit :exec
INSERT INTO file_edits (message_id, path, before, after, created_at)
VALUES (?, ?, ?, ?, strftime('%s', 'now'));

-- name: ListFileEditsSince :many
-- The edits that belong to messages of a session from the time of one of them
-- on. Timestamps have whole seconds, so the caller drops what came before it.
SELECT e.*
FROM file_edits e
JOIN messages m ON m.id = e.message_id
WHERE m.session_id = sqlc.arg(session_id)
  AND m.created_at >= (SELECT s.created_at FROM messages s WHERE s.id = sqlc.arg(message_id))
ORDER BY e.id ASC;

-- name: FirstFileEdits :many
-- What every file edited in a session was before the first of its edits.
SELECT e.id, e.path, e.before
FROM file_edits e
WHERE e.id IN (
    SELECT MIN(f.id)
    FROM file_edits f
    JOIN messages m ON m.id = f.message_id
    WHERE m.session_id = sqlc.arg(session_id)
    GROUP BY f.path
)
ORDER BY e.id ASC;

-- name: DeleteFileEdit :exec
DELETE FROM file_edits WHERE id = ?;

-- name: MoveFileEdit :exec
-- Keeps an edit that outlives its message under an earlier one.
UPDATE file_edits SET message_id = ? WHERE id = ?;
