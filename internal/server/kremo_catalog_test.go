package server

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"charm.land/catwalk/v3/pkg/catwalk"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/stretchr/testify/require"
)

func TestCatalogListsEachProviderOnce(t *testing.T) {
	t.Parallel()
	list := catalog([]catwalk.Provider{
		{ID: "gemini", Name: "Google Gemini", Type: "completions", APIEndpoint: "$GEMINI_API_ENDPOINT", APIKey: "$GEMINI_API_KEY"},
		{ID: "moonshot", Name: "Moonshot", APIEndpoint: "https://api.moonshot.ai/v1"},
		{ID: "bedrock", Name: "Bedrock"},
	})
	byID := map[string]KremoCatalogProvider{}
	for _, p := range list {
		require.NotContains(t, byID, p.ID)
		byID[p.ID] = p
	}
	require.Equal(t, "https://generativelanguage.googleapis.com/v1beta/openai", byID["gemini"].BaseURL)
	require.Equal(t, "GEMINI_API_KEY", byID["gemini"].Env)
	require.Equal(t, "aws", byID["bedrock"].SignIn)
	require.NotContains(t, byID, "moonshotai", "the same address as moonshot")
	require.NotEmpty(t, byID["nvidia"].Models)
	require.Equal(t, []string{"CLOUDFLARE_ACCOUNT_ID"}, byID["cloudflare-workers-ai"].Variables)
}

func TestFindServers(t *testing.T) {
	t.Parallel()
	models := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"object":"list","data":[{"id":"dolphin-mistral"}]}`))
	}))
	defer models.Close()
	website := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`<html>`))
	}))
	defer website.Close()

	found := findServers(t.Context(), []KremoLocalServer{{ID: "a", BaseURL: models.URL}, {ID: "b", BaseURL: website.URL}})
	require.True(t, found[0].Running)
	require.Equal(t, []string{"dolphin-mistral"}, found[0].Models)
	require.False(t, found[1].Running)
}

func TestKeyGoesOnlyToItsOwnAddress(t *testing.T) {
	t.Parallel()
	resolver := config.IdentityResolver()
	p := config.ProviderConfig{ID: "x", BaseURL: "https://api.example.com/v1", APIKey: "secret"}
	require.Equal(t, "secret", keyFor(p, "https://api.example.com/v1/", resolver))
	require.Empty(t, keyFor(p, "https://example.net/v1", resolver))
	require.Empty(t, keyFor(config.ProviderConfig{ID: "y", APIKey: "secret"}, "https://example.net/v1", resolver))
}
