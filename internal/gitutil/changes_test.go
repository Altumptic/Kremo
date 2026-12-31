package gitutil

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestChanges(t *testing.T) {
	t.Parallel()
	if !gitAvailable() {
		t.Skip("git is not available")
	}
	dir := t.TempDir()
	write := func(name, content string) {
		path := filepath.Join(dir, filepath.FromSlash(name))
		require.NoError(t, os.MkdirAll(filepath.Dir(path), 0o755))
		require.NoError(t, os.WriteFile(path, []byte(content), 0o644))
	}
	_, err := Changes(t.Context(), dir)
	require.ErrorIs(t, err, ErrNoRepository)

	runGit(t, dir, "init")
	runGit(t, dir, "config", "user.email", "test@example.com")
	runGit(t, dir, "config", "user.name", "Test")
	runGit(t, dir, "config", "core.autocrlf", "false")

	// Without a first commit everything is new.
	write("проєкт/файл один.txt", "a\nb\nc\nd\ne\nf\ng\nh\n")
	write("gone.txt", "x\n")
	write("edit.txt", "1\n2\n3\n")
	changes, err := Changes(t.Context(), dir)
	require.NoError(t, err)
	require.Len(t, changes, 3)
	require.Equal(t, Change{Path: "проєкт/файл один.txt", Status: "added", Added: 8}, changes[2])
	runGit(t, dir, "add", ".")
	changes, err = Changes(t.Context(), dir)
	require.NoError(t, err)
	require.Len(t, changes, 3)

	runGit(t, dir, "commit", "-m", "first")
	changes, err = Changes(t.Context(), dir)
	require.NoError(t, err)
	require.Empty(t, changes)

	runGit(t, dir, "mv", "проєкт/файл один.txt", "проєкт/moved.txt")
	require.NoError(t, os.Remove(filepath.Join(dir, "gone.txt")))
	write("edit.txt", "1\ntwo\n3\n4\n")
	write("new [1].txt", "hello")
	write("bin.dat", "a\x00b")
	changes, err = Changes(t.Context(), dir)
	require.NoError(t, err)
	require.Equal(t, []Change{
		{Path: "bin.dat", Status: "added", Binary: true},
		{Path: "edit.txt", Status: "modified", Added: 2, Removed: 1},
		{Path: "gone.txt", Status: "deleted", Removed: 1},
		{Path: "new [1].txt", Status: "added", Added: 1},
		{Path: "проєкт/moved.txt", Old: "проєкт/файл один.txt", Status: "renamed"},
	}, changes)

	want := []string{"Binary files", "+two", "-x", "+hello", "rename to проєкт/moved.txt"}
	for i, c := range changes {
		diff, truncated, err := Diff(t.Context(), dir, c)
		require.NoError(t, err)
		require.False(t, truncated)
		require.Contains(t, diff, want[i])
	}

	// A folder inside the repository sees only its own files.
	changes, err = Changes(t.Context(), filepath.Join(dir, "проєкт"))
	require.NoError(t, err)
	require.Len(t, changes, 1)
	require.Equal(t, "moved.txt", changes[0].Path)

	write("big.txt", strings.Repeat("line\n", maxDiff/4))
	diff, truncated, err := Diff(t.Context(), dir, Change{Path: "big.txt", Status: "added"})
	require.NoError(t, err)
	require.True(t, truncated)
	require.True(t, strings.HasSuffix(diff, "\n"))
}
