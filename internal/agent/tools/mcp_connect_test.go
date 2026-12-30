package tools

import (
	"testing"

	"charm.land/fantasy"
	"github.com/stretchr/testify/require"
)

func TestMCPConnectSchemaAndListing(t *testing.T) {
	t.Parallel()

	tool := NewMCPConnectTool(nil, nil, nil)
	info := tool.Info()
	require.Equal(t, MCPConnectToolName, info.Name)
	require.Empty(t, info.Required, "all parameters must be optional so no-arg listing works")

	resp, err := tool.Run(t.Context(), fantasy.ToolCall{ID: "call-1", Name: MCPConnectToolName, Input: "{}"})
	require.NoError(t, err)
	require.False(t, resp.IsError)
	require.Contains(t, resp.Content, "blood-browser")
	require.Contains(t, resp.Content, "caido")
	require.Contains(t, resp.Content, "playwright")
}
