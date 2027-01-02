package migrate

import (
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
	"golang.org/x/sys/windows"
)

// An open database has no lock file of its own, and Windows refuses to rename
// it.
func TestOpenDatabaseStays(t *testing.T) {
	t.Parallel()

	root := t.TempDir()
	dir := filepath.Join(root, ".kremo")
	write(t, dir, "kremo.db", "kremo.db-shm", "kremo.db-wal")
	path, err := windows.UTF16PtrFromString(filepath.Join(dir, "kremo.db-shm"))
	require.NoError(t, err)
	shared := uint32(windows.FILE_SHARE_READ | windows.FILE_SHARE_WRITE)
	file, err := windows.CreateFile(path, windows.GENERIC_READ, shared, nil, windows.OPEN_EXISTING, 0, 0)
	require.NoError(t, err)

	require.ErrorIs(t, Project(root), ErrInUse)
	holds(t, filepath.Join(dir, "kremo.db"), "kremo.db")
	holds(t, filepath.Join(dir, "kremo.db-wal"), "kremo.db-wal")

	require.NoError(t, windows.CloseHandle(file))
	require.NoError(t, Project(root))
	holds(t, filepath.Join(root, ".iskro", "iskro.db"), "kremo.db")
}
