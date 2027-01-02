package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Altumptic/Iskro/internal/mcpregistry"
	"github.com/Altumptic/Iskro/internal/proto"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// A server of the catalog keeps the user's key exactly, and a hosted one that
// refuses strangers is set up for a sign-in without being told to.
func TestConnectFromMCPCatalog(t *testing.T) {
	h := newRealCreateHarness(t)
	closed := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/none" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer closed.Close()
	post := func(path, body string) (int, string) {
		rsp, err := http.Post(h.httpSrv.URL+path, "application/json", strings.NewReader(body))
		require.NoError(t, err)
		defer rsp.Body.Close()
		data, err := io.ReadAll(rsp.Body)
		require.NoError(t, err)
		return rsp.StatusCode, string(data)
	}
	body, err := json.Marshal(proto.Workspace{Path: t.TempDir(), ClientID: uuid.NewString()})
	require.NoError(t, err)
	_, created := post("/v1/workspaces", string(body))
	var ws proto.Workspace
	require.NoError(t, json.Unmarshal([]byte(created), &ws))
	base := "/v1/workspaces/" + ws.ID
	t.Cleanup(func() { _ = h.backend.ShutdownWorkspaces(context.Background()) })

	for path, want := range map[string]string{"": `"ok":true`, "/none": `"ok":false`} {
		_, answer := post(base+"/iskro/mcp/test", `{"type":"http","url":"`+closed.URL+path+`"}`)
		require.Contains(t, answer, want)
	}

	const offer = `"server":{"name":"x","title":"X","type":"stdio","command":"npx","args":["{key}"],"inputs":[{"key":"key","label":"Key","required":true}]}`
	code, answer := post(base+"/iskro/mcp", `{"name":"x","disabled":true,`+offer+`}`)
	require.Equal(t, http.StatusBadRequest, code)
	require.Contains(t, answer, "fill in Key")
	code, answer = post(base+"/iskro/mcp", `{"name":"x","disabled":true,`+offer+`,"values":{"key":"a$(b)"}}`)
	require.Equal(t, http.StatusOK, code, answer)
	stored, err := h.backend.GetWorkspace(ws.ID)
	require.NoError(t, err)
	saved := stored.Cfg.Config().MCP["x"]
	require.Equal(t, mcpregistry.SlowStart, saved.Timeout, "a first start downloads the server")
	args, err := saved.ResolvedArgs(stored.Cfg.Resolver())
	require.NoError(t, err)
	require.Equal(t, []string{"a$(b)"}, args)

	code, answer = post(base+"/iskro/mcp", `{"name":"closed","type":"http","disabled":true,"url":"`+closed.URL+`"}`)
	require.Equal(t, http.StatusOK, code)
	require.JSONEq(t, `{"ok":true,"name":"closed","sign_in":true}`, answer)
	require.True(t, stored.Cfg.Config().MCP["closed"].OAuth)
}

// Whatever is deleted must be missing from the very next answer.
func TestDeletedEntriesAreGoneAtOnce(t *testing.T) {
	h := newRealCreateHarness(t)
	do := func(method, path, body string) string {
		req, err := http.NewRequestWithContext(t.Context(), method, h.httpSrv.URL+path, strings.NewReader(body))
		require.NoError(t, err)
		rsp, err := http.DefaultClient.Do(req)
		require.NoError(t, err)
		defer rsp.Body.Close()
		data, err := io.ReadAll(rsp.Body)
		require.NoError(t, err)
		require.Equal(t, http.StatusOK, rsp.StatusCode, "%s %s: %s", method, path, data)
		return string(data)
	}
	body, err := json.Marshal(proto.Workspace{Path: t.TempDir(), ClientID: uuid.NewString()})
	require.NoError(t, err)
	var ws proto.Workspace
	require.NoError(t, json.Unmarshal([]byte(do("POST", "/v1/workspaces", string(body))), &ws))
	base := "/v1/workspaces/" + ws.ID
	t.Cleanup(func() { _ = h.backend.ShutdownWorkspaces(context.Background()) })

	do("POST", base+"/iskro/mcp", `{"name":"gone-mcp","type":"http","url":"http://127.0.0.1:9/mcp"}`)
	require.Contains(t, do("GET", base+"/config", ""), "gone-mcp")
	do("DELETE", base+"/iskro/mcp/gone-mcp", "")
	require.NotContains(t, do("GET", base+"/mcp/states", ""), "gone-mcp")
	require.NotContains(t, do("GET", base+"/config", ""), "gone-mcp")

	do("POST", base+"/iskro/providers", `{"id":"gone-llm","type":"openai-compat","base_url":"http://127.0.0.1:9/v1","models":[{"id":"m"}]}`)
	do("POST", base+"/config/model", `{"scope":0,"model_type":"large","model":{"provider":"gone-llm","model":"m"}}`)
	do("POST", base+"/agent/init", `{"interactive":false}`)
	do("DELETE", base+"/iskro/providers/gone-llm", "")
	var cfg struct {
		Providers map[string]any `json:"providers"`
	}
	require.NoError(t, json.Unmarshal([]byte(do("GET", base+"/config", "")), &cfg))
	require.NotContains(t, cfg.Providers, "gone-llm")

	do("POST", base+"/iskro/skills", `{"name":"gone-skill","description":"d","content":"c","scope":"project"}`)
	require.Contains(t, do("GET", base+"/skills", ""), "gone-skill")
	do("DELETE", base+"/iskro/skills/gone-skill", "")
	require.NotContains(t, do("GET", base+"/skills", ""), "gone-skill")
}
