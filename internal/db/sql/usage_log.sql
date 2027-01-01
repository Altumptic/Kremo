-- name: CreateUsage :exec
INSERT INTO usage_log (
    created_at, session_id, kind, provider, model,
    input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
    cost, chat_cost
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);

-- name: UsageSince :many
-- Quarters of an hour are the coarsest slots that every time zone's days are
-- made of.
SELECT
    CAST(created_at / 900 * 900 AS INTEGER) AS slot,
    kind,
    provider,
    model,
    COUNT(*) AS requests,
    CAST(SUM(input_tokens) AS INTEGER) AS input_tokens,
    CAST(SUM(output_tokens) AS INTEGER) AS output_tokens,
    CAST(SUM(cache_read_tokens) AS INTEGER) AS cache_read_tokens,
    CAST(SUM(cache_write_tokens) AS INTEGER) AS cache_write_tokens,
    CAST(SUM(cost) AS REAL) AS cost,
    CAST(SUM(chat_cost) AS REAL) AS chat_cost
FROM usage_log
WHERE created_at >= ?
GROUP BY slot, kind, provider, model
ORDER BY slot;

-- name: UsageOfSession :many
SELECT
    kind,
    provider,
    model,
    COUNT(*) AS requests,
    CAST(SUM(input_tokens) AS INTEGER) AS input_tokens,
    CAST(SUM(output_tokens) AS INTEGER) AS output_tokens,
    CAST(SUM(cache_read_tokens) AS INTEGER) AS cache_read_tokens,
    CAST(SUM(cache_write_tokens) AS INTEGER) AS cache_write_tokens,
    CAST(SUM(cost) AS REAL) AS cost,
    CAST(SUM(chat_cost) AS REAL) AS chat_cost
FROM usage_log
WHERE session_id = ?
GROUP BY kind, provider, model
ORDER BY MIN(id);
