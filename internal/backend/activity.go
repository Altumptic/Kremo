package backend

import (
	"context"
	"time"

	"github.com/Altumptic/Iskro/internal/activity"
	"github.com/Altumptic/Iskro/internal/config"
)

// UsageByDay adds up what was used in a workspace's project, or in every
// project, over some days that end with until.
func (b *Backend) UsageByDay(ctx context.Context, workspaceID string, all bool, days int, until time.Time) (activity.Report, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return activity.Report{}, err
	}
	return ws.ActivityReport(ctx, all, days, until)
}

// ChatUsage adds up what a chat and its subagents used.
func (b *Backend) ChatUsage(ctx context.Context, workspaceID, sessionID string) (activity.Chat, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return activity.Chat{}, err
	}
	if _, err := ws.Sessions.Get(ctx, sessionID); err != nil {
		return activity.Chat{}, err
	}
	return ws.App.Activity.Chat(ctx, sessionID)
}

// Orchestrator tells how work is split between a workspace's models.
func (b *Backend) Orchestrator(workspaceID string) (config.Orchestrator, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return config.Orchestrator{}, err
	}
	return ws.Cfg.Config().Orchestrator(), nil
}

// Strata tells which level messages run at, and what every level would run
// on in a chat of a workspace, or in a new one without a session ID.
func (b *Backend) Strata(ctx context.Context, workspaceID, sessionID string) (config.Strata, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return config.Strata{}, err
	}
	cfg := ws.Cfg.Config()
	chat := cfg.Models[config.SelectedModelTypeLarge]
	if coord := ws.Coordinator(); coord != nil {
		if m := coord.Model().ModelCfg; m.Model != "" {
			chat = m
		}
		if sessionID != "" {
			if m, err := coord.SessionModel(ctx, sessionID); err == nil {
				chat = m.ModelCfg
			}
		}
	}
	return cfg.Strata(chat), nil
}
