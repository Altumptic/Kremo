package db

import (
	"context"
	"database/sql"
	sqldriver "database/sql/driver"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/Altumptic/Kremo/internal/fsext"
	"github.com/Altumptic/Kremo/internal/vault"
	"github.com/ncruces/go-sqlite3"
	"github.com/ncruces/go-sqlite3/driver"
	_ "github.com/ncruces/go-sqlite3/vfs/adiantum" // Encrypts the pages of a database.
)

// ErrInUse is returned when a database cannot be encrypted or decrypted
// because another Kremo has it open.
var ErrInUse = errors.New("another Kremo has this project open: close it to finish turning the passcode on or off")

// ErrUnknownKey is returned for a database that none of the known keys open.
var ErrUnknownKey = errors.New("the chats of this project are encrypted with a passcode this Kremo does not know, or damaged")

const (
	// convertingSuffix names the copy while it is written, and plainSuffix
	// the database it replaces until that is gone.
	convertingSuffix = ".converting"
	replacedSuffix   = ".replaced"
)

var sqliteHeader = []byte("SQLite format 3\x00")

type fileKind int

const (
	noFile fileKind = iota
	plainFile
	encryptedFile
)

func kindOf(path string) (fileKind, error) {
	f, err := os.Open(path)
	if errors.Is(err, os.ErrNotExist) {
		return noFile, nil
	}
	if err != nil {
		return noFile, err
	}
	defer f.Close()
	head := make([]byte, len(sqliteHeader))
	n, err := io.ReadFull(f, head)
	switch {
	case n == 0:
		return noFile, nil
	case err != nil && !errors.Is(err, io.ErrUnexpectedEOF):
		return noFile, err
	case string(head[:n]) == string(sqliteHeader):
		return plainFile, nil
	}
	return encryptedFile, nil
}

// prepareCrypt brings the database at path to the state the passcode asks
// for, and returns the key to open it with, empty for a plain one. The
// caller holds the migration lock of its directory.
func prepareCrypt(ctx context.Context, path string) (string, error) {
	keys, on := vault.DatabaseKeys(), vault.On()
	if err := recoverConversion(path); err != nil {
		return "", err
	}
	want := ""
	if on {
		want = keys[0]
	}
	kind, err := kindOf(path)
	if err != nil {
		return "", fmt.Errorf("read the database: %w", err)
	}
	if kind == noFile {
		return want, nil
	}
	have, err := currentKey(path)
	if err != nil {
		return "", err
	}
	if have == want {
		return want, nil
	}
	return want, convert(ctx, path, have, want)
}

// openKey is prepareCrypt for opening the database: while another Kremo has
// it open it cannot be converted, so it is opened as it is, this once.
func openKey(ctx context.Context, path string) (string, error) {
	key, err := prepareCrypt(ctx, path)
	if !errors.Is(err, ErrInUse) {
		return key, err
	}
	slog.Warn("Left the database as it is", "encrypt", vault.On(), "error", err)
	return currentKey(path)
}

// currentKey returns the key the database at path is encrypted with now,
// empty for a plain one.
func currentKey(path string) (string, error) {
	kind, err := kindOf(path)
	if err != nil || kind != encryptedFile {
		return "", err
	}
	return keyOf(path, vault.DatabaseKeys())
}

// ApplyVault encrypts or decrypts the database in dataDir as the passcode
// asks for. One this process has open is converted in place: whatever uses it
// waits for a moment and carries on.
func ApplyVault(ctx context.Context, dataDir string) error {
	path := filepath.Join(dataDir, "kremo.db")
	// Only look, and do not open the file: on Unix, closing it would drop the
	// locks that this process holds on a database it has open.
	if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	absPath, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	poolMu.Lock()
	_, entry, open := lookupLocked(absPath)
	if open {
		entry.refCount++
	}
	poolMu.Unlock()

	convertNow := func() (string, error) {
		unlock, err := lockMigrations(ctx, dataDir)
		if err != nil {
			return "", err
		}
		defer unlock()
		return prepareCrypt(ctx, path)
	}
	if !open {
		_, err := convertNow()
		return err
	}
	defer func() { _ = Release(dataDir) }()
	return entry.connector.convert(ctx, entry.db, convertNow)
}

// OpenDirs returns the data directories this process has open.
func OpenDirs() []string {
	poolMu.Lock()
	defer poolMu.Unlock()
	var dirs []string
	for path := range pool {
		dirs = append(dirs, filepath.Dir(path))
	}
	return dirs
}

// switchConnector opens the database with the key it has now, and lets that
// key change under a pool that stays open.
type switchConnector struct {
	path string

	mu  sync.RWMutex
	key string
}

func (c *switchConnector) Driver() sqldriver.Driver { return &driver.SQLite{} }

func (c *switchConnector) Connect(ctx context.Context) (sqldriver.Conn, error) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	inner, err := connectorFor(c.path, c.key, false)
	if err != nil {
		return nil, fmt.Errorf("failed to open database: %w", err)
	}
	return spaceGuardConnector{Connector: inner, dir: filepath.Dir(c.path)}.Connect(ctx)
}

// convert closes the only connection of pool, runs fn, and lets the pool open
// the database again with the key fn returns. Waiting for that connection
// means waiting for the transaction that uses it.
func (c *switchConnector) convert(ctx context.Context, pool *sql.DB, fn func() (string, error)) error {
	conn, err := pool.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	// Whoever comes next opens a new connection, and waits here for the key.
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := conn.Raw(func(any) error { return sqldriver.ErrBadConn }); !errors.Is(err, sqldriver.ErrBadConn) {
		return fmt.Errorf("close the database: %w", err)
	}
	key, err := fn()
	if err == nil {
		c.key = key
	}
	return err
}

// connectorFor picks the driver: the usual one for a plain database.
func connectorFor(path, key string, readOnly bool) (sqldriver.Connector, error) {
	if key == "" {
		return plainConnector(path, readOnly)
	}
	return newNcrucesConnector(path, key, readOnly)
}

// ncrucesConnector opens a database, encrypted if it has a key.
type ncrucesConnector struct {
	sqldriver.Connector
	readOnly bool
}

func newNcrucesConnector(path, key string, readOnly bool) (sqldriver.Connector, error) {
	// Use BEGIN IMMEDIATE so writers acquire the reserved lock up front,
	// preventing deferred-to-writer upgrade deadlocks. The "file:" prefix
	// is required for the driver to parse query parameters.
	params := "_txlock=immediate"
	if readOnly {
		params += "&mode=ro"
	}
	c, err := (&driver.SQLite{}).OpenConnector(cryptDSN(path, key, params))
	if err != nil {
		return nil, err
	}
	return ncrucesConnector{Connector: c, readOnly: readOnly}, nil
}

func (c ncrucesConnector) Connect(ctx context.Context) (sqldriver.Conn, error) {
	conn, err := c.Connector.Connect(ctx)
	if err != nil {
		return nil, err
	}
	raw := conn.(driver.Conn).Raw()
	for _, p := range pragmas {
		// The others need write access.
		if c.readOnly && p.name != "busy_timeout" {
			continue
		}
		if err := raw.Exec(fmt.Sprintf("PRAGMA %s = %s;", p.name, p.value)); err != nil {
			conn.Close()
			return nil, fmt.Errorf("failed to set pragma %q: %w", p.name, err)
		}
	}
	return conn, nil
}

// cryptDSN names the database at path for the ncruces driver.
func cryptDSN(path, key, params string) string {
	dsn := "file:" + dsnPathReplacer.Replace(filepath.ToSlash(path)) + "?" + params
	if key != "" {
		dsn += "&vfs=adiantum&hexkey=" + key
	}
	return dsn
}

// openRaw opens one connection that sets nothing up.
func openRaw(path, key, params string) (*sqlite3.Conn, error) {
	return sqlite3.OpenFlags(cryptDSN(path, key, params), sqlite3.OPEN_READWRITE|sqlite3.OPEN_URI)
}

// text returns the first column of the first row of a query.
func text(c *sqlite3.Conn, query string) (string, error) {
	s, _, err := c.Prepare(query)
	if err != nil {
		return "", err
	}
	defer s.Close()
	if !s.Step() {
		return "", s.Err()
	}
	out := s.ColumnText(0)
	return out, s.Err()
}

func keyOf(path string, keys []string) (string, error) {
	for _, key := range keys {
		c, err := openRaw(path, key, "mode=rw")
		if err != nil {
			return "", err
		}
		_ = c.Exec("PRAGMA busy_timeout=" + busyTimeout)
		_, err = text(c, "SELECT count(*) FROM sqlite_schema")
		c.Close()
		if err == nil {
			return key, nil
		}
		if !errors.Is(err, sqlite3.NOTADB) {
			return "", fmt.Errorf("open the encrypted database: %w", err)
		}
	}
	return "", ErrUnknownKey
}

// convert replaces the database at path with a copy under another key. The
// original stays in place until the copy is complete, checked and on disk.
func convert(ctx context.Context, path, have, want string) error {
	started := time.Now()
	src, err := openRaw(path, have, "mode=rw")
	if err != nil {
		return err
	}
	defer func() {
		if src != nil {
			src.Close()
		}
	}()
	src.SetInterrupt(ctx)

	// Leaving WAL mode takes the database away from everyone else, and fails
	// while another process has it open. It also empties the WAL file.
	for _, q := range []string{"PRAGMA busy_timeout=1000", "PRAGMA temp_store=MEMORY", "PRAGMA locking_mode=EXCLUSIVE"} {
		if err := src.Exec(q); err != nil {
			return err
		}
	}
	mode, err := text(src, "PRAGMA journal_mode=DELETE")
	if errors.Is(err, sqlite3.BUSY) || err == nil && mode != "delete" {
		return ErrInUse
	}
	if err != nil {
		return err
	}
	if err := src.Exec("BEGIN EXCLUSIVE; COMMIT"); err != nil {
		if errors.Is(err, sqlite3.BUSY) {
			return ErrInUse
		}
		return err
	}

	tmp := path + convertingSuffix
	if err := removeDB(tmp); err != nil {
		return err
	}
	done := false
	defer func() {
		if !done {
			_ = removeDB(tmp)
		}
	}()
	target := cryptDSN(tmp, want, "mode=rwc")
	if want == "" {
		target += "&vfs=os" // Otherwise the copy inherits the encryption.
	}
	if err := src.Exec("VACUUM INTO " + sqlite3.Quote(target)); err != nil {
		return fmt.Errorf("copy the database: %w", err)
	}
	if err := sameContent(src, tmp, want); err != nil {
		return err
	}
	if err := syncFile(tmp); err != nil {
		return err
	}
	err = src.Close()
	src = nil
	if err != nil {
		return err
	}

	old := path + replacedSuffix
	if err := fsext.Rename(path, old); err != nil {
		return fmt.Errorf("%w (%w)", ErrInUse, err)
	}
	if err := fsext.Rename(tmp, path); err != nil {
		return errors.Join(err, fsext.Rename(old, path))
	}
	done = true
	if err := wipe(old); err != nil {
		slog.Warn("Failed to remove the old copy of the database", "path", old, "error", err)
	}
	slog.Info("Converted the database", "encrypted", want != "", "took", time.Since(started).Round(time.Millisecond))
	return nil
}

// sameContent checks the copy at path against its source.
func sameContent(src *sqlite3.Conn, path, key string) error {
	dst, err := openRaw(path, key, "mode=rw")
	if err != nil {
		return err
	}
	defer dst.Close()
	if got, err := text(dst, "PRAGMA integrity_check"); err != nil || got != "ok" {
		return fmt.Errorf("the copy of the database is damaged: %s %w", got, err)
	}
	tables, _, err := src.Prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name")
	if err != nil {
		return err
	}
	defer tables.Close()
	for tables.Step() {
		name := tables.ColumnText(0)
		q := "SELECT count(*) FROM " + sqlite3.QuoteIdentifier(name)
		a, err := text(src, q)
		if err != nil {
			return err
		}
		if b, err := text(dst, q); err != nil || a != b {
			return fmt.Errorf("the copy of the database misses rows of %s: %w", name, err)
		}
	}
	return tables.Err()
}

// recoverConversion cleans up after a conversion that was cut short.
func recoverConversion(path string) error {
	old := path + replacedSuffix
	if _, err := os.Stat(old); err == nil {
		if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
			if err := fsext.Rename(old, path); err != nil {
				return fmt.Errorf("restore the database: %w", err)
			}
		} else if err := wipe(old); err != nil {
			slog.Warn("Failed to remove the old copy of the database", "path", old, "error", err)
		}
	}
	if _, err := os.Stat(path + convertingSuffix); err == nil {
		return removeDB(path + convertingSuffix)
	}
	return nil
}

func removeDB(path string) error {
	for _, suffix := range []string{"", "-journal", "-wal", "-shm"} {
		if err := os.Remove(path + suffix); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
}

func syncFile(path string) error {
	f, err := os.OpenFile(path, os.O_RDWR, 0)
	if err != nil {
		return err
	}
	return errors.Join(f.Sync(), f.Close())
}

// wipe overwrites a file before removing it. An SSD may still keep old
// blocks for a while; nothing here can help that.
func wipe(path string) error {
	if f, err := os.OpenFile(path, os.O_WRONLY, 0); err == nil {
		if info, err := f.Stat(); err == nil {
			_, _ = io.CopyN(f, zeros{}, info.Size())
			_ = f.Sync()
		}
		f.Close()
	}
	return removeDB(path)
}

type zeros struct{}

func (zeros) Read(p []byte) (int, error) {
	clear(p)
	return len(p), nil
}
