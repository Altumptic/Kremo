package agent

import (
	"context"
	"log/slog"
	"time"

	"charm.land/fantasy"

	"github.com/Altumptic/Kremo/internal/activity"
)

// usageTimeout bounds writing one entry of the usage log, so a locked
// database can't hold a turn for long.
const usageTimeout = 5 * time.Second

// activityOff reports whether the user does not want a log.
func (c *coordinator) activityOff() bool {
	return c.cfg != nil && c.cfg.Config() != nil && c.cfg.Config().Options != nil && c.cfg.Config().Options.DisableActivity
}

// usageRecorder returns what logs the requests of a main agent or a subagent,
// or nil without a log.
func (c *coordinator) usageRecorder(isSubAgent bool) func(Model, string, fantasy.Usage, float64, bool) {
	if c.activity == nil {
		return nil
	}
	return func(model Model, sessionID string, usage fantasy.Usage, cost float64, service bool) {
		if c.activityOff() {
			return
		}
		// A request was paid for even when its turn was cancelled.
		ctx, cancel := context.WithTimeout(context.Background(), usageTimeout)
		defer cancel()
		root, err := c.roots.Resolve(ctx, c.sessions, sessionID)
		if err != nil {
			slog.Warn("Failed to find the chat of a request", "session_id", sessionID, "error", err)
		}
		entry := activity.Usage{
			SessionID:  root,
			Kind:       activity.KindChat,
			Provider:   model.ModelCfg.Provider,
			Model:      model.ModelCfg.Model,
			Input:      usage.InputTokens,
			Output:     usage.OutputTokens,
			CacheRead:  usage.CacheReadTokens,
			CacheWrite: usage.CacheCreationTokens,
			Cost:       cost,
			ChatCost:   cost,
		}
		switch {
		case service:
			entry.Kind = activity.KindService
		case isSubAgent:
			entry.Kind = activity.KindHelper
			// On a flat rate the chat's model has no price to compare to.
			if chat, err := c.SessionModel(ctx, root); err == nil && !chat.FlatRate {
				if full := usageCost(chat.CatwalkCfg.Pricing, usage); full > 0 {
					entry.ChatCost = full
				}
			}
		}
		if err := c.activity.Record(ctx, entry); err != nil {
			slog.Error("Failed to log what a request used", "session_id", sessionID, "error", err)
		}
	}
}
