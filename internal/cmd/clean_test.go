package cmd

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/stretchr/testify/require"
)

func TestStartClean(t *testing.T) {
	// Register every key so the test restores the environment.
	for _, key := range []string{
		"ISKRO_CLEAN", "ISKRO_GLOBAL_CONFIG", "ISKRO_GLOBAL_DATA", "ISKRO_CACHE_DIR",
		"ISKRO_SKILLS_DIR", "ISKRO_DATA_DIR", "ISKRO_CLIENT_SERVER", "ISKRO_CLEAN_LOGINS",
	} {
		t.Setenv(key, "/real/user/dir")
	}
	t.Cleanup(func() {
		removeCleanDir()
		cleanDir, removeCleanDir = "", func() {}
	})

	require.NoError(t, startClean())
	require.DirExists(t, cleanDir)
	require.True(t, config.IsClean())
	require.False(t, clientServerEnabled(nil), "a clean start never shares a server")
	for _, path := range []string{
		config.GlobalConfig(), config.GlobalConfigData(), config.GlobalCacheDir(),
		os.Getenv("ISKRO_DATA_DIR"),
	} {
		rel, err := filepath.Rel(cleanDir, path)
		require.NoError(t, err)
		require.True(t, filepath.IsLocal(rel), "%s is in the scratch directory", path)
	}
	require.Equal(t, []string{filepath.Join(cleanDir, "skills")}, config.GlobalSkillsDirs(nil))
}

func TestCleanConflicts(t *testing.T) {
	for _, flag := range []string{"data-dir", "host", "session", "continue"} {
		annotations := rootCmd.Flags().Lookup(flag).Annotations
		if annotations == nil {
			annotations = rootCmd.PersistentFlags().Lookup(flag).Annotations
		}
		require.Contains(t, annotations["cobra_annotation_mutually_exclusive"], "clean "+flag, flag)
	}
}
