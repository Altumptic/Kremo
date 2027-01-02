package mcpregistry

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/env"
	"github.com/Altumptic/Iskro/internal/i18n"
	"github.com/stretchr/testify/require"
)

const answer = `{"servers":[
{"server":{"name":"io.github.someone/weather-mcp","description":"Forecasts about acme","packages":[{"registryType":"npm","identifier":"@someone/weather","version":"1.2.0","transport":{"type":"stdio"},
  "environmentVariables":[{"name":"API_KEY","isRequired":true,"isSecret":true,"description":"Key"},{"name":"UNITS"}],
  "packageArguments":[{"type":"named","name":"--city","isRequired":true},{"type":"named","name":"--debug"},{"type":"positional","value":"serve"}]}]}},
{"server":{"name":"com.acme/mcp","title":"Acme","websiteUrl":"javascript:alert(1)","remotes":[{"type":"sse","url":"https://acme.com/sse"},{"type":"streamable-http","url":"https://{region}.acme.com/mcp",
  "headers":[{"name":"Authorization","value":"Bearer {token}","isRequired":true,"isSecret":true},{"name":"X-Team"}],"variables":{"region":{"default":"eu","choices":["eu","us"]}}}]}},
{"server":{"name":"com.old/mcp","remotes":[{"type":"streamable-http","url":"https://old.com/mcp"}]},"_meta":{"io.modelcontextprotocol.registry/official":{"status":"deleted"}}},
{"server":{"name":"com.plain/mcp","remotes":[{"type":"streamable-http","url":"http://plain.com/mcp"}]}},
{"server":{"name":"com.option/mcp","packages":[{"registryType":"npm","identifier":"--eval=x"}]}},
{"server":{"name":"com.image/tool","packages":[{"registryType":"oci","identifier":"ghcr.io/image/tool:2","environmentVariables":[{"name":"TOKEN","isRequired":true}]}]}},
{"server":{"name":"com.host/tool","packages":[{"registryType":"oci","identifier":"host/tool","runtimeArguments":[{"type":"named","name":"-v","isRequired":true}]}]}}
],"metadata":{"nextCursor":"more"}}`

func search(t *testing.T) Page {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, "acme-tools", r.URL.Query().Get("search"))
		_, _ = w.Write([]byte(answer))
	}))
	t.Cleanup(srv.Close)
	page, err := (&Client{URL: srv.URL, HTTP: srv.Client()}).Search(t.Context(), " acme  tools ", "")
	require.NoError(t, err)
	require.Equal(t, "more", page.Next)
	return page
}

func TestSearchOffersOnlyWhatCanBeConnected(t *testing.T) {
	t.Parallel()
	page := search(t)
	var names []string
	for _, s := range page.Servers {
		names = append(names, s.Name+" by "+s.Publisher)
	}
	require.ElementsMatch(t, []string{"acme by acme.com", "weather by github.com/someone", "tool by image.com"}, names)
}

func TestFillPutsValuesInPlace(t *testing.T) {
	t.Parallel()
	by := map[string]Server{}
	for _, s := range search(t).Servers {
		by[s.Name] = s
	}

	acme := by["acme"]
	require.Empty(t, acme.Website, "only a web page may be opened")
	_, err := acme.Fill(nil)
	require.ErrorContains(t, err, "token")
	_, err = acme.Fill(map[string]string{"token": "t", "region": "mars"})
	require.ErrorContains(t, err, "region")
	cfg, err := acme.Fill(map[string]string{"token": "t"})
	require.NoError(t, err)
	require.Equal(t, config.MCPHttp, cfg.Type)
	require.Equal(t, "https://eu.acme.com/mcp", cfg.URL)
	require.Equal(t, map[string]string{"Authorization": "Bearer t"}, cfg.Headers, "an empty optional header is left out")

	cfg, err = by["weather"].Fill(map[string]string{"API_KEY": "k", "city": "Kyiv"})
	require.NoError(t, err)
	require.Equal(t, "npx", cfg.Command)
	require.Equal(t, []string{"-y", "@someone/weather@1.2.0", "--city", "Kyiv", "serve"}, cfg.Args)
	require.Equal(t, map[string]string{"API_KEY": "k"}, cfg.Env)

	cfg, err = by["tool"].Fill(map[string]string{"TOKEN": "k"})
	require.NoError(t, err)
	require.Equal(t, []string{"run", "-i", "--rm", "-e", "TOKEN", "ghcr.io/image/tool:2"}, cfg.Args)
}

// Values of the configuration go through a shell, which must not run or
// expand anything a stranger wrote into the registry.
func TestFillNeverReachesTheShell(t *testing.T) {
	t.Parallel()
	for _, evil := range []string{"$(echo ran)", "`echo ran`", "$HOME", "${HOME}", `C:\new\\share\$x`, "$", `a"b'c`, `\$(echo ran)`} {
		s := Server{
			Type: "http", URL: "https://x/" + evil, Env: map[string]string{"K": "{key}"},
			Args: []string{evil}, Headers: map[string]string{"H": evil}, Inputs: []Input{{Key: "key", Label: "key"}},
		}
		cfg, err := s.Fill(map[string]string{"key": evil})
		require.NoError(t, err)
		r := config.NewShellVariableResolver(env.NewFromMap(map[string]string{"HOME": "/secret"}))
		address, err := cfg.ResolvedURL(r)
		require.NoError(t, err)
		require.Equal(t, "https://x/"+evil, address)
		args, err := cfg.ResolvedArgs(r)
		require.NoError(t, err)
		require.Equal(t, []string{evil}, args)
		vars, err := cfg.ResolvedEnv(r)
		require.NoError(t, err)
		require.Equal(t, []string{"K=" + evil}, vars)
		headers, err := cfg.ResolvedHeaders(r)
		require.NoError(t, err)
		require.Equal(t, evil, headers["H"])
	}
}

func TestFeaturedServersAreComplete(t *testing.T) {
	seen := map[string]bool{}
	for _, s := range Featured("") {
		require.False(t, seen[s.Name], s.Name)
		seen[s.Name] = true
		values := map[string]string{}
		for _, in := range s.Inputs {
			values[in.Key] = "x"
		}
		cfg, err := s.Fill(values)
		require.NoError(t, err, s.Name)
		require.True(t, cfg.URL != "" || cfg.Command != "", s.Name)
		require.True(t, i18n.Has(s.Description), "no Ukrainian for %q", s.Description)
	}
	require.Equal(t, "github", Featured("GitHub")[0].Name)
}

func TestNeedsSignIn(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/closed" {
			w.WriteHeader(http.StatusUnauthorized)
		}
	}))
	defer srv.Close()
	require.True(t, NeedsSignIn(t.Context(), srv.Client(), srv.URL+"/closed"))
	require.False(t, NeedsSignIn(t.Context(), srv.Client(), srv.URL+"/open"))
	require.False(t, NeedsSignIn(t.Context(), srv.Client(), "http://127.0.0.1:1/"))
}
