package migrate

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestRunCopiesAndRenames(t *testing.T) {
	t.Parallel()

	root := t.TempDir()
	from := filepath.Join(root, "."+legacyName)
	to := filepath.Join(root, "."+currentName)
	require.NoError(t, os.MkdirAll(filepath.Join(from, "logs"), 0o755))
	for _, name := range []string{legacyName + ".db", legacyName + ".json", legacyName + "rc", "data-dir.lock", filepath.Join("logs", legacyName+".log")} {
		require.NoError(t, os.WriteFile(filepath.Join(from, name), []byte(name), 0o600))
	}

	done, err := Run([]Pair{{From: from, To: to}})
	require.NoError(t, err)
	require.Len(t, done, 1)
	for _, name := range []string{"kremo.db", "kremo.json", "kremorc", filepath.Join("logs", "kremo.log")} {
		require.FileExists(t, filepath.Join(to, name))
	}
	require.NoFileExists(t, filepath.Join(to, "data-dir.lock"))
	require.FileExists(t, filepath.Join(from, legacyName+".db"), "the source is kept")
}

func TestRunNeverOverwrites(t *testing.T) {
	t.Parallel()

	root := t.TempDir()
	from := filepath.Join(root, legacyName)
	to := filepath.Join(root, currentName)
	require.NoError(t, os.MkdirAll(from, 0o755))
	require.NoError(t, os.MkdirAll(to, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(from, legacyName+".json"), []byte("old"), 0o600))

	done, err := Run([]Pair{{From: from, To: to}})
	require.NoError(t, err)
	require.Empty(t, done)
	require.NoFileExists(t, filepath.Join(to, "kremo.json"))
}

func TestRunWithoutLegacyData(t *testing.T) {
	t.Parallel()

	root := t.TempDir()
	done, err := Run([]Pair{{From: filepath.Join(root, "absent"), To: filepath.Join(root, currentName)}})
	require.NoError(t, err)
	require.Empty(t, done)
	require.NoDirExists(t, filepath.Join(root, currentName))
}
