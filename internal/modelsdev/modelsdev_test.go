package modelsdev

import (
	"regexp"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestSnapshot(t *testing.T) {
	t.Parallel()
	list := Providers()
	require.Greater(t, len(list), 200)
	safe := regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$`)
	seen := map[string]bool{}
	for _, p := range list {
		require.Regexp(t, safe, p.ID)
		require.False(t, seen[p.ID], p.ID)
		seen[p.ID] = true
		require.NotEmpty(t, p.Name, p.ID)
		require.NotEmpty(t, p.Type, p.ID)
		require.Regexp(t, `^https?://|^\$\{\w+\}`, p.BaseURL, p.ID)
		require.NotEmpty(t, p.Models, p.ID)
		require.True(t, len(p.Variables()) > 0 || p.Serves(p.BaseURL), p.ID)
	}
	for _, id := range []string{"mistral", "alibaba", "nvidia", "togetherai", "ollama-cloud"} {
		require.True(t, seen[id], id)
	}
}

func TestServes(t *testing.T) {
	t.Parallel()
	plain := Provider{BaseURL: "https://api.example.com/v1/"}
	require.True(t, plain.Serves("https://api.example.com/v1"))
	require.False(t, plain.Serves("https://api.example.com.evil.net/v1"))
	require.False(t, plain.Serves("http://localhost:8000/v1"))

	account := Provider{BaseURL: "https://api.example.com/accounts/${ACCOUNT}/v1"}
	require.Equal(t, []string{"ACCOUNT"}, account.Variables())
	require.True(t, account.Serves("https://api.example.com/accounts/42/v1"))
	require.False(t, account.Serves("https://api.example.com/accounts/42/7/v1"))
}
