package agent

import (
	"cmp"
	"context"
	"log/slog"
	"sync/atomic"

	"github.com/Altumptic/Iskro/internal/config"
)

// modelFollower keeps a call on the model its chat is on. The user may move a
// chat to another model while a prompt waits in the queue or a task is under
// way, and the work goes on with that model. A nil one never moves.
type modelFollower struct {
	// selection returns what the chat would run on now.
	selection func(ctx context.Context) (config.SelectedModel, error)
	// fill sets on a call all that depends on its model.
	fill func(ctx context.Context, call SessionAgentCall) (SessionAgentCall, error)
	// on is the selection that the call was last filled for.
	on config.SelectedModel
	// running is the model that the call is on, for whoever started it.
	running atomic.Pointer[Model]
}

// moved reports whether the chat is on another model than the call. A change
// of settings alone, like the effort, waits for the next message.
func (f *modelFollower) moved(ctx context.Context) bool {
	if f == nil {
		return false
	}
	now, err := f.selection(ctx)
	return err == nil && (now.Provider != f.on.Provider || now.Model != f.on.Model)
}

// apply returns the call as it runs on the model that its chat is on now.
func (f *modelFollower) apply(ctx context.Context, call SessionAgentCall) SessionAgentCall {
	if !f.moved(ctx) {
		return call
	}
	now, err := f.selection(ctx)
	if err != nil {
		return call
	}
	// Set even when it fails, or the turn would stop for it at every step.
	f.on = now
	next, err := f.fill(ctx, call)
	if err != nil {
		slog.Error("Could not move the turn to the chat's model", "session_id", call.SessionID,
			"provider", now.Provider, "model", now.Model, "error", err)
		return call
	}
	slog.Info("The chat was moved to another model", "session_id", call.SessionID,
		"from", call.Model.ModelCfg.Model, "to", next.Model.ModelCfg.Model)
	return next
}

// model returns the model that the call is on, or the given one.
func (f *modelFollower) model(started Model) Model {
	return *cmp.Or(f.running.Load(), &started)
}
