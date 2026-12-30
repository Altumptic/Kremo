package config_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Altumptic/Kremo/internal/config"
	"github.com/stretchr/testify/require"
)

// isolateReloadEnv points HOME/XDG/KREMO_* at a throwaway directory so a
// reload only sees the config files the test writes. No t.Parallel(): these
// tests Setenv.
func isolateReloadEnv(t *testing.T) (workDir, dataDir string) {
	t.Helper()
	isolated := t.TempDir()
	t.Setenv("HOME", isolated)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(isolated, ".config"))
	t.Setenv("XDG_DATA_HOME", filepath.Join(isolated, ".local", "share"))
	t.Setenv("KREMO_GLOBAL_CONFIG", filepath.Join(isolated, ".config", "kremo"))
	t.Setenv("KREMO_GLOBAL_DATA", filepath.Join(isolated, ".local", "share", "kremo"))
	return t.TempDir(), t.TempDir()
}

// TestReloadFromDisk_PicksUpEditedKremorc verifies that a kremorc edit on
// disk is reflected in memory after a reload, matching how JSON config
// already behaves.
func TestReloadFromDisk_PicksUpEditedKremorc(t *testing.T) {
	workDir, dataDir := isolateReloadEnv(t)
	rcPath := filepath.Join(workDir, "kremorc")
	require.NoError(t, os.WriteFile(rcPath, []byte("option notifications bell\n"), 0o644))

	store, err := config.Load(t.Context(), workDir, dataDir, false)
	require.NoError(t, err)
	require.Equal(t, "bell", store.Config().Options.Notifications)

	require.NoError(t, os.WriteFile(rcPath, []byte("option notifications osc\n"), 0o644))
	require.NoError(t, store.ReloadFromDisk(context.Background()))
	require.Equal(t, "osc", store.Config().Options.Notifications,
		"reload must re-execute the kremorc and pick up the new value")
}

// TestReloadFromDisk_FailingKremorcKeepsOldConfig verifies that a kremorc
// which fails to load during a reload does not clobber the in-memory config.
// The reload must return an error and leave the previously-loaded config
// intact (the swap happens only after a successful parse).
func TestReloadFromDisk_FailingKremorcKeepsOldConfig(t *testing.T) {
	workDir, dataDir := isolateReloadEnv(t)
	rcPath := filepath.Join(workDir, "kremorc")
	require.NoError(t, os.WriteFile(rcPath, []byte("option notifications bell\n"), 0o644))

	store, err := config.Load(t.Context(), workDir, dataDir, false)
	require.NoError(t, err)
	require.Equal(t, "bell", store.Config().Options.Notifications)

	// Overwrite with a kremorc that errors at load time (unknown option key).
	require.NoError(t, os.WriteFile(rcPath, []byte("option totally-bogus-key value\n"), 0o644))

	err = store.ReloadFromDisk(context.Background())
	require.Error(t, err, "a failing kremorc must surface a reload error")
	require.Equal(t, "bell", store.Config().Options.Notifications,
		"in-memory config must be preserved when a reload fails")
}

// TestReloadFromDisk_HangingKremorcIsInterruptible is the core regression test
// for the reload-path blocker: config reloads run while holding the store's
// write lock, so a kremorc that blocks (busy loop, hung command substitution)
// must be interruptible via the reload context rather than wedging the store
// forever. A cancelled reload must return an error and leave the old config
// in place. The test bounds its own wait so a regression can't hang CI.
func TestReloadFromDisk_HangingKremorcIsInterruptible(t *testing.T) {
	workDir, dataDir := isolateReloadEnv(t)
	rcPath := filepath.Join(workDir, "kremorc")
	require.NoError(t, os.WriteFile(rcPath, []byte("option notifications bell\n"), 0o644))

	store, err := config.Load(t.Context(), workDir, dataDir, false)
	require.NoError(t, err)
	require.Equal(t, "bell", store.Config().Options.Notifications)

	// Overwrite with a kremorc that never terminates.
	require.NoError(t, os.WriteFile(rcPath, []byte("while true; do :; done\n"), 0o644))

	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	t.Cleanup(cancel)

	done := make(chan error, 1)
	go func() {
		done <- store.ReloadFromDisk(ctx)
	}()

	select {
	case err := <-done:
		require.Error(t, err, "a cancelled reload must fail, not succeed")
	case <-time.After(3 * time.Second):
		t.Fatal("ReloadFromDisk did not return after context cancellation; the store would be wedged")
	}

	require.Equal(t, "bell", store.Config().Options.Notifications,
		"in-memory config must be preserved when a reload is cancelled")
}

// TestLoad_TracksNotYetCreatedGlobalKremorc verifies that config.Load tracks
// the global kremorc path even when the file does not exist yet, so a kremorc
// created after startup is detected as a staleness change. Previously only
// successfully-loaded paths were tracked, so a mid-session global kremorc went
// unnoticed until something else triggered a reload.
//
// Project-level kremorc files are discovered by walking the tree for existing
// files, so a not-yet-created project kremorc is still only picked up on the
// next reload; the global path is the common case this covers.
func TestLoad_TracksNotYetCreatedGlobalKremorc(t *testing.T) {
	workDir, dataDir := isolateReloadEnv(t)
	globalRC := filepath.Join(t.TempDir(), "kremorc")
	t.Setenv("KREMO_GLOBAL_CONFIG", filepath.Dir(globalRC))

	// A provider must be configured so Load runs past its early
	// "not configured" return and reaches the staleness snapshot capture.
	require.NoError(t, os.WriteFile(
		filepath.Join(workDir, "kremorc"),
		[]byte("provider add openai --api-key k\n"), 0o644,
	))

	// Load with no global kremorc present.
	store, err := config.Load(t.Context(), workDir, dataDir, false)
	require.NoError(t, err)
	require.False(t, store.ConfigStaleness().Dirty, "fresh load should be clean")

	// Create the global kremorc after startup.
	require.NoError(t, os.WriteFile(globalRC, []byte("option debug true\n"), 0o644))

	staleness := store.ConfigStaleness()
	require.True(t, staleness.Dirty, "creating a global kremorc must be detected")
	require.Contains(t, staleness.Changed, globalRC)
}

func TestLoad_TracksKremorcWithOnlySignedOutProviders(t *testing.T) {
	workDir, dataDir := isolateReloadEnv(t)
	rcPath := filepath.Join(workDir, "kremorc")
	script := `option default-providers false
provider add signedout --type anthropic --base-url https://example.com --oauth-client-id public --oauth-token-url https://example.com/token --oauth-auth-url https://example.com/authorize
model add signedout/test --name Test
`
	require.NoError(t, os.WriteFile(rcPath, []byte(script), 0o644))

	store, err := config.Load(t.Context(), workDir, dataDir, false)
	require.NoError(t, err)
	require.True(t, store.Config().IsConfigured())
	require.False(t, store.Config().HasUsableSelection())
	require.False(t, store.ConfigStaleness().Dirty)

	require.NoError(t, os.WriteFile(rcPath, []byte(script+"option notifications bell\n"), 0o644))
	staleness := store.ConfigStaleness()
	require.True(t, staleness.Dirty)
	require.Contains(t, staleness.Changed, rcPath)
}

// A saved model on a provider that is signed out must survive startup rather
// than be overwritten by the empty fallback.
func TestLoad_KeepsSavedModelWhileSignedOut(t *testing.T) {
	workDir, dataDir := isolateReloadEnv(t)
	require.NoError(t, os.WriteFile(filepath.Join(workDir, "kremorc"), []byte(`option default-providers false
provider add signedout --type anthropic --base-url https://example.com --oauth-client-id public --oauth-token-url https://example.com/token --oauth-auth-url https://example.com/authorize
model add signedout/test --name Test
`), 0o644))
	globalData := config.GlobalConfigData()
	require.NoError(t, os.MkdirAll(filepath.Dir(globalData), 0o755))
	saved := `{"models":{"large":{"provider":"elsewhere","model":"gone"}}}`
	require.NoError(t, os.WriteFile(globalData, []byte(saved), 0o600))

	store, err := config.Load(t.Context(), workDir, dataDir, false)
	require.NoError(t, err)
	require.False(t, store.Config().HasUsableSelection())

	onDisk, err := os.ReadFile(globalData)
	require.NoError(t, err)
	require.JSONEq(t, saved, string(onDisk))
}
