package passcode

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/db"
	"github.com/Altumptic/Iskro/internal/projects"
	"github.com/Altumptic/Iskro/internal/vault"
	"github.com/stretchr/testify/require"
)

func TestPasscodeCoversEverythingStored(t *testing.T) {
	root := t.TempDir()
	t.Setenv("ISKRO_GLOBAL_DATA", filepath.Join(root, "data"))
	t.Setenv("ISKRO_GLOBAL_CONFIG", filepath.Join(root, "config"))
	vault.Reset()
	t.Cleanup(func() {
		db.ResetPool()
		vault.Reset()
	})

	settings := `{"providers":{"openai":{"api_key":"sk-secret"}}}`
	require.NoError(t, os.MkdirAll(filepath.Join(root, "data"), 0o700))
	require.NoError(t, os.WriteFile(config.GlobalConfigData(), []byte(settings), 0o600))
	openDir, closedDir := filepath.Join(root, "open"), filepath.Join(root, "closed")
	for _, dir := range []string{openDir, closedDir} {
		conn, err := db.Connect(t.Context(), dir)
		require.NoError(t, err)
		_, err = db.New(conn).CreateSession(t.Context(), db.CreateSessionParams{ID: "1", Title: "secret chat"})
		require.NoError(t, err)
		require.NoError(t, projects.Register(dir, dir))
		require.NoError(t, os.WriteFile(filepath.Join(dir, "iskro.json"), []byte(settings), 0o600))
	}
	require.NoError(t, db.Release(closedDir))

	stored := []string{config.GlobalConfigData(), projects.Path()}
	for _, dir := range []string{openDir, closedDir} {
		stored = append(stored, filepath.Join(dir, "iskro.db"), filepath.Join(dir, "iskro.json"))
	}
	readable := func() (n int) {
		for _, path := range stored {
			data, err := os.ReadFile(path)
			require.NoError(t, err)
			// The first byte alone says nothing: one encrypted file in 256
			// happens to start with a brace.
			plain := json.Valid(data) || bytes.HasPrefix(data, []byte("SQLite format 3\x00"))
			if plain {
				n++
			}
			require.Equal(t, vault.On(), !plain, path)
			if vault.On() {
				require.NotContains(t, string(data), "secret", path)
			}
		}
		return n
	}
	require.Equal(t, len(stored), readable())

	skipped, err := Set(t.Context(), "", "1234")
	require.NoError(t, err)
	require.Empty(t, skipped)
	require.Zero(t, readable())
	on, err := Enabled()
	require.NoError(t, err)
	require.True(t, on)
	data, err := config.ReadStateFile(config.GlobalConfigData())
	require.NoError(t, err)
	require.JSONEq(t, settings, string(data))

	_, err = Set(t.Context(), "wrong", "5678")
	require.ErrorIs(t, err, vault.ErrWrongPasscode)
	_, err = Set(t.Context(), "1234", "5678")
	require.NoError(t, err)
	require.NoError(t, Check("5678"))

	_, err = TurnOff(t.Context(), "5678")
	require.NoError(t, err)
	require.Equal(t, len(stored), readable())
}
