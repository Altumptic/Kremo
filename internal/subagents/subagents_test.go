package subagents

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Iskro/internal/config"
)

func testConfig(t *testing.T) *config.Config {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(dir, "home"))
	return &config.Config{Options: &config.Options{DataDirectory: filepath.Join(dir, "project [1]", ".iskro")}}
}

func TestSaveLoadAndDelete(t *testing.T) {
	cfg := testConfig(t)
	require.Empty(t, Load(cfg))

	reviewer := Agent{
		Name: "reviewer", Description: "Checks code: bugs first", Access: AccessRead,
		Model: "openrouter/vendor/model", Instructions: "Look for bugs.\n\n---\nBe short.", Scope: ScopeProject,
	}
	require.NoError(t, Save(cfg, reviewer))
	require.NoError(t, Save(cfg, Agent{Name: "writer", Access: AccessWrite, Instructions: "Write docs.", Scope: ScopeGlobal}))
	require.NoError(t, Save(cfg, Agent{Name: "reviewer", Instructions: "The one for everywhere.", Scope: ScopeGlobal}))

	agents := Load(cfg)
	require.Len(t, agents, 2)
	require.Equal(t, reviewer, agents[0], "the project's own comes first")
	require.Equal(t, AccessWrite, agents[1].Access)
	provider, model := agents[0].ModelParts()
	require.Equal(t, []string{"openrouter", "vendor/model"}, []string{provider, model})

	require.NoError(t, Delete(cfg, "reviewer", ScopeProject))
	found, err := Find(cfg, "reviewer")
	require.NoError(t, err)
	require.Equal(t, ScopeGlobal, found.Scope)
	require.ErrorIs(t, Delete(cfg, "reviewer", ScopeProject), ErrNotFound)
	require.ErrorIs(t, Delete(cfg, "../reviewer", ScopeProject), ErrInvalidName)
}

func TestParse(t *testing.T) {
	t.Parallel()
	agent, err := Parse("plain", "\uFEFFJust do it.\r\n")
	require.NoError(t, err)
	require.Equal(t, Agent{Name: "plain", Access: AccessRead, Instructions: "Just do it."}, agent)

	_, err = Parse("odd", "---\naccess: everything\n---\nHi")
	require.ErrorIs(t, err, ErrInvalidAccess)
	_, err = Parse("empty", "---\ndescription: x\n---\n")
	require.ErrorIs(t, err, ErrNoInstructions)
	_, err = Parse("open", "---\ndescription: x\n")
	require.Error(t, err)
	_, err = Parse("two words", "Hi")
	require.ErrorIs(t, err, ErrInvalidName)
}

func TestLoadSkipsBrokenFiles(t *testing.T) {
	cfg := testConfig(t)
	require.NoError(t, Save(cfg, Agent{Name: "good", Instructions: "Hi", Scope: ScopeProject}))
	require.NoError(t, os.WriteFile(filepath.Join(Dir(cfg, ScopeProject), "bad.md"), []byte("---\n: ["), 0o644))
	require.Len(t, Load(cfg), 1)
}
