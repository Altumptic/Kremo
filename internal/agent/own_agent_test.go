package agent

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/subagents"
)

// An agent's file decides what it may do, except that under a planning agent
// it only reads.
func TestOwnAgent(t *testing.T) {
	env := testEnv(t)
	c := newTestCoordinator(t, env, "test", config.ProviderConfig{})
	c.cfg.Config().Options.DataDirectory = t.TempDir()
	require.NoError(t, subagents.Save(c.cfg.Config(), subagents.Agent{
		Name: "fixer", Access: accessWrite, Model: "other/big/model", Instructions: "Fix it.", Scope: "project",
	}))

	call, refusal := c.ownAgent("fixer", accessRead, "the cart", false)
	require.Empty(t, refusal)
	require.Equal(t, accessWrite, call.access)
	require.Equal(t, "other", call.provider)
	require.Equal(t, "big/model", call.model)
	require.Contains(t, call.brief, "Fix it.")
	require.Contains(t, call.brief, "the cart")

	call, _ = c.ownAgent("fixer", accessWrite, "the cart", true)
	require.Equal(t, accessRead, call.access)

	_, refusal = c.ownAgent("nobody", "", "the cart", false)
	require.Contains(t, refusal, "agent not found")

	call, refusal = c.ownAgent("", accessWrite, "the cart", false)
	require.Empty(t, refusal)
	require.Equal(t, ownAgentCall{access: accessWrite, brief: "the cart"}, call)
}
