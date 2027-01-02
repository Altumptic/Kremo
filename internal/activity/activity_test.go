package activity

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Iskro/internal/db"
	"github.com/Altumptic/Iskro/internal/projects"
)

func open(t *testing.T, dir string) *sql.DB {
	t.Helper()
	conn, err := db.Connect(t.Context(), dir)
	require.NoError(t, err)
	t.Cleanup(func() { _ = db.Release(dir) })
	return conn
}

func put(t *testing.T, conn *sql.DB, at time.Time, kind Kind, model string, input int64, cost, chatCost float64) {
	t.Helper()
	require.NoError(t, db.New(conn).CreateUsage(t.Context(), db.CreateUsageParams{
		CreatedAt: at.Unix(), SessionID: "s", Kind: string(kind), Provider: "p", Model: model,
		InputTokens: input, OutputTokens: 1, CacheReadTokens: 1000, CacheWriteTokens: 2, Cost: cost, ChatCost: chatCost,
	}))
}

func TestReportDaysAndStreaks(t *testing.T) {
	t.Parallel()
	// Half an hour off, where a day does not start on a full hour of UTC.
	zone := time.FixedZone("half", 5*3600+1800)
	now := time.Date(2027, 3, 10, 9, 0, 0, 0, zone)
	conn := open(t, t.TempDir())
	day := func(n int, hour, minute int) time.Time { return time.Date(2027, 3, n, hour, minute, 0, 0, zone) }
	put(t, conn, day(1, 12, 0), KindChat, "brain", 10, 1, 1)
	put(t, conn, day(2, 12, 0), KindChat, "brain", 10, 1, 1)
	put(t, conn, day(3, 12, 0), KindChat, "brain", 10, 1, 1)
	put(t, conn, day(8, 0, 1), KindHelper, "hands", 500, 0.1, 2.1)
	put(t, conn, day(8, 23, 59), KindChat, "brain", 10, 1, 1)
	put(t, conn, day(9, 0, 1), KindChat, "brain", 10, 1, 1)
	put(t, conn, now.AddDate(-2, 0, 0), KindChat, "old", 1_000_000, 9, 9)

	r, err := NewService(conn).Report(t.Context(), Options{Path: "here", Now: now})
	require.NoError(t, err)
	require.Equal(t, "2027-03-10", r.To)
	var dates []string
	for _, d := range r.Days {
		dates = append(dates, d.Date)
	}
	require.Equal(t, []string{"2027-03-01", "2027-03-02", "2027-03-03", "2027-03-08", "2027-03-09"}, dates)
	require.EqualValues(t, 2, r.Days[3].Requests)
	require.EqualValues(t, 516, r.Days[3].Tokens, "what is read from the cache is counted apart")
	require.EqualValues(t, 2000, r.Days[3].CacheRead)
	require.Equal(t, 3, r.LongestStreak)
	require.Equal(t, 2, r.Streak, "an empty today does not end a streak")
	require.InDelta(t, 2, r.Saved, 1e-9)
	require.Equal(t, "hands", r.Models[0].Model, "the busiest model comes first")
	require.Len(t, r.Models, 2)
	require.Equal(t, "here", r.Projects[0].Path)
	require.Equal(t, "2025-03-10", r.Ever.First)
	require.Equal(t, 6, r.Ever.Days)
	require.Equal(t, 3, r.Ever.LongestStreak)
	require.EqualValues(t, 7, r.Ever.Total.Requests)

	// An earlier year, which ends on a day of its own.
	r, err = NewService(conn).Report(t.Context(), Options{Path: "here", Now: now, Until: time.Date(2025, 3, 20, 0, 0, 0, 0, time.UTC)})
	require.NoError(t, err)
	require.Equal(t, "2025-03-20", r.To)
	require.Len(t, r.Days, 1)
	require.Equal(t, "old", r.Models[0].Model)
	require.EqualValues(t, 1, r.Total.Requests)
	require.Zero(t, r.Streak)
	require.EqualValues(t, 7, r.Ever.Total.Requests, "all time does not depend on the period")

	r, err = NewService(conn).Report(t.Context(), Options{Path: "here", Now: now, Until: now.AddDate(1, 0, 0)})
	require.NoError(t, err)
	require.Equal(t, "2027-03-10", r.To, "days to come are left out")

	r, err = NewService(conn).Report(t.Context(), Options{Path: "here", Now: now.AddDate(0, 0, 2), Days: 3})
	require.NoError(t, err)
	require.Empty(t, r.Days)
	require.Zero(t, r.Streak)
	require.NotNil(t, r.Projects)
}

// The report of all projects reads each data directory once, including one
// this version never opened, and names those it can't read.
func TestReportAllProjects(t *testing.T) {
	home := t.TempDir()
	t.Setenv("ISKRO_GLOBAL_DATA", home)
	t.Setenv("XDG_DATA_HOME", home)
	now := time.Now()

	here, there, old, broken := t.TempDir(), t.TempDir(), t.TempDir(), t.TempDir()
	hereConn := open(t, here)
	put(t, hereConn, now, KindChat, "brain", 7, 1, 1)
	put(t, open(t, there), now, KindChat, "brain", 97, 1, 1)
	oldConn := open(t, old)
	seedMessages(t, oldConn, now)
	_, err := oldConn.ExecContext(t.Context(), `DROP TABLE usage_log`)
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(filepath.Join(broken, "iskro.db"), []byte("not a database, and long enough to be read as one"), 0o600))

	require.NoError(t, projects.Register("here", here))
	require.NoError(t, projects.Register("there", there))
	require.NoError(t, projects.Register("there again", there))
	require.NoError(t, projects.Register("old", old))
	require.NoError(t, projects.Register("broken", broken))
	require.NoError(t, projects.Register("gone", filepath.Join(home, "gone")))

	r, err := NewService(hereConn).Report(t.Context(), Options{Path: "here", DataDir: here, All: true})
	require.NoError(t, err)
	got := map[string]int64{}
	for _, p := range r.Projects {
		got[p.Path] = p.Tokens
	}
	require.Equal(t, map[string]int64{"old": 360, "there again": 100, "here": 10}, got)
	require.Equal(t, []string{"broken"}, r.Unread)
	require.Equal(t, 1, r.Streak)

	all, err := ReportAll(t.Context(), 0, time.Time{})
	require.NoError(t, err)
	require.Equal(t, r.Total, all.Total)
}

// seedMessages adds a chat of two replies with a subagent of one.
func seedMessages(t *testing.T, conn *sql.DB, now time.Time) {
	t.Helper()
	exec := func(query string, args ...any) {
		_, err := conn.ExecContext(context.Background(), query, args...)
		require.NoError(t, err)
	}
	exec(`INSERT INTO sessions (id, parent_session_id, title, prompt_tokens, completion_tokens, cost, created_at, updated_at) VALUES ('chat', NULL, 't', 100, 20, 0.5, ?1, ?1), ('sub', 'chat', 't', 200, 40, 0.2, ?1, ?1)`, now.Unix())
	exec(`INSERT INTO messages (id, session_id, role, parts, model, provider, created_at, updated_at) VALUES
		('1', 'chat', 'user', '[]', NULL, NULL, ?1, ?1),
		('2', 'chat', 'assistant', '[]', 'brain', 'p', ?1, ?1),
		('3', 'sub', 'assistant', '[]', 'hands', 'p', ?1, ?1),
		('4', 'chat', 'assistant', '[]', 'brain', 'p', ?1, ?1)`, now.Unix())
}

// The migration starts the log with the requests made before it.
func TestEarlierRequestsStartTheLog(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	conn := open(t, dir)
	now := time.Now()
	seedMessages(t, conn, now)
	_, err := conn.ExecContext(t.Context(), `DROP TABLE usage_log; DELETE FROM goose_db_version WHERE version_id >= 20270102000000`)
	require.NoError(t, err)
	before, err := readUsage(t.Context(), conn)
	require.NoError(t, err)
	require.Len(t, before, 3)
	require.NoError(t, db.Release(dir))

	conn = open(t, dir)
	chat, err := NewService(conn).Chat(t.Context(), "chat")
	require.NoError(t, err)
	require.EqualValues(t, 3, chat.Total.Requests)
	require.EqualValues(t, 360, chat.Total.Tokens)
	require.InDelta(t, 0.5, chat.Total.Cost, 1e-9, "a chat's cost already includes its subagents'")
	require.Zero(t, chat.Saved)

	// Deleting the chat does not take back what was spent.
	_, err = conn.ExecContext(t.Context(), `DELETE FROM sessions`)
	require.NoError(t, err)
	r, err := NewService(conn).Report(t.Context(), Options{})
	require.NoError(t, err)
	require.EqualValues(t, 360, r.Total.Tokens)
}

func TestYears(t *testing.T) {
	t.Parallel()
	now := time.Date(2027, 3, 10, 15, 0, 0, 0, time.UTC)
	days, until := Year(2024, now)
	require.Equal(t, 366, days)
	require.Equal(t, time.Date(2024, 12, 31, 0, 0, 0, 0, time.UTC), until)
	days, until = Year(2027, now)
	require.Equal(t, 69, days)
	require.Zero(t, until)

	r := Report{From: "2026-03-05", Ever: Ever{First: "2025-06-01"}}
	require.Equal(t, 2026, r.Earlier(0, now))
	r.From = "2026-01-01"
	require.Equal(t, 2025, r.Earlier(2026, now))
	r.From = "2025-01-01"
	require.Zero(t, r.Earlier(2025, now))
	require.Zero(t, Report{From: "2026-03-05"}.Earlier(0, now))
	require.Equal(t, 2026, Later(2025, now))
	require.Zero(t, Later(2026, now))
	require.Zero(t, Later(0, now))
}
