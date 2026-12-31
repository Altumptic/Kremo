package lsp

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestPathIndex(t *testing.T) {
	// Not parallel: it sets env vars.
	dir := t.TempDir()
	for _, name := range []string{"Server.CMD", "exact.exe", "readme.txt"} {
		require.NoError(t, os.WriteFile(filepath.Join(dir, name), nil, 0o755))
	}
	path := dir + string(os.PathListSeparator) + filepath.Join(dir, "gone") +
		string(os.PathListSeparator) + filepath.Join(dir, "readme.txt")
	t.Setenv("PATH", path)
	t.Setenv("PATHEXT", ".EXE;CMD")

	index := new(pathIndex)
	require.False(t, index.missing("server"))
	require.False(t, index.missing("exact"))
	require.False(t, index.missing("exact.exe"))
	require.True(t, index.missing("readme"))
	require.True(t, index.missing("other"))
	require.False(t, index.missing(`C:\tools\other`), "a path is not looked up in PATH")

	// A server installed later is found once servers are looked for again.
	require.NoError(t, os.WriteFile(filepath.Join(dir, "other.exe"), nil, 0o755))
	index.built = index.built.Add(-unavailableRetryDelay)
	require.False(t, index.missing("other"))
}

func TestNewLookPath(t *testing.T) {
	t.Parallel()
	_, err := newLookPath()("kremo-no-such-server")
	require.ErrorIs(t, err, exec.ErrNotFound)
}

func BenchmarkLookPathMissing(b *testing.B) {
	for name, look := range map[string]func(string) (string, error){"exec": exec.LookPath, "index": newLookPath()} {
		b.Run(name, func(b *testing.B) {
			for b.Loop() {
				_, _ = look("kremo-no-such-server")
			}
		})
	}
}
