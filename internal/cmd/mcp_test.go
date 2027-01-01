package cmd

import (
	"bytes"
	"testing"

	"github.com/Altumptic/Kremo/internal/config"
	"github.com/stretchr/testify/require"
)

func TestMCPCommand(t *testing.T) {
	home := t.TempDir()
	t.Setenv("KREMO_GLOBAL_CONFIG", home)
	t.Setenv("KREMO_GLOBAL_DATA", t.TempDir())
	t.Setenv("KREMO_CACHE_DIR", home)
	t.Chdir(t.TempDir())
	do := func(args ...string) (string, error) {
		mcpURL, mcpValues, mcpJSON = "", nil, false
		var out bytes.Buffer
		rootCmd.SetOut(&out)
		rootCmd.SetErr(&out)
		rootCmd.SetArgs(append([]string{"mcp"}, args...))
		defer func() { rootCmd.SetOut(nil); rootCmd.SetErr(nil); rootCmd.SetArgs(nil) }()
		err := rootCmd.ExecuteContext(t.Context())
		return out.String(), err
	}

	_, err := do("add", "files", "--", "npx", "-y", "server", "$HOME")
	require.NoError(t, err)
	_, err = do("add", "files", "--", "npx")
	require.ErrorContains(t, err, "already connected")
	_, err = do("add", "github")
	require.ErrorContains(t, err, "--set token=")
	_, err = do("add", "bad.name", "--url", "https://example.com/mcp")
	require.ErrorContains(t, err, "bad.name")
	_, err = do("add", "nobody-has-this")
	require.ErrorContains(t, err, "nobody-has-this")

	store, err := config.Init(t.Context(), t.TempDir(), "", false)
	require.NoError(t, err)
	require.Len(t, store.Config().MCP, 1)
	args, err := store.Config().MCP["files"].ResolvedArgs(store.Resolver())
	require.NoError(t, err)
	require.Equal(t, []string{"-y", "server", "$HOME"}, args)

	out, err := do("list")
	require.NoError(t, err)
	require.Contains(t, out, "npx -y server")
	_, err = do("remove", "files")
	require.NoError(t, err)
	_, err = do("remove", "files")
	require.ErrorContains(t, err, "files")
}

func TestUpperFirst(t *testing.T) {
	for in, want := range map[string]string{"MCP-сервер x": "MCP-сервер x", "чату немає": "Чату немає", "": ""} {
		require.Equal(t, want, upperFirst(in))
	}
}
