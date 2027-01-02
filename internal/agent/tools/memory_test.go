package tools

import (
	"encoding/json"
	"testing"

	"charm.land/fantasy"
	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Kremo/internal/memory"
	"github.com/Altumptic/Kremo/internal/permission"
	"github.com/Altumptic/Kremo/internal/pubsub"
)

func TestMemoryTool(t *testing.T) {
	t.Setenv("KREMO_GLOBAL_DATA", t.TempDir())
	dir := t.TempDir()
	tool := NewMemoryTool(&mockBashPermissionService{Broker: pubsub.NewBroker[permission.PermissionRequest]()}, dir, dir)
	call := func(params MemoryParams) fantasy.ToolResponse {
		input, err := json.Marshal(params)
		require.NoError(t, err)
		resp, err := tool.Run(t.Context(), fantasy.ToolCall{ID: "1", Name: MemoryToolName, Input: string(input)})
		require.NoError(t, err)
		return resp
	}

	require.False(t, call(MemoryParams{Action: "save", Note: "Run task test"}).IsError)
	require.False(t, call(MemoryParams{Action: "save", Note: "Likes short answers", Scope: "user"}).IsError)
	notes, err := memory.Load(dir)
	require.NoError(t, err)
	require.Equal(t, memory.Notes{User: []string{"Likes short answers"}, Project: []string{"Run task test"}}, notes)

	require.True(t, call(MemoryParams{Action: "read"}).IsError)
	require.True(t, call(MemoryParams{Action: "save", Note: "x", Scope: "team"}).IsError)
	require.True(t, call(MemoryParams{Action: "save", Note: "The key is ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"}).IsError)
	require.True(t, call(MemoryParams{Action: "forget", Note: "nothing like it"}).IsError)
	require.False(t, call(MemoryParams{Action: "forget", Note: "Run task test"}).IsError)
	notes, err = memory.Load(dir)
	require.NoError(t, err)
	require.Empty(t, notes.Project)
}
