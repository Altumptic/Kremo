package backend

import (
	"context"

	"github.com/Altumptic/Kremo/internal/activity"
	"github.com/Altumptic/Kremo/internal/config"
)

// UsageByDay adds up what was used in a workspace's project, or in every
// project, over the last days.
func (b *Backend) UsageByDay(ctx context.Context, workspaceID string, all bool, days int) (activity.Report, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return activity.Report{}, err
	}
	return ws.ActivityReport(ctx, all, days)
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
// on in a workspace.
func (b *Backend) Strata(workspaceID string) (config.Strata, error) {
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
	}
	return cfg.Strata(chat), nil
}
