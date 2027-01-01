package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Altumptic/Kremo/internal/proto"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// The user's own commands and agents are files of the project that the API
// writes, lists and deletes.
func TestOwnCommandsAndAgents(t *testing.T) {
	h := newRealCreateHarness(t)
	t.Cleanup(func() { _ = h.backend.ShutdownWorkspaces(context.Background()) })
	call := func(method, path, body string) (int, string) {
		req, err := http.NewRequestWithContext(t.Context(), method, h.httpSrv.URL+path, strings.NewReader(body))
		require.NoError(t, err)
		rsp, err := http.DefaultClient.Do(req)
		require.NoError(t, err)
		defer rsp.Body.Close()
		data, err := io.ReadAll(rsp.Body)
		require.NoError(t, err)
		return rsp.StatusCode, string(data)
	}
	dir := t.TempDir()
	body, err := json.Marshal(proto.Workspace{Path: dir, DataDir: filepath.Join(dir, ".kremo"), ClientID: uuid.NewString()})
	require.NoError(t, err)
	_, created := call(http.MethodPost, "/v1/workspaces", string(body))
	var ws proto.Workspace
	require.NoError(t, json.Unmarshal([]byte(created), &ws))
	base := "/v1/workspaces/" + ws.ID

	code, answer := call(http.MethodPost, base+"/kremo/commands", `{"id":"project:notes","content":"Write notes for $VERSION"}`)
	require.Equal(t, http.StatusOK, code, answer)
	file := filepath.Join(dir, ".kremo", "commands", "notes.md")
	require.FileExists(t, file)
	_, answer = call(http.MethodGet, base+"/commands", "")
	require.Contains(t, answer, "project:notes")
	require.Contains(t, answer, "VERSION")
	for _, id := range []string{"project:../escape", "other:notes", "project:"} {
		code, _ = call(http.MethodPost, base+"/kremo/commands", `{"id":"`+id+`","content":"x"}`)
		require.Equal(t, http.StatusBadRequest, code, id)
	}
	code, _ = call(http.MethodDelete, base+"/kremo/commands/project:notes", "")
	require.Equal(t, http.StatusOK, code)
	require.NoFileExists(t, file)

	code, answer = call(http.MethodPost, base+"/kremo/agents", `{"name":"reviewer","description":"Reviews","access":"read","instructions":"Look for bugs","scope":"project"}`)
	require.Equal(t, http.StatusOK, code, answer)
	_, answer = call(http.MethodGet, base+"/kremo/agents", "")
	require.Contains(t, answer, `"name":"reviewer"`)
	_, answer = call(http.MethodGet, base+"/commands", "")
	require.Contains(t, answer, "agent:reviewer")
	code, _ = call(http.MethodPost, base+"/kremo/agents", `{"name":"../x","instructions":"x","scope":"project"}`)
	require.Equal(t, http.StatusBadRequest, code)
	code, _ = call(http.MethodDelete, base+"/kremo/agents/reviewer?scope=project", "")
	require.Equal(t, http.StatusOK, code)
	_, err = os.Stat(filepath.Join(dir, ".kremo", "agents", "reviewer.md"))
	require.ErrorIs(t, err, os.ErrNotExist)
	code, _ = call(http.MethodDelete, base+"/kremo/agents/reviewer?scope=project", "")
	require.Equal(t, http.StatusNotFound, code)
}
