package server

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Altumptic/Iskro/internal/backend"
	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/passcode"
	"github.com/Altumptic/Iskro/internal/proto"
	"github.com/Altumptic/Iskro/internal/vault"
)

// lockedRoutes are the mux patterns served while the screen is locked. None
// of them tells anything about the work. Leaving and stopping stay possible.
var lockedRoutes = map[string]bool{
	"GET /v1/health":                 true,
	"GET /v1/version":                true,
	"GET /v1/docs/":                  true,
	"GET /v1/docs/openapi.json":      true,
	"GET /v1/lock":                   true,
	"POST /v1/lock":                  true,
	"POST /v1/unlock":                true,
	"POST /v1/control":               true,
	"DELETE /v1/clients/{client_id}": true,
}

const lockedMessage = "Iskro is locked"

// screenLock hides the work from clients while the agents carry on.
type screenLock struct {
	mu     sync.Mutex
	locked bool
	// reads is cancelled when the screen locks, and with it every response
	// that is still being read, event streams above all.
	reads       context.Context
	cancelReads context.CancelFunc
}

func (l *screenLock) set(locked bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.locked = locked
	if locked && l.cancelReads != nil {
		l.cancelReads()
		l.cancelReads = nil
	}
}

// admit returns the context reads live in, or false while locked.
func (l *screenLock) admit() (context.Context, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.locked {
		return nil, false
	}
	if l.cancelReads == nil {
		l.reads, l.cancelReads = context.WithCancel(context.Background())
	}
	return l.reads, true
}

// lockHandler refuses everything but lockedRoutes while the screen is locked.
func (s *Server) lockHandler(mux *http.ServeMux) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, pattern := mux.Handler(r); lockedRoutes[pattern] {
			mux.ServeHTTP(w, r)
			return
		}
		reads, ok := s.lock.admit()
		if !ok {
			jsonError(w, http.StatusLocked, lockedMessage)
			return
		}
		if r.Method == http.MethodGet {
			ctx, cancel := context.WithCancel(r.Context())
			defer cancel()
			defer context.AfterFunc(reads, cancel)()
			r = r.WithContext(ctx)
		}
		mux.ServeHTTP(w, r)
	})
}

func (s *Server) lockState() (proto.LockState, error) {
	on, err := passcode.Enabled()
	if err != nil {
		return proto.LockState{}, err
	}
	_, open := s.lock.admit()
	state := proto.LockState{Enabled: on, Locked: !open}
	state.Busy, state.Waiting = s.backend.Activity()
	return state, nil
}

func (c *controllerV1) handleGetLock(w http.ResponseWriter, r *http.Request) {
	state, err := c.server.lockState()
	if err != nil {
		c.server.logError(r, "Failed to read the passcode file", "error", err)
		jsonError(w, http.StatusInternalServerError, err.Error())
		return
	}
	jsonEncode(w, state)
}

func (c *controllerV1) handlePostLock(w http.ResponseWriter, r *http.Request) {
	if on, err := passcode.Enabled(); err != nil || !on {
		jsonError(w, http.StatusConflict, vault.ErrNone.Error())
		return
	}
	c.server.lock.set(true)
	c.handleGetLock(w, r)
}

func (c *controllerV1) handlePostUnlock(w http.ResponseWriter, r *http.Request) {
	req, ok := decodeJSON[proto.UnlockRequest](c, w, r)
	if !ok {
		return
	}
	if err := passcode.Check(req.Passcode); err != nil && !errors.Is(err, vault.ErrNone) {
		passcodeError(w, err)
		return
	}
	c.server.lock.set(false)
	c.handleGetLock(w, r)
}

func (c *controllerV1) handlePostPasscode(w http.ResponseWriter, r *http.Request) {
	req, ok := decodeJSON[proto.PasscodeRequest](c, w, r)
	if !ok {
		return
	}
	// A client that leaves must not interrupt this halfway.
	ctx := context.WithoutCancel(r.Context())
	var skipped []string
	var err error
	if req.Next == "" {
		skipped, err = passcode.TurnOff(ctx, req.Current)
	} else {
		skipped, err = passcode.Set(ctx, req.Current, req.Next)
	}
	if err != nil {
		c.server.logError(r, "Failed to change the passcode", "error", err)
		passcodeError(w, err)
		return
	}
	if skipped == nil {
		skipped = []string{}
	}
	jsonEncode(w, proto.PasscodeResult{Skipped: skipped})
}

func passcodeError(w http.ResponseWriter, err error) {
	var wait *vault.WaitError
	switch {
	case errors.As(err, &wait):
		w.Header().Set("Retry-After", strconv.Itoa(int(wait.For/time.Second)+1))
		jsonError(w, http.StatusTooManyRequests, err.Error())
	case errors.Is(err, vault.ErrWrongPasscode):
		jsonError(w, http.StatusForbidden, err.Error())
	case errors.Is(err, vault.ErrPasscodeLength):
		jsonError(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, vault.ErrNone), errors.Is(err, vault.ErrExists):
		jsonError(w, http.StatusConflict, err.Error())
	default:
		jsonError(w, http.StatusInternalServerError, err.Error())
	}
}

// AwaitPasscode serves nothing but the lock at hostURL until a client brings
// the passcode, which a server needs before it can read its own config. It
// returns at once when there is nothing to unlock.
func AwaitPasscode(ctx context.Context, hostURL *url.URL, token string) error {
	on, err := passcode.Enabled()
	if err != nil || !on || vault.On() {
		return err
	}
	// The passcode from the environment, when a script starts the server.
	if vault.Ask != nil {
		if err := config.RequireVault(ctx); err == nil {
			return nil
		}
	}
	ln, _, err := listen(hostURL.Scheme, hostURL.Host)
	if err != nil {
		return err
	}
	unlocked := make(chan struct{})
	var once sync.Once
	s := &Server{token: strings.TrimSpace(token), logger: slog.Default()}
	c := &controllerV1{server: s}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/health", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	mux.HandleFunc("GET /v1/version", func(w http.ResponseWriter, _ *http.Request) {
		jsonEncode(w, (*backend.Backend)(nil).VersionInfo())
	})
	mux.HandleFunc("GET /v1/lock", func(w http.ResponseWriter, _ *http.Request) {
		jsonEncode(w, proto.LockState{Enabled: true, Locked: true, Sealed: true})
	})
	mux.HandleFunc("POST /v1/unlock", func(w http.ResponseWriter, r *http.Request) {
		req, ok := decodeJSON[proto.UnlockRequest](c, w, r)
		if !ok {
			return
		}
		var err error
		if req.Key != "" {
			err = vault.UseKey(config.VaultPath(), req.Key)
		} else {
			err = passcode.Unlock(req.Passcode)
		}
		if err != nil {
			passcodeError(w, err)
			return
		}
		jsonEncode(w, proto.LockState{Enabled: true})
		once.Do(func() { close(unlocked) })
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		jsonError(w, http.StatusLocked, lockedMessage)
	})
	var p http.Protocols
	p.SetHTTP1(true)
	p.SetUnencryptedHTTP2(true)
	srv := &http.Server{
		Protocols:         &p,
		Handler:           bodyLimitHandler(mux, s.recoverHandler(s.crossOriginHandler(s.authHandler(mux)))),
		ReadHeaderTimeout: readHeaderTimeout,
	}
	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(ln) }()
	defer func() {
		stop, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer cancel()
		if err := srv.Shutdown(stop); err != nil {
			_ = srv.Close()
		}
	}()
	select {
	case <-unlocked:
		return nil
	case err := <-failed:
		return err
	case <-ctx.Done():
		return ctx.Err()
	}
}
