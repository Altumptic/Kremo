package config_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/stretchr/testify/require"
)

// TestShellConfigDotIskrorcTakesPrecedence verifies that a project-local
// .iskrorc overrides iskrorc in the same directory on conflicting settings.
func TestShellConfigDotIskrorcTakesPrecedence(t *testing.T) {
	isolated := t.TempDir()
	t.Setenv("HOME", isolated)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(isolated, ".config"))
	t.Setenv("XDG_DATA_HOME", filepath.Join(isolated, ".local", "share"))

	workDir := t.TempDir()
	dataDir := t.TempDir()
	require.NoError(t, os.WriteFile(
		filepath.Join(workDir, "iskrorc"),
		[]byte("option notifications bell\n"), 0o644,
	))
	require.NoError(t, os.WriteFile(
		filepath.Join(workDir, ".iskrorc"),
		[]byte("option notifications osc\n"), 0o644,
	))

	store, err := config.Load(t.Context(), workDir, dataDir, false)
	require.NoError(t, err)
	require.Equal(t, "osc", store.Config().Options.Notifications,
		".iskrorc should win over iskrorc")
}
