package db

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/Altumptic/Iskro/internal/vault"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// vaultFor sets a passcode and returns where it is kept. These tests share
// the vault's state, so none of them is parallel.
func vaultFor(t *testing.T) string {
	t.Helper()
	vault.Reset()
	dir := t.TempDir() // First, so that it is removed after the pool closes.
	t.Cleanup(func() {
		ResetPool()
		vault.Reset()
	})
	return filepath.Join(dir, vault.FileName)
}

func addSession(t *testing.T, conn *sql.DB, id string) {
	t.Helper()
	_, err := New(conn).CreateSession(t.Context(), CreateSessionParams{ID: id, Title: "таємна розмова " + id})
	require.NoError(t, err)
}

func requireSessions(t *testing.T, conn *sql.DB, want int) {
	t.Helper()
	var n int
	require.NoError(t, conn.QueryRowContext(t.Context(), "SELECT count(*) FROM sessions").Scan(&n))
	require.Equal(t, want, n)
}

func requireOnDisk(t *testing.T, dir string, encrypted bool) {
	t.Helper()
	files, err := filepath.Glob(filepath.Join(dir, "iskro.db*"))
	require.NoError(t, err)
	found := false
	for _, f := range files {
		if filepath.Ext(f) == ".db-shm" {
			continue // Only page numbers.
		}
		data, err := os.ReadFile(f)
		require.NoError(t, err)
		found = found || bytes.Contains(data, []byte("таємна"))
	}
	require.Equal(t, !encrypted, found)
	require.NoFileExists(t, filepath.Join(dir, "iskro.db"+replacedSuffix))
	require.NoFileExists(t, filepath.Join(dir, "iskro.db"+convertingSuffix))
}

func TestPasscodeEncryptsAnOpenDatabase(t *testing.T) {
	path, dir := vaultFor(t), filepath.Join(t.TempDir(), "with space #1 %")
	conn, err := Connect(t.Context(), dir)
	require.NoError(t, err)
	addSession(t, conn, "1")
	requireOnDisk(t, dir, false)

	require.NoError(t, vault.Create(path, "1234"))
	require.NoError(t, ApplyVault(t.Context(), dir))
	requireOnDisk(t, dir, true)
	requireSessions(t, conn, 1)
	addSession(t, conn, "2")
	requireOnDisk(t, dir, true)
	require.NoError(t, Release(dir))

	// Another process does not get in without the passcode.
	vault.Reset()
	_, err = Connect(t.Context(), dir)
	require.ErrorIs(t, err, ErrUnknownKey)
	require.NoError(t, vault.Unlock(path, "1234"))
	conn, err = Connect(t.Context(), dir)
	require.NoError(t, err)
	requireSessions(t, conn, 2)
	ro, err := ConnectReadOnly(t.Context(), filepath.Join(dir, "iskro.db"))
	require.NoError(t, err)
	requireSessions(t, ro, 2)
	require.NoError(t, ro.Close())

	require.NoError(t, vault.TurnOff(path, "1234"))
	require.NoError(t, ApplyVault(t.Context(), dir))
	requireSessions(t, conn, 2)
	requireOnDisk(t, dir, false)
}

func TestConnectConvertsAClosedDatabase(t *testing.T) {
	path, dir := vaultFor(t), t.TempDir()
	conn, err := Connect(t.Context(), dir)
	require.NoError(t, err)
	addSession(t, conn, "1")
	require.NoError(t, Release(dir))

	require.NoError(t, vault.Create(path, "1234"))
	conn, err = Connect(t.Context(), dir)
	require.NoError(t, err)
	requireSessions(t, conn, 1)
	requireOnDisk(t, dir, true)
	require.NoError(t, Release(dir))

	// Off and on again: a new key, and the old one still opens the chats.
	require.NoError(t, vault.TurnOff(path, "1234"))
	require.NoError(t, vault.Create(path, "5678"))
	conn, err = Connect(t.Context(), dir)
	require.NoError(t, err)
	requireSessions(t, conn, 1)
	require.NoError(t, Release(dir))
	key, err := currentKey(filepath.Join(dir, "iskro.db"))
	require.NoError(t, err)
	require.Equal(t, vault.DatabaseKeys()[0], key)
}

func TestWritersKeepGoingWhileEncrypting(t *testing.T) {
	path, dir := vaultFor(t), t.TempDir()
	conn, err := Connect(t.Context(), dir)
	require.NoError(t, err)
	_, err = conn.ExecContext(t.Context(), "CREATE TABLE beat (n INTEGER)")
	require.NoError(t, err)

	ctx, stop := context.WithCancel(t.Context())
	var wg sync.WaitGroup
	wrote := make([]int, 4)
	for w := range wrote {
		wg.Go(func() {
			for ctx.Err() == nil {
				tx, err := conn.BeginTx(context.Background(), nil)
				if !assert.NoError(t, err) {
					return
				}
				_, err = tx.Exec("INSERT INTO beat VALUES (1)")
				if !assert.NoError(t, err) || !assert.NoError(t, tx.Commit()) {
					return
				}
				wrote[w]++
			}
		})
	}
	time.Sleep(50 * time.Millisecond)
	require.NoError(t, vault.Create(path, "1234"))
	require.NoError(t, ApplyVault(t.Context(), dir))
	time.Sleep(50 * time.Millisecond)
	require.NoError(t, vault.TurnOff(path, "1234"))
	require.NoError(t, ApplyVault(t.Context(), dir))
	time.Sleep(50 * time.Millisecond)
	stop()
	wg.Wait()

	total := 0
	for _, n := range wrote {
		require.Positive(t, n)
		total += n
	}
	var got int
	require.NoError(t, conn.QueryRowContext(t.Context(), "SELECT count(*) FROM beat").Scan(&got))
	require.Equal(t, total, got)
}

// Another Iskro that has the database open keeps it from being replaced, and
// nobody loses anything.
// holdDatabaseEnv makes TestHoldDatabase the other Iskro that has the
// database it names open.
const holdDatabaseEnv = "ISKRO_TEST_HOLD_DATABASE"

// TestHoldDatabase is not a test of its own, see [holdDatabase]. It prints the
// number of sessions once at first, then for every line it is sent.
func TestHoldDatabase(t *testing.T) {
	path := os.Getenv(holdDatabaseEnv)
	if path == "" {
		t.Skip("runs in a process of its own")
	}
	c, err := plainConnector(path, false)
	require.NoError(t, err)
	conn := sql.OpenDB(c)
	defer conn.Close()
	conn.SetMaxOpenConns(1)
	for in := bufio.NewScanner(os.Stdin); ; {
		var n int
		require.NoError(t, conn.QueryRowContext(t.Context(), "SELECT count(*) FROM sessions").Scan(&n))
		fmt.Printf("sessions: %d\n", n)
		if !in.Scan() {
			return
		}
	}
}

// holdDatabase opens the database at path in another process, as another
// Iskro would. On Unix the locks of one process do not keep it out itself, so
// a second connection in this one would prove nothing.
func holdDatabase(t *testing.T, path string) (sessions func() string, letGo func()) {
	t.Helper()
	cmd := exec.CommandContext(t.Context(), os.Args[0], "-test.run=^TestHoldDatabase$")
	cmd.Env = append(os.Environ(), holdDatabaseEnv+"="+path)
	in, err := cmd.StdinPipe()
	require.NoError(t, err)
	out, err := cmd.StdoutPipe()
	require.NoError(t, err)
	require.NoError(t, cmd.Start())
	lines := bufio.NewScanner(out)
	read := func() string {
		t.Helper()
		require.True(t, lines.Scan(), "the other process ended")
		return lines.Text()
	}
	require.Equal(t, "sessions: 1", read())
	return func() string {
			t.Helper()
			_, err := in.Write([]byte("\n"))
			require.NoError(t, err)
			return read()
		}, func() {
			t.Helper()
			require.NoError(t, in.Close())
			for lines.Scan() {
			}
			require.NoError(t, cmd.Wait())
		}
}

func TestDatabaseInUseIsLeftAlone(t *testing.T) {
	path, dir := vaultFor(t), t.TempDir()
	conn, err := Connect(t.Context(), dir)
	require.NoError(t, err)
	addSession(t, conn, "1")
	sessions, letGo := holdDatabase(t, filepath.Join(dir, "iskro.db"))

	require.NoError(t, vault.Create(path, "1234"))
	require.ErrorIs(t, ApplyVault(t.Context(), dir), ErrInUse)
	addSession(t, conn, "2")
	require.Equal(t, "sessions: 2", sessions())
	require.NoError(t, Release(dir))

	conn, err = Connect(t.Context(), dir)
	require.NoError(t, err, "opens as it is")
	requireSessions(t, conn, 2)
	require.Equal(t, "sessions: 2", sessions())

	letGo()
	require.NoError(t, ApplyVault(t.Context(), dir))
	requireSessions(t, conn, 2)
	requireOnDisk(t, dir, true)
}

func TestInterruptedConversionRecovers(t *testing.T) {
	path, dir := vaultFor(t), t.TempDir()
	conn, err := Connect(t.Context(), dir)
	require.NoError(t, err)
	addSession(t, conn, "1")
	require.NoError(t, Release(dir))
	dbPath := filepath.Join(dir, "iskro.db")

	// Killed between the two renames.
	require.NoError(t, os.Rename(dbPath, dbPath+replacedSuffix))
	require.NoError(t, os.WriteFile(dbPath+convertingSuffix, []byte("half"), 0o600))
	require.NoError(t, vault.Create(path, "1234"))
	conn, err = Connect(t.Context(), dir)
	require.NoError(t, err)
	requireSessions(t, conn, 1)
	requireOnDisk(t, dir, true)
}
