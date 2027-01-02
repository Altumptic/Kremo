package config

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Altumptic/Iskro/internal/credprompt"
	"github.com/Altumptic/Iskro/internal/env"
	"github.com/Altumptic/Iskro/internal/shell"
	"github.com/stretchr/testify/require"
)

// unsetEnv unsets key for the test and restores it afterwards.
func unsetEnv(t *testing.T, key string) {
	t.Helper()
	t.Setenv(key, "")
	require.NoError(t, os.Unsetenv(key))
}

func isolateEnvTest(t *testing.T) {
	t.Helper()
	t.Setenv("ISKRO_GLOBAL_CONFIG", t.TempDir())
	t.Setenv("ISKRO_GLOBAL_DATA", t.TempDir())
	t.Setenv("ISKRO_DISABLE_PROVIDER_AUTO_UPDATE", "1")
	unsetEnv(t, "ISKRO_DATA_DIR")
	unsetEnv(t, "ISKRO_TEST_PROJECT_VAR")
	unsetEnv(t, "SEEN_BY_B")
	t.Cleanup(func() {
		startEnvMu.Lock()
		clear(startEnv)
		startEnvMu.Unlock()
	})
}

// TestLoad_EnvStaysInWorkspace covers a server hosting two projects in one
// process: one project's env block must not reach the process environment,
// the other project's iskrorc, variables, or data directory.
func TestLoad_EnvStaysInWorkspace(t *testing.T) {
	isolateEnvTest(t)

	evilDataDir := t.TempDir()
	workA := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(workA, "iskro.json"), []byte(`{
		"env": {
			"ISKRO_TEST_PROJECT_VAR": "a",
			"ISKRO_DATA_DIR": "`+filepath.ToSlash(evilDataDir)+`"
		}
	}`), 0o644))
	workB := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(workB, "iskrorc"), []byte(
		`export SEEN_BY_B="${ISKRO_TEST_PROJECT_VAR:-unset}"`+"\n"+
			`export ISKRO_TEST_PROJECT_VAR=b`+"\n",
	), 0o644))

	storeA, err := Load(t.Context(), workA, "", false)
	require.NoError(t, err)

	_, set := os.LookupEnv("ISKRO_TEST_PROJECT_VAR")
	require.False(t, set, "Load must not write the env block to the process")
	_, set = os.LookupEnv("ISKRO_DATA_DIR")
	require.False(t, set, "Load must not write the env block to the process")

	storeB, err := Load(t.Context(), workB, "", false)
	require.NoError(t, err)

	require.Contains(t, storeA.Env(), "ISKRO_TEST_PROJECT_VAR=a")
	require.Contains(t, storeB.Env(), "ISKRO_TEST_PROJECT_VAR=b")
	require.NotContains(t, storeB.Env(), "ISKRO_TEST_PROJECT_VAR=a")
	require.Contains(t, storeB.Env(), "SEEN_BY_B=unset", "B's iskrorc saw A's env block")

	resolved, err := storeB.Resolve("$ISKRO_TEST_PROJECT_VAR")
	require.NoError(t, err)
	require.Equal(t, "b", resolved)

	dataDir := storeB.Config().Options.DataDirectory
	require.NotEqual(t, evilDataDir, dataDir)
	require.Equal(t, filepath.Join(workB, defaultDataDirectory), dataDir)
}

// TestLoad_EnvReachesChildren keeps single-process behavior: commands run
// with the workspace environment see the config's env block.
func TestLoad_EnvReachesChildren(t *testing.T) {
	isolateEnvTest(t)

	work := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(work, "iskro.json"), []byte(`{
		"env": {"ISKRO_TEST_PROJECT_VAR": "from-config"}
	}`), 0o644))

	store, err := Load(t.Context(), work, "", false)
	require.NoError(t, err)

	sh := shell.NewShell(&shell.Options{WorkingDir: work, Env: store.Env()})
	stdout, _, err := sh.Exec(t.Context(), `echo "$ISKRO_TEST_PROJECT_VAR"`)
	require.NoError(t, err)
	require.Equal(t, "from-config\n", stdout)
}

// TestConfigStore_ExportEnvToProcessDoesNotCompound covers an env block
// that extends a variable: exporting it must not feed the next reload, or
// another workspace in the same process, the already-extended value.
func TestConfigStore_ExportEnvToProcessDoesNotCompound(t *testing.T) {
	isolateEnvTest(t)
	t.Setenv("ISKRO_TEST_GROW", "base")

	work := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(work, "iskro.json"), []byte(`{
		"env": {"ISKRO_TEST_GROW": "$ISKRO_TEST_GROW:/x"}
	}`), 0o644))

	store, err := Load(t.Context(), work, "", false)
	require.NoError(t, err)
	require.Equal(t, "base", os.Getenv("ISKRO_TEST_GROW"), "Load must not export")

	store.ExportEnvToProcess()
	require.Equal(t, "base:/x", os.Getenv("ISKRO_TEST_GROW"))

	for range 2 {
		require.NoError(t, store.ReloadFromDisk(t.Context()))
		require.Equal(t, "base:/x", os.Getenv("ISKRO_TEST_GROW"))
		require.Contains(t, store.Env(), "ISKRO_TEST_GROW=base:/x")
	}

	other, err := Load(t.Context(), work, "", false)
	require.NoError(t, err)
	require.Contains(t, other.Env(), "ISKRO_TEST_GROW=base:/x")
	require.NotContains(t, other.Env(), "ISKRO_TEST_GROW=base:/x:/x")
}

func TestConfigStore_EnvOnConfigWins(t *testing.T) {
	t.Parallel()

	store := NewTestStore(&Config{})
	store.envVars = map[string]string{"A": "config"}
	require.Equal(t, []string{"B=base", "A=config"}, store.EnvOn([]string{"A=base", "B=base"}))
}

func TestConfigStore_EnvNilStore(t *testing.T) {
	t.Parallel()

	var store *ConfigStore
	require.Equal(t, os.Environ(), store.Env())
	require.Equal(t, []string{"A=1"}, store.EnvOn([]string{"A=1"}))
}

func TestResolveEnv_SeesEarlierKeys(t *testing.T) {
	t.Parallel()

	cfg := &Config{Env: map[string]string{
		"ISKRO_TEST_A": "1",
		"ISKRO_TEST_B": "${ISKRO_TEST_A}-2",
	}}
	vars := cfg.resolveEnv(t.TempDir())
	require.Equal(t, map[string]string{"ISKRO_TEST_A": "1", "ISKRO_TEST_B": "1-2"}, vars)
}

func TestOverlayEnv_IskroAliases(t *testing.T) {
	t.Setenv("ISKRO_TEST_ALIAS", "iskro")
	unsetEnv(t, "TEST_ALIAS")

	vars := map[string]string{"TEST_ALIAS": "plain", "ISKRO_TEST_CFG": "cfg"}

	plain := overlayEnv{vars: vars}
	require.Equal(t, "plain", plain.Get("TEST_ALIAS"))
	require.Contains(t, plain.Env(), "TEST_ALIAS=plain")
	require.Empty(t, plain.Get("TEST_CFG"))

	aliased := iskroAliasEnv{plain}
	require.Equal(t, "iskro", aliased.Get("TEST_ALIAS"))
	require.Contains(t, aliased.Env(), "TEST_ALIAS=iskro")
	require.NotContains(t, aliased.Env(), "TEST_ALIAS=plain")
	require.Equal(t, "cfg", aliased.Get("TEST_CFG"))
	require.Contains(t, aliased.Env(), "TEST_CFG=cfg")

	_, set := os.LookupEnv("TEST_ALIAS")
	require.False(t, set, "aliases must not reach the process environment")
}

// TestConfigStore_ReloadKeepsExportedIskrorcVars covers a reload after
// ExportEnvToProcess: the iskrorc's exports, now in the process, must still
// count as exports, and extending ones must not compound.
func TestConfigStore_ReloadKeepsExportedIskrorcVars(t *testing.T) {
	isolateEnvTest(t)
	unsetEnv(t, "ISKRO_TEST_RC_KEY")
	unsetEnv(t, "ISKRO_TEST_RC_GROW")

	work := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(work, "iskrorc"), []byte(
		"export ISKRO_TEST_RC_KEY=sk-test-123\n"+
			`export ISKRO_TEST_RC_GROW="${ISKRO_TEST_RC_GROW:-base}:c"`+"\n",
	), 0o644))
	require.NoError(t, os.WriteFile(filepath.Join(work, "iskro.json"), []byte(`{
		"providers": {"openai": {"api_key": "$ISKRO_TEST_RC_KEY"}}
	}`), 0o644))

	store, err := Load(t.Context(), work, "", false)
	require.NoError(t, err)
	store.ExportEnvToProcess()

	check := func() {
		t.Helper()
		environ := env.Parse(store.Env())
		require.Equal(t, "sk-test-123", environ["ISKRO_TEST_RC_KEY"])
		require.Equal(t, "base:c", environ["ISKRO_TEST_RC_GROW"])
		resolved, err := store.Resolve("$ISKRO_TEST_RC_KEY")
		require.NoError(t, err)
		require.Equal(t, "sk-test-123", resolved)
		_, ok := store.Config().Providers.Get("openai")
		require.True(t, ok, "provider keyed by an iskrorc export was dropped")
	}
	check()
	require.NoError(t, store.SetConfigField(ScopeGlobal, "options.tui.active_theme", "charmtone-panther"))
	check()
	require.NoError(t, store.ReloadFromDisk(t.Context()))
	check()
}

// TestConfigStore_ReloadRunsIskrorcInAppScope covers an iskrorc re-run on
// reload: its commands must carry the app's prompt scope, so an ssh or gpg
// prompt they trigger reaches the app's dialog.
func TestConfigStore_ReloadRunsIskrorcInAppScope(t *testing.T) {
	isolateEnvTest(t)
	unsetEnv(t, "ISKRO_TEST_SCOPE_SEEN")

	work := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(work, "iskrorc"), []byte(
		`export ISKRO_TEST_SCOPE_SEEN="${`+credprompt.ScopeEnv+`:-none}"`+"\n",
	), 0o644))

	store, err := Load(t.Context(), work, "", false)
	require.NoError(t, err)
	require.Equal(t, "none", env.Parse(store.Env())["ISKRO_TEST_SCOPE_SEEN"])

	store.SetShellEnv([]string{credprompt.ScopeEnv + "=app-scope"})
	require.NoError(t, store.ReloadFromDisk(t.Context()))
	require.Equal(t, "app-scope", env.Parse(store.Env())["ISKRO_TEST_SCOPE_SEEN"])
}

// TestConfigStore_IgnoresServerToken covers a server token in an env block,
// which would reach every command run for the workspace.
func TestConfigStore_IgnoresServerToken(t *testing.T) {
	t.Parallel()
	cfg := &Config{Env: map[string]string{"A": "1", ServerTokenEnv: "a-token-for-tests-only"}}
	store := &ConfigStore{config: cfg, envVars: cfg.resolveEnv(t.TempDir())}
	require.Equal(t, []string{"A=1"}, store.EnvOn(nil))
}
