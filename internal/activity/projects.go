package activity

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"golang.org/x/sync/errgroup"

	"github.com/Altumptic/Kremo/internal/db"
	"github.com/Altumptic/Kremo/internal/projects"
)

// Options choose what a report covers.
type Options struct {
	// Days is how many days to cover. Zero means [DefaultDays].
	Days int
	// Until is the last of them. Zero means today.
	Until time.Time
	// Path is the project the service belongs to.
	Path string
	// DataDir is where that project keeps its data.
	DataDir string
	// All adds every other project opened with Kremo.
	All bool
	// Now is the current time, for tests. Zero means the real one.
	Now time.Time
}

// openAtOnce bounds how many databases are read at the same time.
const openAtOnce = 4

// Report adds up the activity of this project, or of all of them.
func (s *Service) Report(ctx context.Context, opts Options) (Report, error) {
	now := opts.Now
	if now.IsZero() {
		now = time.Now()
	}
	b := newBuilder(now, opts.Days, opts.Until)
	own, err := readUsage(ctx, s.conn)
	if err != nil {
		return Report{}, err
	}
	b.add(opts.Path, own)
	if opts.All {
		list, err := projects.List()
		if err != nil {
			return Report{}, err
		}
		b.addProjects(ctx, list, opts.DataDir)
	}
	return b.report(), ctx.Err()
}

// ReportAll adds up the activity of every project without one of its own.
func ReportAll(ctx context.Context, days int, until time.Time) (Report, error) {
	list, err := projects.List()
	if err != nil {
		return Report{}, err
	}
	b := newBuilder(time.Now(), days, until)
	b.addProjects(ctx, list, "")
	return b.report(), ctx.Err()
}

// addProjects reads the databases of the given projects, each data directory
// once. One that can't be read is named in the report and does not spoil it.
func (b *builder) addProjects(ctx context.Context, list []projects.Project, except string) {
	type result struct {
		path string
		rows []db.UsageSinceRow
		err  error
	}
	seen := map[string]bool{dirKey(except): true}
	var results []*result
	var group errgroup.Group
	group.SetLimit(openAtOnce)
	for _, p := range list {
		key := dirKey(p.DataDir)
		if p.DataDir == "" || seen[key] {
			continue
		}
		seen[key] = true
		path := filepath.Join(p.DataDir, "kremo.db")
		if _, err := os.Stat(path); err != nil {
			continue
		}
		r := &result{path: p.Path}
		results = append(results, r)
		group.Go(func() error {
			r.rows, r.err = readProject(ctx, path)
			return nil
		})
	}
	_ = group.Wait()
	for _, r := range results {
		if r.err != nil {
			slog.Warn("Failed to read a project's activity", "project", r.path, "error", r.err)
			b.unread = append(b.unread, r.path)
			continue
		}
		b.add(r.path, r.rows)
	}
}

// dirKey makes two spellings of one directory equal.
func dirKey(dir string) string {
	if dir == "" {
		return ""
	}
	if info, err := filepath.EvalSymlinks(dir); err == nil {
		dir = info
	}
	return filepath.Clean(dir)
}

func readProject(ctx context.Context, path string) ([]db.UsageSinceRow, error) {
	conn, err := db.ConnectReadOnly(ctx, path)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	return readUsage(ctx, conn)
}

// readUsage reads everything that was used, which is what the totals of all
// time and the first day come from. A project that this
// version has not opened yet has no log, so its requests are taken from its
// messages, as the migration will do.
func readUsage(ctx context.Context, conn *sql.DB) ([]db.UsageSinceRow, error) {
	var name string
	err := conn.QueryRowContext(ctx, `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'usage_log'`).Scan(&name)
	if err == nil {
		return db.New(conn).UsageSince(ctx, 0)
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	rows, err := conn.QueryContext(ctx, usageFromMessages)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []db.UsageSinceRow
	for rows.Next() {
		r := db.UsageSinceRow{Requests: 1}
		if err := rows.Scan(&r.Slot, &r.Kind, &r.Provider, &r.Model, &r.InputTokens, &r.OutputTokens, &r.Cost); err != nil {
			return nil, err
		}
		r.ChatCost = r.Cost
		out = append(out, r)
	}
	return out, rows.Err()
}

// usageFromMessages reads what the migration that added the log puts in it.
const usageFromMessages = `
SELECT
    created_at,
    CASE WHEN COALESCE(parent_session_id, '') = '' THEN 'chat' ELSE 'helper' END,
    provider,
    model,
    CASE WHEN nth = 1 THEN prompt_tokens ELSE 0 END,
    CASE WHEN nth = 1 THEN completion_tokens ELSE 0 END,
    CASE WHEN nth = 1 AND COALESCE(parent_session_id, '') = '' THEN cost ELSE 0 END
FROM (
    SELECT
        m.created_at, m.provider, m.model,
        s.parent_session_id, s.prompt_tokens, s.completion_tokens, s.cost,
        ROW_NUMBER() OVER (PARTITION BY m.session_id ORDER BY m.created_at DESC, m.rowid DESC) AS nth
    FROM messages m
    JOIN sessions s ON s.id = m.session_id
    WHERE m.role = 'assistant' AND COALESCE(m.model, '') <> '' AND COALESCE(m.provider, '') <> ''
)
ORDER BY created_at`
