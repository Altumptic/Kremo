package server

import (
	"bufio"
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/proto"
	"github.com/Altumptic/Iskro/internal/vault"
	"github.com/stretchr/testify/require"
)

func lockedHome(t *testing.T) {
	t.Helper()
	t.Setenv("ISKRO_GLOBAL_DATA", filepath.Join(t.TempDir(), "data"))
	vault.Reset()
	t.Cleanup(vault.Reset)
}

func call(t *testing.T, base, method, path, body string) (int, proto.LockState) {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), method, base+path, strings.NewReader(body))
	require.NoError(t, err)
	rsp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer rsp.Body.Close()
	var state proto.LockState
	_ = json.NewDecoder(rsp.Body).Decode(&state)
	return rsp.StatusCode, state
}

func TestScreenLock(t *testing.T) {
	lockedHome(t)
	s := NewServer(nil, "tcp", "127.0.0.1:0")
	mux := http.NewServeMux()
	ended := make(chan struct{})
	mux.HandleFunc("GET /v1/stream", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("hello\n"))
		w.(http.Flusher).Flush()
		<-r.Context().Done()
		close(ended)
	})
	streams := httptest.NewServer(s.lockHandler(mux))
	defer streams.Close()
	ts := httptest.NewServer(s.Handler())
	defer ts.Close()

	code, state := call(t, ts.URL, "GET", "/v1/lock", "")
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, proto.LockState{}, state)
	code, _ = call(t, ts.URL, "POST", "/v1/lock", "")
	require.Equal(t, http.StatusConflict, code, "nothing to unlock with")

	code, _ = call(t, ts.URL, "POST", "/v1/passcode", `{"next":"12"}`)
	require.Equal(t, http.StatusBadRequest, code)
	code, _ = call(t, ts.URL, "POST", "/v1/passcode", `{"next":"1234"}`)
	require.Equal(t, http.StatusOK, code)

	req, err := http.NewRequestWithContext(t.Context(), "GET", streams.URL+"/v1/stream", nil)
	require.NoError(t, err)
	rsp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer rsp.Body.Close()
	_, err = bufio.NewReader(rsp.Body).ReadString('\n')
	require.NoError(t, err)

	code, state = call(t, ts.URL, "POST", "/v1/lock", "")
	require.Equal(t, http.StatusOK, code)
	require.True(t, state.Enabled && state.Locked)
	select {
	case <-ended:
	case <-time.After(5 * time.Second):
		t.Fatal("the stream outlived the lock")
	}
	for _, path := range []string{"/v1/workspaces", "/v1/projects", "/v1/workspaces/x/events"} {
		code, _ = call(t, ts.URL, "GET", path, "")
		require.Equal(t, http.StatusLocked, code, path)
	}
	code, _ = call(t, ts.URL, "POST", "/v1/passcode", `{"current":"1234"}`)
	require.Equal(t, http.StatusLocked, code)
	code, _ = call(t, ts.URL, "GET", "/v1/health", "")
	require.Equal(t, http.StatusOK, code)

	for range 3 {
		code, _ = call(t, ts.URL, "POST", "/v1/unlock", `{"passcode":"nope"}`)
		require.Equal(t, http.StatusForbidden, code)
	}
	code, _ = call(t, ts.URL, "POST", "/v1/unlock", `{"passcode":"1234"}`)
	require.Equal(t, http.StatusTooManyRequests, code)
	time.Sleep(2100 * time.Millisecond)
	code, state = call(t, ts.URL, "POST", "/v1/unlock", `{"passcode":"1234"}`)
	require.Equal(t, http.StatusOK, code)
	require.False(t, state.Locked)
	code, _ = call(t, ts.URL, "GET", "/v1/workspaces", "")
	require.Equal(t, http.StatusOK, code)
}

func TestServerWaitsForThePasscode(t *testing.T) {
	lockedHome(t)
	require.NoError(t, AwaitPasscode(t.Context(), &url.URL{}, ""), "no passcode, no wait")
	require.NoError(t, vault.Create(config.VaultPath(), "1234"))
	key, _ := vault.Key()
	vault.Reset()

	probe, err := net.Listen("tcp", "127.0.0.1:0") //nolint:noctx
	require.NoError(t, err)
	host := &url.URL{Scheme: "tcp", Host: probe.Addr().String()}
	require.NoError(t, probe.Close())
	for name, body := range map[string]string{"passcode": `{"passcode":"1234"}`, "key": `{"key":"` + key + `"}`} {
		t.Run(name, func(t *testing.T) {
			vault.Reset()
			ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
			defer cancel()
			done := make(chan error, 1)
			go func() { done <- AwaitPasscode(ctx, host, "") }()
			base := "http://" + host.Host
			require.Eventually(t, func() bool {
				c, err := net.Dial("tcp", host.Host) //nolint:noctx
				if err == nil {
					c.Close()
				}
				return err == nil
			}, 5*time.Second, 10*time.Millisecond)

			_, state := call(t, base, "GET", "/v1/lock", "")
			require.True(t, state.Sealed && state.Locked)
			code, _ := call(t, base, "GET", "/v1/workspaces", "")
			require.Equal(t, http.StatusLocked, code)
			code, _ = call(t, base, "POST", "/v1/unlock", `{"passcode":"nope"}`)
			require.Equal(t, http.StatusForbidden, code)
			code, _ = call(t, base, "POST", "/v1/unlock", body)
			require.Equal(t, http.StatusOK, code)
			require.NoError(t, <-done)
			require.True(t, vault.On())
		})
	}
}
