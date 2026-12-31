package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/Altumptic/Kremo/internal/proto"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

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

	do("POST", base+"/kremo/mcp", `{"name":"gone-mcp","type":"http","url":"http://127.0.0.1:9/mcp"}`)
	require.Contains(t, do("GET", base+"/config", ""), "gone-mcp")
	do("DELETE", base+"/kremo/mcp/gone-mcp", "")
	require.NotContains(t, do("GET", base+"/mcp/states", ""), "gone-mcp")
	require.NotContains(t, do("GET", base+"/config", ""), "gone-mcp")

	do("POST", base+"/kremo/providers", `{"id":"gone-llm","type":"openai-compat","base_url":"http://127.0.0.1:9/v1","models":[{"id":"m"}]}`)
	do("POST", base+"/config/model", `{"scope":0,"model_type":"large","model":{"provider":"gone-llm","model":"m"}}`)
	do("POST", base+"/agent/init", `{"interactive":false}`)
	do("DELETE", base+"/kremo/providers/gone-llm", "")
	var cfg struct {
		Providers map[string]any `json:"providers"`
	}
	require.NoError(t, json.Unmarshal([]byte(do("GET", base+"/config", "")), &cfg))
	require.NotContains(t, cfg.Providers, "gone-llm")

	do("POST", base+"/kremo/skills", `{"name":"gone-skill","description":"d","content":"c","scope":"project"}`)
	require.Contains(t, do("GET", base+"/skills", ""), "gone-skill")
	do("DELETE", base+"/kremo/skills/gone-skill", "")
	require.NotContains(t, do("GET", base+"/skills", ""), "gone-skill")
}
