package mcp

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

// A start that finished is finished, however long ago the budget ran out.
func TestInitGate_FinishedAfterBudget(t *testing.T) {
	t.Parallel()
	g := newInitGate()
	g.Arm()
	g.Done()
	ended, cancel := context.WithCancel(t.Context())
	cancel()
	for range 100 {
		require.NoError(t, g.Wait(ended))
	}
}
