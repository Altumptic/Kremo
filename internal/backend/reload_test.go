package backend

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Altumptic/Kremo/internal/config"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// TestReloadConfig_ReloadsEachWorkspace covers a server sent SIGHUP: every
// hosted workspace re-reads its config, and one that fails to load keeps
// its old config without holding back the rest.
func TestReloadConfig_ReloadsEachWorkspace(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".config"))
	t.Setenv("XDG_DATA_HOME", filepath.Join(home, ".local", "share"))
	t.Setenv("KREMO_GLOBAL_CONFIG", filepath.Join(home, ".config", "kremo"))
	t.Setenv("KREMO_GLOBAL_DATA", filepath.Join(home, ".local", "share", "kremo"))

	b, _ := newTestBackend(t)
	good := insertReloadWorkspace(t, b)
	bad := insertReloadWorkspace(t, b)

	writeKremorc(t, good, "option notifications osc\n")
	writeKremorc(t, bad, "exit 1\n")

	err := b.ReloadConfig(t.Context())
	require.ErrorContains(t, err, bad.ID)
	require.NotContains(t, err.Error(), good.ID)
	require.Equal(t, "osc", good.Cfg.Config().Options.Notifications)
	require.Equal(t, "bell", bad.Cfg.Config().Options.Notifications)
}

func insertReloadWorkspace(t *testing.T, b *Backend) *Workspace {
	t.Helper()
	wd := t.TempDir()
	ws := &Workspace{ID: uuid.New().String(), Path: wd}
	writeKremorc(t, ws, "option notifications bell\n")
	cfg, err := config.Init(t.Context(), wd, "", false)
	require.NoError(t, err)
	ws.Cfg = cfg
	InsertWorkspaceForTest(b, ws)
	return ws
}

func writeKremorc(t *testing.T, ws *Workspace, body string) {
	t.Helper()
	require.NoError(t, os.WriteFile(filepath.Join(ws.Path, "kremorc"), []byte(body), 0o644))
}
