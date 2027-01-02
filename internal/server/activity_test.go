package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/Altumptic/Iskro/internal/activity"
	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/proto"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// What the desktop app shows of the orchestrator and the activity calendar.
func TestOrchestratorAndActivity(t *testing.T) {
	h := newRealCreateHarness(t)
	do := func(method, path, body string, into any) int {
		req, err := http.NewRequestWithContext(t.Context(), method, h.httpSrv.URL+path, strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		rsp, err := http.DefaultClient.Do(req)
		require.NoError(t, err)
		defer rsp.Body.Close()
		data, err := io.ReadAll(rsp.Body)
		require.NoError(t, err)
		if into != nil {
			require.NoError(t, json.Unmarshal(data, into), string(data))
		}
		return rsp.StatusCode
	}
	body, err := json.Marshal(proto.Workspace{Path: t.TempDir(), ClientID: uuid.NewString()})
	require.NoError(t, err)
	var ws proto.Workspace
	do("POST", "/v1/workspaces", string(body), &ws)
	t.Cleanup(func() { _ = h.backend.ShutdownWorkspaces(context.Background()) })
	base := "/v1/workspaces/" + ws.ID

	var state config.Orchestrator
	require.Equal(t, http.StatusOK, do("GET", base+"/orchestrator", "", &state))
	require.False(t, state.Enabled)
	require.Less(t, do("POST", base+"/config/model", `{"scope":0,"model_type":"worker","model":{"provider":"gone","model":"m"}}`, nil), 300)
	require.Less(t, do("POST", base+"/config/set", `{"scope":0,"key":"options.orchestrator","value":true}`, nil), 300)
	require.Equal(t, http.StatusOK, do("GET", base+"/orchestrator", "", &state))
	require.True(t, state.Enabled)
	require.True(t, state.Chosen)
	require.Equal(t, "m", state.Worker.Model)
	require.Equal(t, config.OrchestratorUnavailable, state.Problem)

	var strata config.Strata
	require.Equal(t, http.StatusOK, do("GET", base+"/strata", "", &strata))
	require.Equal(t, config.StrataOff, strata.Level)
	require.Len(t, strata.Levels, len(config.StrataLevels))
	require.Equal(t, http.StatusOK, do("GET", base+"/strata?session_id=new", "", &strata), "a chat unknown so far is on the default")
	require.Equal(t, http.StatusNotFound, do("GET", "/v1/workspaces/gone/strata", "", nil))
	require.Equal(t, http.StatusBadRequest, do("POST", base+"/agent", `{"session_id":"s","prompt":"hi","strata":{"set":true,"level":"highest"}}`, nil))

	var chatInfo proto.Session
	require.Equal(t, http.StatusOK, do("POST", base+"/sessions", `{"title":"Chat"}`, &chatInfo))
	open, err := h.backend.GetWorkspace(ws.ID)
	require.NoError(t, err)
	require.NoError(t, open.Activity.Record(t.Context(), activity.Usage{
		SessionID: chatInfo.ID, Kind: activity.KindHelper, Provider: "p", Model: "m", Input: 100, Output: 20, Cost: 0.5, ChatCost: 2,
	}))
	for _, query := range []string{"", "?all=true&days=7"} {
		var report activity.Report
		require.Equal(t, http.StatusOK, do("GET", base+"/activity"+query, "", &report))
		require.Len(t, report.Days, 1)
		require.EqualValues(t, 120, report.Total.Tokens)
		require.InDelta(t, 1.5, report.Saved, 1e-9)
	}
	var past activity.Report
	require.Equal(t, http.StatusOK, do("GET", base+"/activity?days=366&until=2024-12-31", "", &past))
	require.Equal(t, "2024-01-01", past.From)
	require.Empty(t, past.Days)
	require.Equal(t, 1, past.Ever.Days)
	var chat activity.Chat
	require.Equal(t, http.StatusOK, do("GET", base+"/sessions/"+chatInfo.ID+"/usage", "", &chat))
	require.InDelta(t, 1.5, chat.Saved, 1e-9)
	require.Equal(t, http.StatusNotFound, do("GET", base+"/sessions/gone/usage", "", nil))
	for _, query := range []string{"?days=0", "?days=x", "?days=99999", "?all=maybe", "?until=soon"} {
		require.Equal(t, http.StatusBadRequest, do("GET", base+"/activity"+query, "", nil), query)
	}
	require.Equal(t, http.StatusNotFound, do("GET", "/v1/workspaces/gone/activity", "", nil))
}
