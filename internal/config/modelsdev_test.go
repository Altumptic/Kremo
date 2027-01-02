package config

import (
	"testing"

	"charm.land/catwalk/v3/pkg/catwalk"
	"github.com/Altumptic/Iskro/internal/csync"
	"github.com/Altumptic/Iskro/internal/env"
	"github.com/Altumptic/Iskro/internal/modelsdev"
	"github.com/stretchr/testify/require"
)

func TestProvidersOfModelsDevNeedOnlyAKey(t *testing.T) {
	t.Parallel()
	listed, ok := modelsdev.Get("nvidia")
	require.True(t, ok)
	first := listed.Models[0]

	cfg := &Config{Providers: csync.NewMapFrom(map[string]ProviderConfig{
		"nvidia":     {APIKey: "secret"},
		"togetherai": {},
		"deepinfra":  {BaseURL: "http://localhost:9/v1", Models: []catwalk.Model{{ID: "mine"}}},
	})}
	cfg.setDefaults("/tmp", "")
	e := env.NewFromMap(map[string]string{"TOGETHER_API_KEY": "from the environment"})
	require.NoError(t, cfg.configureProviders(t.Context(), testStore(cfg), e, NewShellVariableResolver(e), nil))

	nvidia, ok := cfg.Providers.Get("nvidia")
	require.True(t, ok)
	require.Equal(t, listed.BaseURL, nvidia.BaseURL)
	require.Equal(t, listed.Type, nvidia.Type)
	require.Equal(t, "secret", nvidia.APIKey)
	require.Len(t, nvidia.Models, len(listed.Models))

	together, ok := cfg.Providers.Get("togetherai")
	require.True(t, ok)
	require.Equal(t, "$TOGETHER_API_KEY", together.APIKey)

	own, ok := cfg.Providers.Get("deepinfra")
	require.True(t, ok)
	require.Equal(t, "http://localhost:9/v1", own.BaseURL)
	require.Len(t, own.Models, 1, "only shares the ID")

	// A model the user lists by ID alone gets the rest from the catalog.
	filled := fromModelsDev("nvidia", ProviderConfig{BaseURL: listed.BaseURL, Models: []catwalk.Model{{ID: first.ID}}}, IdentityResolver())
	require.Len(t, filled.Models, 1)
	require.Equal(t, first.ContextWindow, filled.Models[0].ContextWindow)
}
