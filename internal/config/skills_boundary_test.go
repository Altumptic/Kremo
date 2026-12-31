package config

import (
	"path/filepath"
	"testing"

	"github.com/Altumptic/Kremo/internal/home"
	"github.com/stretchr/testify/require"
)

func TestSkillsBoundary(t *testing.T) {
	t.Parallel()

	// The home, and whatever holds it, is the user's own.
	require.Empty(t, SkillsBoundary(home.Dir()))
	require.Empty(t, SkillsBoundary(filepath.Dir(home.Dir())))

	project := t.TempDir()
	require.Equal(t, project, SkillsBoundary(project))
}
