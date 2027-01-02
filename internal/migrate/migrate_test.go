package migrate

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Altumptic/Iskro/internal/lock"
	"github.com/stretchr/testify/require"
)

// write makes files that hold their own names.
func write(t *testing.T, dir string, names ...string) {
	t.Helper()
	for _, name := range names {
		path := filepath.Join(dir, name)
		require.NoError(t, os.MkdirAll(filepath.Dir(path), 0o755))
		require.NoError(t, os.WriteFile(path, []byte(name), 0o600))
	}
}

func holds(t *testing.T, path, content string) {
	t.Helper()
	data, err := os.ReadFile(path)
	require.NoError(t, err)
	require.Equal(t, content, string(data))
}

func TestFormerNameMoves(t *testing.T) {
	t.Parallel()

	root := t.TempDir()
	from := filepath.Join(root, ".kremo")
	write(t, from, "kremo.db", "kremo.db-wal", "kremo.db-shm", "kremo.json", "kremorc", "kremo.lock", "memory.md",
		filepath.Join("logs", "kremo.log"), filepath.Join("agents", "kremo.md"))

	require.NoError(t, Project(root))
	to := filepath.Join(root, ".iskro")
	require.NoDirExists(t, from)
	for now, before := range map[string]string{
		"iskro.db": "kremo.db", "iskro.db-wal": "kremo.db-wal", "iskro.db-shm": "kremo.db-shm",
		"iskro.json": "kremo.json", "iskrorc": "kremorc", "memory.md": "memory.md",
		filepath.Join("logs", "iskro.log"):  filepath.Join("logs", "kremo.log"),
		filepath.Join("agents", "kremo.md"): filepath.Join("agents", "kremo.md"),
	} {
		holds(t, filepath.Join(to, now), before)
	}
	require.NoError(t, Project(root), "a second start finds nothing to do")
}

func TestInterruptedMoveIsFinished(t *testing.T) {
	t.Parallel()

	root := t.TempDir()
	write(t, filepath.Join(root, ".kremo"), "iskro.db-wal", "kremo.db")
	require.NoError(t, Project(root))
	holds(t, filepath.Join(root, ".iskro", "iskro.db"), "kremo.db")
	holds(t, filepath.Join(root, ".iskro", "iskro.db-wal"), "iskro.db-wal")
}

func TestDataInUseStays(t *testing.T) {
	t.Parallel()

	root := t.TempDir()
	dir := filepath.Join(root, ".kremo")
	write(t, dir, "kremo.db", "kremo.lock")
	write(t, filepath.Join(root, ".crush"), "crush.db")
	release, err := lock.TryFile(filepath.Join(dir, "kremo.lock"))
	require.NoError(t, err)

	require.ErrorIs(t, Project(root), ErrInUse)
	require.FileExists(t, filepath.Join(dir, "kremo.db"))
	require.NoDirExists(t, filepath.Join(root, ".iskro"), "older data must not take the place")
	require.Equal(t, dir, DataDir(dir))

	release()
	require.Equal(t, filepath.Join(root, ".iskro"), DataDir(dir))
	require.FileExists(t, filepath.Join(root, ".iskro", "iskro.db"))
}

func TestForkedNameIsCopied(t *testing.T) {
	t.Parallel()

	root := t.TempDir()
	from := filepath.Join(root, ".crush")
	write(t, from, "crush.db", "crush.json", "crushrc", "data-dir.lock", filepath.Join("logs", "crush.log"))

	require.NoError(t, Project(root))
	to := filepath.Join(root, ".iskro")
	for _, name := range []string{"iskro.db", "iskro.json", "iskrorc", filepath.Join("logs", "iskro.log")} {
		require.FileExists(t, filepath.Join(to, name))
	}
	require.NoFileExists(t, filepath.Join(to, "data-dir.lock"))
	require.FileExists(t, filepath.Join(from, "crush.db"), "the source is kept")
}

func TestNothingIsOverwritten(t *testing.T) {
	t.Parallel()

	root := t.TempDir()
	write(t, filepath.Join(root, ".kremo"), "kremo.json")
	write(t, filepath.Join(root, ".iskro"), "iskro.json")
	require.NoError(t, Project(root))
	holds(t, filepath.Join(root, ".iskro", "iskro.json"), "iskro.json")
	require.FileExists(t, filepath.Join(root, ".kremo", "kremo.json"))

	require.NoError(t, Project(t.TempDir()), "a project without older data")
}

func TestGlobalAndEnv(t *testing.T) {
	root := t.TempDir()
	kept := filepath.Join(root, "kept")
	write(t, filepath.Join(root, "config", "kremo"), "kremorc", filepath.Join("skills", "a", "SKILL.md"))
	write(t, kept, "kremo.json", "vault.json")
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(root, "config"))
	t.Setenv("KREMO_GLOBAL_DATA", kept)
	t.Setenv("KREMO_DATA_DIR", "old")
	t.Setenv("ISKRO_DATA_DIR", "new")
	// Setenv restores the variable that Env sets.
	t.Setenv("ISKRO_GLOBAL_DATA", "")
	require.NoError(t, os.Unsetenv("ISKRO_GLOBAL_DATA"))

	Env()
	require.Equal(t, kept, os.Getenv("ISKRO_GLOBAL_DATA"))
	require.Equal(t, "new", os.Getenv("ISKRO_DATA_DIR"))

	done, err := Global()
	require.NoError(t, err)
	require.Len(t, done, 1)
	require.FileExists(t, filepath.Join(root, "config", "iskro", "iskrorc"))
	require.FileExists(t, filepath.Join(root, "config", "iskro", "skills", "a", "SKILL.md"))
	holds(t, filepath.Join(kept, "iskro.json"), "kremo.json")
}
