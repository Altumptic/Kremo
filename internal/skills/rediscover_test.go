package skills

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestManagerRediscover(t *testing.T) {
	t.Parallel()

	project := t.TempDir()
	root := filepath.Join(project, ".iskro", "skills")
	cfg := DiscoveryConfig{SkillsPaths: []string{root}, WorkingDir: project}
	mgr := NewManagerFromConfig(cfg, project)
	has := func() bool {
		return slices.ContainsFunc(mgr.ActiveSkills(), func(s *Skill) bool {
			return s.Name == "web-audit"
		})
	}
	require.False(t, has())

	dir := filepath.Join(root, "web-audit")
	require.NoError(t, os.MkdirAll(dir, 0o755))
	require.NoError(t, os.WriteFile(filepath.Join(dir, SkillFileName),
		[]byte("---\nname: web-audit\ndescription: Audit a site.\n---\n\nSteps.\n"), 0o644))
	mgr.Rediscover(cfg, project)
	require.True(t, has())

	require.NoError(t, os.RemoveAll(dir))
	mgr.Rediscover(cfg, project)
	require.False(t, has())
}
