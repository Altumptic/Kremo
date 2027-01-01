package config

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

// twoProviderConfig is a config file naming large as the given
// provider/model, with both providers available so either choice resolves.
func twoProviderConfig(provider, model string) string {
	return `{
		"models": {
			"large": {"provider": "` + provider + `", "model": "` + model + `"}
		},
		"providers": {
			"openai": {
				"api_key": "test-key",
				"models": [{"id": "gpt-4", "name": "GPT-4"}]
			},
			"anthropic": {
				"api_key": "test-key-2",
				"models": [{"id": "claude-3", "name": "Claude 3"}]
			}
		}
	}`
}

// TestModelSelectionSurvivesPeerWrite is a regression test for the model
// switching out from under the user when several Kremo instances share the
// global config file. A sibling instance selecting a different model must
// not change ours, even though an unrelated config write (a token refresh,
// for example) reloads the file we both write to.
func TestModelSelectionSurvivesPeerWrite(t *testing.T) {
	dir := t.TempDir()
	configPath := filepath.Join(dir, "kremo.json")

	t.Setenv("KREMO_GLOBAL_CONFIG", dir)
	t.Setenv("KREMO_GLOBAL_DATA", dir)
	resetProviderState()
	t.Cleanup(resetProviderState)

	require.NoError(t, os.WriteFile(configPath, []byte(twoProviderConfig("openai", "gpt-4")), 0o600))

	store, err := Load(t.Context(), dir, dir, false)
	require.NoError(t, err)
	store.globalDataPath = configPath
	store.CaptureStalenessSnapshot([]string{configPath})

	// The user picks Claude in this instance.
	require.NoError(t, store.UpdatePreferredModel(ScopeGlobal, SelectedModelTypeLarge, SelectedModel{
		Provider: "anthropic",
		Model:    "claude-3",
	}))

	// A sibling instance then picks GPT-4 and writes it to the shared file.
	require.NoError(t, os.WriteFile(configPath, []byte(twoProviderConfig("openai", "gpt-4")), 0o600))

	// Any reload (here explicit; in practice triggered by an unrelated
	// write such as an OAuth token refresh) must leave our choice alone.
	require.NoError(t, store.ReloadFromDisk(context.Background()))

	large := store.Config().Models[SelectedModelTypeLarge]
	require.Equal(t, "anthropic", large.Provider)
	require.Equal(t, "claude-3", large.Model)
}

// TestRemovedModelSelectionStaysRemoved takes away a model chosen in this
// instance: the reload must not bring the choice back.
func TestRemovedModelSelectionStaysRemoved(t *testing.T) {
	dir := t.TempDir()
	configPath := filepath.Join(dir, "kremo.json")

	t.Setenv("KREMO_GLOBAL_CONFIG", dir)
	t.Setenv("KREMO_GLOBAL_DATA", dir)
	resetProviderState()
	t.Cleanup(resetProviderState)

	require.NoError(t, os.WriteFile(configPath, []byte(twoProviderConfig("openai", "gpt-4")), 0o600))
	store, err := Load(t.Context(), dir, dir, false)
	require.NoError(t, err)
	store.globalDataPath = configPath
	store.CaptureStalenessSnapshot([]string{configPath})

	slot := StrataPeak.ModelSlot()
	require.NoError(t, store.UpdatePreferredModel(ScopeGlobal, slot, SelectedModel{Provider: "anthropic", Model: "claude-3"}))
	require.Contains(t, store.Config().Models, slot)

	require.NoError(t, store.RemoveConfigField(ScopeGlobal, "models.peak"))
	require.NotContains(t, store.Config().Models, slot)
}

// TestModelSelectionYieldsToDiskWhenUnchosen verifies the other half of the
// rule: a model type this instance never selected still follows the config
// file, so external edits and `kremo login` defaults keep working.
func TestModelSelectionYieldsToDiskWhenUnchosen(t *testing.T) {
	dir := t.TempDir()
	configPath := filepath.Join(dir, "kremo.json")

	t.Setenv("KREMO_GLOBAL_CONFIG", dir)
	t.Setenv("KREMO_GLOBAL_DATA", dir)
	resetProviderState()
	t.Cleanup(resetProviderState)

	require.NoError(t, os.WriteFile(configPath, []byte(twoProviderConfig("openai", "gpt-4")), 0o600))

	store, err := Load(t.Context(), dir, dir, false)
	require.NoError(t, err)
	store.globalDataPath = configPath
	store.CaptureStalenessSnapshot([]string{configPath})

	require.NoError(t, os.WriteFile(configPath, []byte(twoProviderConfig("anthropic", "claude-3")), 0o600))
	require.NoError(t, store.ReloadFromDisk(context.Background()))

	large := store.Config().Models[SelectedModelTypeLarge]
	require.Equal(t, "anthropic", large.Provider)
	require.Equal(t, "claude-3", large.Model)
}

// TestFallbackModelIsNotSaved covers a selected model that is not available,
// here or at all. Kremo uses another one then, but what the user chose for
// every project stays in their config.
func TestFallbackModelIsNotSaved(t *testing.T) {
	const provider = `{"base_url": "http://127.0.0.1:1", "api_key": "key", "models": [{"id": "first"}, {"id": "chosen"}]}`

	for name, tt := range map[string]struct{ chosen, project, used string }{
		"the project names a model the user does not have": {
			chosen:  "chosen",
			project: `{"models": {"large": {"provider": "team", "model": "m"}, "small": {"provider": "team", "model": "m"}}}`,
			used:    "mine/first",
		},
		"the project turns the user's provider off": {
			chosen:  "chosen",
			project: `{"providers": {"mine": {"disable": true}, "team": ` + provider + `}}`,
			used:    "team/first",
		},
		"the model is gone": {
			chosen:  "gone",
			project: `{}`,
			used:    "mine/first",
		},
	} {
		t.Run(name, func(t *testing.T) {
			workDir, dataDir := isolateLoadEnv(t)
			resetProviderState()
			t.Cleanup(resetProviderState)

			model := `{"provider": "mine", "model": "` + tt.chosen + `"}`
			saved := `{"options": {"disable_default_providers": true}, "providers": {"mine": ` + provider + `}, "models": {"large": ` + model + `, "small": ` + model + `}}`
			require.NoError(t, os.MkdirAll(filepath.Dir(GlobalConfigData()), 0o755))
			require.NoError(t, os.WriteFile(GlobalConfigData(), []byte(saved), 0o600))
			require.NoError(t, os.WriteFile(filepath.Join(workDir, "kremo.json"), []byte(tt.project), 0o600))

			store, err := Load(t.Context(), workDir, dataDir, false)
			require.NoError(t, err)
			for _, modelType := range []SelectedModelType{SelectedModelTypeLarge, SelectedModelTypeSmall} {
				used := store.Config().Models[modelType]
				require.Equal(t, tt.used, used.Provider+"/"+used.Model)
			}
			data, err := os.ReadFile(GlobalConfigData())
			require.NoError(t, err)
			require.JSONEq(t, saved, string(data))
		})
	}
}
