package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/Altumptic/Kremo/internal/proto"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// TestReviewEndpoints covers what the desktop app's side panel reads: the
// changes, a diff and a file. It isolates HOME through t.Setenv, so it cannot
// run in parallel.
func TestReviewEndpoints(t *testing.T) {
	h := newRealCreateHarness(t)
	dir := t.TempDir()
	secret := filepath.Join(t.TempDir(), "secret.txt")
	require.NoError(t, os.WriteFile(secret, []byte("outside"), 0o600))
	require.NoError(t, os.WriteFile(filepath.Join(dir, "a.txt"), []byte("hello\n"), 0o644))

	ws := h.postWorkspace(t, proto.Workspace{Path: dir, DataDir: t.TempDir(), ClientID: uuid.NewString()})
	t.Cleanup(func() { _ = h.backend.ShutdownWorkspaces(context.Background()) })
	get := func(path string, out any) int {
		req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, h.httpSrv.URL+"/v1/workspaces/"+ws.ID+path, nil)
		require.NoError(t, err)
		rsp, err := http.DefaultClient.Do(req)
		require.NoError(t, err)
		defer rsp.Body.Close()
		data, err := io.ReadAll(rsp.Body)
		require.NoError(t, err)
		if rsp.StatusCode == http.StatusOK {
			require.NoError(t, json.Unmarshal(data, out))
		}
		return rsp.StatusCode
	}

	var changes proto.GitChanges
	require.Equal(t, http.StatusOK, get("/git/changes", &changes))
	require.False(t, changes.Repository)

	cmd := exec.CommandContext(t.Context(), "git", "init")
	cmd.Dir = dir
	require.NoError(t, cmd.Run())
	require.Equal(t, http.StatusOK, get("/git/changes", &changes))
	require.True(t, changes.Repository)
	require.Contains(t, changes.Files, proto.GitChange{Path: "a.txt", Status: "added", Added: 1})
	var diff proto.GitDiff
	require.Equal(t, http.StatusOK, get("/git/diff?path=a.txt", &diff))
	require.Contains(t, diff.Diff, "+hello")
	require.Equal(t, http.StatusNotFound, get("/git/diff?path=none.txt", &diff))

	var file proto.FileContent
	require.Equal(t, http.StatusOK, get("/files/content?path=a.txt", &file))
	require.Equal(t, proto.FileContent{Path: "a.txt", Content: "hello\n", Size: 6}, file)
	require.Equal(t, http.StatusNotFound, get("/files/content?path=none.txt", &file))
	for _, path := range []string{"", ".", "../a.txt", secret, `..\a.txt`} {
		require.NotEqual(t, http.StatusOK, get("/files/content?path="+url.QueryEscape(path), &file), path)
	}
	if os.Symlink(secret, filepath.Join(dir, "link.txt")) == nil {
		require.Equal(t, http.StatusBadRequest, get("/files/content?path=link.txt", &file))
	}
}
