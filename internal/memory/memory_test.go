package memory

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestNotes(t *testing.T) {
	t.Setenv("ISKRO_GLOBAL_DATA", t.TempDir())
	dir := filepath.Join(t.TempDir(), ".iskro")
	ctx := t.Context()

	notes, err := Load(dir)
	require.NoError(t, err)
	require.True(t, notes.Empty())

	require.NoError(t, Save(ctx, User, dir, "  Любить\nкороткі   відповіді "))
	require.NoError(t, Save(ctx, User, dir, "любить короткі відповіді"))
	require.NoError(t, Save(ctx, Project, dir, "Tests: task test"))
	notes, err = Load(dir)
	require.NoError(t, err)
	require.Equal(t, Notes{User: []string{"Любить короткі відповіді"}, Project: []string{"Tests: task test"}}, notes)

	// Another project shares only what is about the user.
	other, err := Load(filepath.Join(t.TempDir(), ".iskro"))
	require.NoError(t, err)
	require.Equal(t, notes.User, other.User)
	require.Empty(t, other.Project)

	require.ErrorIs(t, Forget(ctx, Project, dir, "nothing"), ErrUnknown)
	require.NoError(t, Forget(ctx, Project, dir, "tests: task test"))
	notes, err = Load(dir)
	require.NoError(t, err)
	require.Empty(t, notes.Project)
}

func TestNotesHaveLimits(t *testing.T) {
	t.Setenv("ISKRO_GLOBAL_DATA", t.TempDir())
	ctx, dir := t.Context(), t.TempDir()
	require.ErrorIs(t, Save(ctx, User, dir, " \n"), ErrNote)
	require.ErrorIs(t, Save(ctx, User, dir, strings.Repeat("я", MaxNote+1)), ErrNote)
	require.ErrorIs(t, Save(ctx, "team", dir, "x"), ErrScope)
	require.ErrorIs(t, Save(ctx, User, dir, "my key is sk-ant-api03-"+strings.Repeat("aB3dE6gH", 8)), ErrSecret)

	full := header + strings.Repeat("- note\n", MaxNotes)
	require.NoError(t, os.WriteFile(filepath.Join(dir, FileName), []byte(full), 0o600))
	require.ErrorIs(t, Save(ctx, Project, dir, "one more"), ErrFull)
}
