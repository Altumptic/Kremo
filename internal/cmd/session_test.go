package cmd

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/Altumptic/Iskro/internal/client/clienttest"
	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/db"
	"github.com/Altumptic/Iskro/internal/lock"
	"github.com/Altumptic/Iskro/internal/proto"
	"github.com/spf13/cobra"
	"github.com/stretchr/testify/require"
)

func TestSessionSetupFromSubdirectoryUsesProjectDataDir(t *testing.T) {
	t.Setenv("ISKRO_GLOBAL_CONFIG", t.TempDir())
	t.Setenv("ISKRO_GLOBAL_DATA", t.TempDir())
	t.Setenv("ISKRO_DISABLE_PROVIDER_AUTO_UPDATE", "1")

	root, err := filepath.EvalSymlinks(t.TempDir())
	require.NoError(t, err)
	gitInit := exec.CommandContext(t.Context(), "git", "init", "-q")
	gitInit.Dir = root
	require.NoError(t, gitInit.Run())
	require.NoError(t, os.Mkdir(filepath.Join(root, ".iskro"), 0o700))
	sub := filepath.Join(root, "sub")
	require.NoError(t, os.Mkdir(sub, 0o755))
	t.Chdir(sub)

	sessionListCmd.SetContext(t.Context())
	_, svc, cleanup, err := sessionSetup(sessionListCmd)
	require.NoError(t, err)
	defer cleanup()

	require.Equal(t, filepath.Join(root, ".iskro"), svc.Config().Options.DataDirectory)
	require.NoDirExists(t, filepath.Join(sub, ".iskro"))
}

// vacuumProject sets up a project for session vacuum and returns its root.
func vacuumProject(t *testing.T) string {
	t.Helper()
	t.Setenv("ISKRO_GLOBAL_CONFIG", t.TempDir())
	t.Setenv("ISKRO_GLOBAL_DATA", t.TempDir())
	t.Setenv("ISKRO_DISABLE_PROVIDER_AUTO_UPDATE", "1")
	t.Setenv("ISKRO_DISABLE_METRICS", "1")
	t.Setenv("ISKRO_CLIENT_SERVER", "")

	root, err := filepath.EvalSymlinks(t.TempDir())
	require.NoError(t, err)
	gitInit := exec.CommandContext(t.Context(), "git", "init", "-q")
	gitInit.Dir = root
	require.NoError(t, gitInit.Run())
	require.NoError(t, os.Mkdir(filepath.Join(root, ".iskro"), 0o700))
	t.Chdir(root)

	sessionVacuumCmd.SetContext(t.Context())
	return root
}

func TestSessionVacuumReportsSizes(t *testing.T) {
	root := vacuumProject(t)

	var stderr bytes.Buffer
	sessionVacuumCmd.SetErr(&stderr)
	t.Cleanup(func() { sessionVacuumCmd.SetErr(nil) })
	require.NoError(t, runSessionVacuum(sessionVacuumCmd, nil))

	require.Regexp(t, `^Compacting database \(.+\)\.\.\.\nCompacted database: .+ -> .+\n$`, stderr.String())
	require.FileExists(t, filepath.Join(root, ".iskro", "iskro.db"))
}

// TestSessionVacuumRefusesServerOwnedDataDir covers vacuuming under a
// running server, whose writes would fail with SQLITE_BUSY: the server holds
// the data directory lock, which the vacuum must respect.
func TestSessionVacuumRefusesServerOwnedDataDir(t *testing.T) {
	root := vacuumProject(t)
	release, err := lock.TryFile(filepath.Join(root, ".iskro", "iskro.lock"))
	require.NoError(t, err)
	t.Cleanup(release)

	err = runSessionVacuum(sessionVacuumCmd, nil)

	require.ErrorIs(t, err, db.ErrDataDirLocked)
	require.NoFileExists(t, filepath.Join(root, ".iskro", "iskro.db"))
}

// TestSessionVacuumRefusesClientServerMode covers vacuuming a database that
// is not the one the server uses when the server runs elsewhere.
func TestSessionVacuumRefusesClientServerMode(t *testing.T) {
	root := vacuumProject(t)
	t.Setenv("ISKRO_CLIENT_SERVER", "1")

	err := runSessionVacuum(sessionVacuumCmd, nil)

	require.ErrorContains(t, err, "client/server mode")
	require.NoFileExists(t, filepath.Join(root, ".iskro", "iskro.db"))
}

// TestUseClientServer_HostFlag covers --host being ignored unless
// ISKRO_CLIENT_SERVER was set too: naming a server must connect to it.
func TestUseClientServer_HostFlag(t *testing.T) {
	t.Setenv("ISKRO_CLIENT_SERVER", "")

	useServer := func(args ...string) bool {
		var use bool
		root := &cobra.Command{Use: "iskro"}
		root.PersistentFlags().String("host", "", "")
		root.AddCommand(&cobra.Command{
			Use: "sub",
			Run: func(cmd *cobra.Command, _ []string) { use = useClientServer(cmd) },
		})
		root.SetArgs(append([]string{"sub"}, args...))
		require.NoError(t, root.Execute())
		return use
	}

	require.False(t, useServer(), "without --host or ISKRO_CLIENT_SERVER Iskro must run locally")
	require.True(t, useServer("--host", "tcp://127.0.0.1:1"), "--host must connect to the server it names")
	t.Setenv("ISKRO_CLIENT_SERVER", "1")
	require.True(t, useServer(), "ISKRO_CLIENT_SERVER must connect to the default server")
}

// TestSessionList_ClientServerModeAsksServer covers the session commands
// reading the local database even in client/server mode, which shows the
// wrong sessions when the server runs elsewhere.
func TestSessionList_ClientServerModeAsksServer(t *testing.T) {
	if os.Getenv(childTestEnv) == "1" {
		listSessionsOnServer(t, os.Getenv("ISKRO_TEST_PROJECT"), os.Getenv("ISKRO_TEST_DATA_DIR"))
		return
	}
	t.Parallel()

	runChildTest(t,
		"ISKRO_CLIENT_SERVER=1",
		"ISKRO_CACHE_DIR="+t.TempDir(),
		"ISKRO_GLOBAL_CONFIG="+t.TempDir(),
		"ISKRO_GLOBAL_DATA="+t.TempDir(),
		"ISKRO_DISABLE_PROVIDER_AUTO_UPDATE=1",
		"ISKRO_DISABLE_METRICS=1",
		"ISKRO_TEST_DATA_DIR="+t.TempDir(),
		"ISKRO_TEST_PROJECT="+t.TempDir(),
	)
}

// TestSessionList_ConfigOptionAsksServer covers the session commands
// ignoring options.experimental.client_server, which puts the TUI and
// `iskro run` in client/server mode.
func TestSessionList_ConfigOptionAsksServer(t *testing.T) {
	if os.Getenv(childTestEnv) == "1" {
		project := os.Getenv("ISKRO_TEST_PROJECT")
		require.NoError(t, os.WriteFile(filepath.Join(project, "iskro.json"),
			[]byte(`{"options": {"experimental": {"client_server": true}}}`), 0o644))
		listSessionsOnServer(t, project, os.Getenv("ISKRO_TEST_DATA_DIR"))
		return
	}
	t.Parallel()

	runChildTest(t,
		"ISKRO_CLIENT_SERVER=",
		"ISKRO_CACHE_DIR="+t.TempDir(),
		"ISKRO_GLOBAL_CONFIG="+t.TempDir(),
		"ISKRO_GLOBAL_DATA="+t.TempDir(),
		"ISKRO_DISABLE_PROVIDER_AUTO_UPDATE=1",
		"ISKRO_DISABLE_METRICS=1",
		"ISKRO_TEST_DATA_DIR="+t.TempDir(),
		"ISKRO_TEST_PROJECT="+t.TempDir(),
	)
}

// listSessionsOnServer runs `iskro session list --json` from project
// against a fake server that hosts one session. The project comes from the
// parent test: the command changes into it, and Windows cannot remove a
// directory a process is still in.
func listSessionsOnServer(t *testing.T, project, dataDir string) {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/health", func(http.ResponseWriter, *http.Request) {})
	mux.HandleFunc("POST /v1/workspaces", func(w http.ResponseWriter, _ *http.Request) {
		require.NoError(t, json.NewEncoder(w).Encode(proto.Workspace{
			ID:     "ws",
			Config: &config.Config{Options: &config.Options{DataDirectory: dataDir}},
		}))
	})
	mux.HandleFunc("GET /v1/workspaces/ws/sessions", func(w http.ResponseWriter, _ *http.Request) {
		require.NoError(t, json.NewEncoder(w).Encode([]proto.Session{
			{ID: "from-server", Title: "Session on the server"},
		}))
	})
	mux.HandleFunc("DELETE /v1/clients/{id}", func(http.ResponseWriter, *http.Request) {})
	srv := clienttest.NewServer(mux)
	t.Cleanup(srv.Close)
	u, err := url.Parse(srv.URL)
	require.NoError(t, err)
	clientHost = "tcp://" + u.Host

	cmd := &cobra.Command{}
	cmd.Flags().Bool("debug", false, "")
	cmd.Flags().String("data-dir", "", "")
	cmd.Flags().String("cwd", project, "")
	cmd.SetContext(t.Context())
	var out bytes.Buffer
	cmd.SetOut(&out)
	sessionListJSON = true

	require.NoError(t, runSessionList(cmd, nil))
	require.Contains(t, out.String(), "Session on the server",
		"in client/server mode sessions must come from the server")
}
