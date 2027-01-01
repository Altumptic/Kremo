package runreport

import (
	"bytes"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Kremo/internal/message"
)

func run(t *testing.T, format string, runErr error) []map[string]any {
	t.Helper()
	var out bytes.Buffer
	r, err := New(&out, format)
	require.NoError(t, err)

	text := func(id string, role message.MessageRole, parts ...message.ContentPart) message.Message {
		return message.Message{ID: id, SessionID: "s", Role: role, Provider: "p", Model: "m", Parts: parts}
	}
	old := text("old", message.Assistant, message.TextContent{Text: "before"}, message.Finish{})
	require.NoError(t, r.Start(Session{ID: "s", Cost: 1}, []message.Message{old}))

	half := text("1", message.Assistant, message.TextContent{Text: "Look"})
	require.NoError(t, r.Observe(half))
	call := text("1", message.Assistant, message.TextContent{Text: "Looking <here>"},
		message.ToolCall{ID: "c", Name: "view", Input: `{"path":"a"}`, Finished: true})
	require.NoError(t, r.Observe(call))
	require.NoError(t, r.Observe(call), "an update brings nothing new")
	other := text("x", message.Assistant, message.TextContent{Text: "subagent"}, message.Finish{})
	other.SessionID = "child"
	require.NoError(t, r.Observe(other))

	reply := text("2", message.Tool, message.ToolResult{ToolCallID: "c", Name: "view", Content: "body"})
	answer := text("3", message.Assistant, message.TextContent{Text: "Готово\n"}, message.Finish{})
	require.NoError(t, r.Finish(Session{ID: "s", Cost: 1.5, ContextTokens: 7}, []message.Message{old, call, reply, answer}, runErr))

	var lines []map[string]any
	for line := range strings.Lines(out.String()) {
		var got map[string]any
		require.NoError(t, json.Unmarshal([]byte(line), &got))
		lines = append(lines, got)
	}
	return lines
}

func TestStream(t *testing.T) {
	t.Parallel()
	lines := run(t, FormatStream, nil)
	var types []any
	for _, line := range lines {
		types = append(types, line["type"])
	}
	require.Equal(t, []any{"start", "text", "tool_call", "tool_result", "text", "result"}, types)
	require.Equal(t, "Looking <here>", lines[1]["text"])
	require.Equal(t, map[string]any{"path": "a"}, lines[2]["input"])
	require.Equal(t, "body", lines[3]["output"])
}

func TestJSONIsOneObject(t *testing.T) {
	t.Parallel()
	lines := run(t, FormatJSON, nil)
	require.Len(t, lines, 1)
	got := lines[0]
	require.Equal(t, "Готово", got["result"])
	require.Equal(t, false, got["is_error"])
	require.Equal(t, 0.5, got["cost_usd"], "only what this run cost")
	require.Equal(t, 1.0, got["tool_calls"])
	require.Equal(t, 7.0, got["context_tokens"])
	require.Equal(t, "p", got["provider"])
}

func TestFailedRun(t *testing.T) {
	t.Parallel()
	got := run(t, FormatJSON, errors.New("no money"))[0]
	require.Equal(t, true, got["is_error"])
	require.Equal(t, "no money", got["error"])
}

func TestFormats(t *testing.T) {
	t.Parallel()
	r, err := New(nil, FormatText)
	require.NoError(t, err)
	require.Nil(t, r)
	_, err = New(nil, "xml")
	require.ErrorContains(t, err, "stream-json")
}
