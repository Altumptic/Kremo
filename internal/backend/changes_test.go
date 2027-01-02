package backend

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Iskro/internal/agent/tools"
	"github.com/Altumptic/Iskro/internal/history"
	"github.com/Altumptic/Iskro/internal/message"
	"github.com/Altumptic/Iskro/internal/proto"
)

func TestSessionChanges(t *testing.T) {
	b, ws := newProviderWorkspace(t, "http://127.0.0.1:1")
	attachViewer(t, b, ws)
	chat, err := b.CreateSession(t.Context(), ws.ID, "chat")
	require.NoError(t, err)
	say := func(role message.MessageRole, parts ...message.ContentPart) {
		t.Helper()
		_, err := ws.Messages.Create(t.Context(), chat.ID, message.CreateMessageParams{Role: role, Parts: parts})
		require.NoError(t, err)
	}
	say(message.User, message.TextContent{Text: "go"})
	edit := func(name string, before []byte, after string) {
		t.Helper()
		path := filepath.Join(ws.Path, name)
		require.NoError(t, os.WriteFile(path, []byte(after), 0o644))
		require.NoError(t, ws.History.RecordEdit(t.Context(), chat.ID, history.Edit{Path: path, Before: before, After: []byte(after)}))
	}
	empty, err := b.SessionChanges(t.Context(), ws.ID, chat.ID)
	require.NoError(t, err)
	require.Equal(t, proto.GitChanges{Files: []proto.GitChange{}}, empty)

	edit("old.txt", []byte("one\ntwo\n"), "one\nthree\n")
	edit("old.txt", []byte("one\nthree\n"), "one\nthree\nfour\n")
	edit("new.txt", nil, "hello\n")
	edit("same.txt", []byte("a"), "b")
	edit("same.txt", []byte("b"), "a")
	edit("gone.txt", []byte("bye\n"), "")
	require.NoError(t, os.Remove(filepath.Join(ws.Path, "gone.txt")))

	// A command that writes files, one of which was there long before.
	picture, early := filepath.Join(ws.Path, "my picture.png"), filepath.Join(ws.Path, "early.txt")
	require.NoError(t, os.WriteFile(picture, []byte{0, 1}, 0o644))
	require.NoError(t, os.WriteFile(early, nil, 0o644))
	require.NoError(t, os.Chtimes(early, time.Now(), time.Now().Add(-time.Hour)))
	input, err := json.Marshal(tools.BashParams{Command: `draw "my picture.png" early.txt old.txt //server/share/x.png`})
	require.NoError(t, err)
	say(message.Assistant, message.ToolCall{ID: "1", Name: tools.BashToolName, Input: string(input), Finished: true})
	say(message.Tool, message.ToolResult{ToolCallID: "1", Name: tools.BashToolName, Content: "done", FinishedAtMs: time.Now().UnixMilli()})

	got, err := b.SessionChanges(t.Context(), ws.ID, chat.ID)
	require.NoError(t, err)
	require.Equal(t, []proto.GitChange{
		{Path: "old.txt", Status: "modified", Added: 2, Removed: 1},
		{Path: "new.txt", Status: "added", Added: 1},
		{Path: "gone.txt", Status: "deleted", Removed: 1},
		{Path: "my picture.png", Status: "written", Binary: true},
	}, got.Files)

	diff, err := b.SessionDiff(t.Context(), ws.ID, chat.ID, "old.txt")
	require.NoError(t, err)
	require.Contains(t, diff.Diff, "-two")
	require.Contains(t, diff.Diff, "+four")
	_, err = b.SessionDiff(t.Context(), ws.ID, chat.ID, "same.txt")
	require.ErrorIs(t, err, ErrNoChange)
	_, err = b.SessionChanges(t.Context(), ws.ID, "gone")
	require.Error(t, err)
}

func TestAbsolute(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	require.Equal(t, filepath.Join(dir, "a.png"), absolute("'a.png'", dir))
	require.Equal(t, filepath.Join(dir, "a.png"), absolute(filepath.Join(dir, "a.png")+".", "elsewhere"))
	for _, share := range []string{"//server/share/a.png", `\\\\server\\share`, `\\server\share\a.png`} {
		require.Empty(t, absolute(share, dir), share)
	}
}
