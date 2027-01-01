package agent

import (
	"context"
	"errors"
	"testing"

	"charm.land/catwalk/v3/pkg/catwalk"
	"charm.land/fantasy"
	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Kremo/internal/activity"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/db"
	"github.com/Altumptic/Kremo/internal/session"
)

func orchestrate(c *coordinator, worker config.SelectedModel) {
	c.cfg.Config().Options.Orchestrator = true
	c.cfg.Config().Models[config.SelectedModelTypeWorker] = worker
}

// With the orchestrator on, a subagent runs on the worker model unless the
// call names another.
func TestOrchestratorRunsSubagentsOnTheWorker(t *testing.T) {
	t.Parallel()
	c, env := newOverrideTestCoordinator(t)
	parent, err := env.sessions.Create(t.Context(), "parent")
	require.NoError(t, err)

	agent, _, override, refusal := c.overrideDispatchAgent(t.Context(), accessRead, false, AgentDispatchParams{}, parent.ID)
	require.Empty(t, refusal)
	require.False(t, override)
	require.Nil(t, agent, "without the orchestrator the shared subagent is used")

	orchestrate(c, config.SelectedModel{Provider: "other", Model: "other-model"})
	agent, sel, override, refusal := c.overrideDispatchAgent(t.Context(), accessWrite, false, AgentDispatchParams{}, parent.ID)
	require.Empty(t, refusal)
	require.False(t, override, "the worker is not an override, so a resume follows the settings")
	require.Equal(t, "other-model", sel.Model)
	require.Equal(t, "other/other-model", modelDisplayName(agent.Model()))

	agent, _, override, refusal = c.overrideDispatchAgent(t.Context(), accessRead, false, AgentDispatchParams{Provider: "mock", Model: "mock-model"}, parent.ID)
	require.Empty(t, refusal)
	require.True(t, override)
	require.Equal(t, "mock/mock-model", modelDisplayName(agent.Model()))

	// A worker that is gone leaves the work on the chat's model.
	orchestrate(c, config.SelectedModel{Provider: "other", Model: "gone"})
	agent, _, _, refusal = c.overrideDispatchAgent(t.Context(), accessRead, false, AgentDispatchParams{}, parent.ID)
	require.Empty(t, refusal)
	require.Nil(t, agent)
}

// The chat's model learns how to hand work over only while that saves
// something, and only with the tools it has.
func TestOrchestratorPrompt(t *testing.T) {
	t.Parallel()
	c, _ := newOverrideTestCoordinator(t)
	agents := c.cfg.Config().Agents
	coder, plan, task := agents[config.AgentCoder], agents[config.AgentPlan], agents[config.AgentTask]
	before := c.promptKey(t.Context())
	require.Empty(t, c.orchestratorPrompt(coder, false))
	require.Empty(t, c.orchestratorPrompt(task, true))

	orchestrate(c, config.SelectedModel{Provider: "other", Model: "other-model"})
	require.NotEqual(t, before, c.promptKey(t.Context()), "turning it on rebuilds the prompt")

	headless := c.orchestratorPrompt(coder, false)
	require.Contains(t, headless, "other/other-model")
	require.Contains(t, headless, "Hand it to `agent` when")
	require.NotContains(t, headless, "agent_send")
	require.NotContains(t, headless, "<no value>")

	c.interactive = true
	text := c.orchestratorPrompt(coder, false)
	require.Contains(t, text, "Hand it to `agent_dispatch` when")
	require.Contains(t, text, "agent_send")
	require.Contains(t, text, "implementing a change")
	require.NotContains(t, c.orchestratorPrompt(plan, false), "implementing a change")
	require.Contains(t, c.orchestratorPrompt(task, true), "at most fifteen lines")

	coder.AllowedTools = []string{"view"}
	require.Empty(t, c.orchestratorPrompt(coder, false), "an agent that can't delegate is told nothing")
}

func TestWorkerFailureSendsTheWorkBack(t *testing.T) {
	t.Parallel()
	c, _ := newOverrideTestCoordinator(t)
	orchestrate(c, config.SelectedModel{Provider: "other", Model: "other-model"})
	worker := &mockSessionAgent{model: Model{ModelCfg: config.SelectedModel{Provider: "other", Model: "other-model"}}}
	brain := &mockSessionAgent{model: Model{ModelCfg: config.SelectedModel{Provider: "mock", Model: "mock-reasoner"}}}
	failed := errors.New("402 payment required")
	require.Contains(t, c.workerFailure(worker, failed), "other/other-model is not answering")
	require.Empty(t, c.workerFailure(brain, failed))
	require.Empty(t, c.workerFailure(worker, context.Canceled))
}

// A subagent's request is logged under its chat, with what it would have
// cost there.
func TestUsageRecorder(t *testing.T) {
	t.Parallel()
	c, env := newOverrideTestCoordinator(t)
	conn, err := db.Connect(t.Context(), t.TempDir())
	require.NoError(t, err)
	t.Cleanup(func() { conn.Close() })
	require.Nil(t, c.usageRecorder(false))
	c.activity = activity.NewService(conn)
	c.roots = new(session.Roots)

	parent, err := env.sessions.Create(t.Context(), "parent")
	require.NoError(t, err)
	child, err := env.sessions.CreateTaskSession(t.Context(), "child", parent.ID, "child")
	require.NoError(t, err)
	// The chat's model is the large one; give it a price.
	mock, _ := c.cfg.Config().Providers.Get("mock")
	for i := range mock.Models {
		if mock.Models[i].ID == "mock-reasoner" {
			mock.Models[i].Pricing = catwalk.Pricing{Input: 10, Output: 50}
		}
	}
	c.cfg.Config().Providers.Set("mock", mock)
	require.NoError(t, c.rebuildModels(t.Context()))

	usage := fantasy.Usage{InputTokens: 100_000, OutputTokens: 10_000, CacheReadTokens: 5}
	brain := Model{ModelCfg: config.SelectedModel{Provider: "mock", Model: "mock-reasoner"}}
	worker := Model{ModelCfg: config.SelectedModel{Provider: "other", Model: "other-model"}}
	c.usageRecorder(false)(brain, parent.ID, usage, 1.5, false)
	c.usageRecorder(true)(worker, child.ID, usage, 0.1, false)
	c.usageRecorder(false)(worker, parent.ID, usage, 0.01, true)

	chat, err := c.activity.Chat(t.Context(), parent.ID)
	require.NoError(t, err)
	require.Len(t, chat.Parts, 3)
	require.Equal(t, []activity.Kind{activity.KindChat, activity.KindHelper, activity.KindService},
		[]activity.Kind{chat.Parts[0].Kind, chat.Parts[1].Kind, chat.Parts[2].Kind})
	require.InDelta(t, 1.61, chat.Total.Cost, 1e-9)
	require.InDelta(t, 1.4, chat.Saved, 1e-9)
	require.EqualValues(t, 330_000, chat.Total.Tokens)
}
