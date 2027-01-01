package agent

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/history"
	"github.com/Altumptic/Kremo/internal/message"
	"github.com/Altumptic/Kremo/internal/session"
	"github.com/Altumptic/Kremo/internal/undo"
	"github.com/stretchr/testify/require"
)

// undoRig is a chat in which the agent can "edit" files.
type undoRig struct {
	t    *testing.T
	env  fakeEnv
	c    *coordinator
	sess session.Session
}

func newUndoRig(t *testing.T) *undoRig {
	env := testEnv(t)
	var err error
	env.workingDir, err = filepath.Abs(env.workingDir)
	require.NoError(t, err)
	sess, err := env.sessions.Create(t.Context(), "test")
	require.NoError(t, err)
	c := newTestCoordinator(t, env, "test", config.ProviderConfig{})
	c.history, c.ledger = env.history, env.ledger
	c.mainAgent = testSessionAgent(env, &recordingModel{text: "ok"}, nil, "")
	return &undoRig{t: t, env: env, c: c, sess: sess}
}

func (r *undoRig) say(role message.MessageRole, text string) message.Message {
	r.t.Helper()
	msg, err := r.env.messages.Create(r.t.Context(), r.sess.ID, message.CreateMessageParams{
		Role: role, Parts: []message.ContentPart{message.TextContent{Text: text}},
	})
	require.NoError(r.t, err)
	return msg
}

func (r *undoRig) path(name string) string { return filepath.Join(r.env.workingDir, name) }

func (r *undoRig) write(name, content string) {
	r.t.Helper()
	require.NoError(r.t, os.WriteFile(r.path(name), []byte(content), 0o644))
}

// edit writes a file the way the edit tools do. A nil before means there was none.
func (r *undoRig) edit(sessionID, name string, before []byte, after string) {
	r.t.Helper()
	r.write(name, after)
	require.NoError(r.t, r.env.history.RecordEdit(r.t.Context(), sessionID, history.Edit{
		Path: r.path(name), Before: before, After: []byte(after),
	}))
}

func (r *undoRig) read(name string) string {
	r.t.Helper()
	content, err := os.ReadFile(r.path(name))
	require.NoError(r.t, err)
	return string(content)
}

func (r *undoRig) texts() []string {
	r.t.Helper()
	msgs, err := r.env.messages.List(r.t.Context(), r.sess.ID)
	require.NoError(r.t, err)
	var out []string
	for _, m := range msgs {
		out = append(out, m.Content().Text)
	}
	return out
}

func TestUndoTakesBackTheLatestStep(t *testing.T) {
	r := newUndoRig(t)
	r.say(message.User, "first")
	r.edit(r.sess.ID, "a.txt", []byte("one\r\n"), "two\r\n")
	r.say(message.Assistant, "done")
	r.say(message.User, "second")
	r.edit(r.sess.ID, "a.txt", []byte("two\r\n"), "three\r\n")
	r.edit(r.sess.ID, "a.txt", []byte("three\r\n"), "four\r\n")
	r.edit(r.sess.ID, "new.txt", nil, "fresh")
	_, err := r.env.history.Create(t.Context(), r.sess.ID, r.path("new.txt"), "")
	require.NoError(t, err)
	_, err = r.env.history.CreateVersion(t.Context(), r.sess.ID, r.path("new.txt"), "fresh")
	require.NoError(t, err)
	r.say(message.Assistant, "done again")

	preview, err := r.c.UndoPreview(t.Context(), r.sess.ID, "")
	require.NoError(t, err)
	require.Equal(t, "second", preview.Prompt)
	require.Equal(t, []undo.File{
		{Path: "a.txt", Additions: 1, Removals: 1},
		{Path: "new.txt", Removed: true, Removals: 1},
	}, preview.Files)

	result, err := r.c.Undo(t.Context(), r.sess.ID, undo.Request{Files: true, Chat: true})
	require.NoError(t, err)
	require.Equal(t, undo.Result{Prompt: "second", Restored: []string{"a.txt", "new.txt"}, Kept: []string{}}, result)
	listed, err := r.env.history.GetByPathAndSession(t.Context(), r.path("new.txt"), r.sess.ID)
	require.NoError(t, err)
	require.Empty(t, listed.Content, "the file is not listed as changed any more")
	require.Equal(t, "two\r\n", r.read("a.txt"), "only the latest step goes, to the byte")
	require.NoFileExists(t, r.path("new.txt"))
	require.Equal(t, []string{"first", "done"}, r.texts())

	// The step before it can go the same way.
	_, err = r.c.Undo(t.Context(), r.sess.ID, undo.Request{Files: true, Chat: true})
	require.NoError(t, err)
	require.Equal(t, "one\r\n", r.read("a.txt"))
	require.Empty(t, r.texts())
	_, err = r.c.Undo(t.Context(), r.sess.ID, undo.Request{Files: true, Chat: true})
	require.ErrorIs(t, err, undo.ErrNothing)
}

func TestUndoFromAnEarlierMessageTakesAllSteps(t *testing.T) {
	r := newUndoRig(t)
	first := r.say(message.User, "first")
	r.edit(r.sess.ID, "a.txt", []byte("one"), "two")
	r.say(message.User, "second")
	r.edit(r.sess.ID, "a.txt", []byte("two"), "three")

	_, err := r.c.Undo(t.Context(), r.sess.ID, undo.Request{MessageID: first.ID, Files: true})
	require.NoError(t, err)
	require.Equal(t, "one", r.read("a.txt"))
	require.Equal(t, []string{"first", "second"}, r.texts(), "the chat stays unless asked")
}

func TestUndoLeavesFilesSomebodyChanged(t *testing.T) {
	r := newUndoRig(t)
	r.say(message.User, "first")
	r.say(message.Assistant, "hello")
	r.say(message.User, "second")
	r.edit(r.sess.ID, "a.txt", []byte("one"), "two")
	r.write("a.txt", "mine")

	preview, err := r.c.UndoPreview(t.Context(), r.sess.ID, "")
	require.NoError(t, err)
	require.True(t, preview.Files[0].Changed)

	result, err := r.c.Undo(t.Context(), r.sess.ID, undo.Request{Files: true, Chat: true})
	require.NoError(t, err)
	require.Equal(t, []string{"a.txt"}, result.Kept)
	require.Equal(t, "mine", r.read("a.txt"))

	// Its message is gone, but the edit still can be undone with the one before.
	_, err = r.c.Undo(t.Context(), r.sess.ID, undo.Request{Files: true, Overwrite: true})
	require.NoError(t, err)
	require.Equal(t, "one", r.read("a.txt"))
}

func TestUndoIncludesSubagents(t *testing.T) {
	r := newUndoRig(t)
	r.say(message.User, "delegate")
	child, err := r.env.sessions.CreateTaskSession(t.Context(), "call", r.sess.ID, "task")
	require.NoError(t, err)
	_, err = r.env.messages.Create(t.Context(), child.ID, message.CreateMessageParams{
		Role: message.User, Parts: []message.ContentPart{message.TextContent{Text: "subtask"}},
	})
	require.NoError(t, err)
	r.edit(child.ID, "a.txt", []byte("one"), "two")

	_, err = r.c.Undo(t.Context(), r.sess.ID, undo.Request{Files: true})
	require.NoError(t, err)
	require.Equal(t, "one", r.read("a.txt"))
}

func TestUndoOfACompactedPart(t *testing.T) {
	r := newUndoRig(t)
	first := r.say(message.User, "first")
	r.edit(r.sess.ID, "a.txt", []byte("one"), "two")
	summary, err := r.env.messages.Create(t.Context(), r.sess.ID, message.CreateMessageParams{
		Role: message.Assistant, IsSummaryMessage: true,
		Parts: []message.ContentPart{message.TextContent{Text: "summary"}},
	})
	require.NoError(t, err)
	r.sess.SummaryMessageID = summary.ID
	_, err = r.env.sessions.SaveCheckpoint(t.Context(), r.sess)
	require.NoError(t, err)
	r.say(message.User, "second")

	_, err = r.c.Undo(t.Context(), r.sess.ID, undo.Request{MessageID: first.ID, Files: true, Chat: true})
	require.ErrorIs(t, err, undo.ErrCompacted)
	require.Equal(t, "two", r.read("a.txt"), "a refused undo changes nothing")

	_, err = r.c.Undo(t.Context(), r.sess.ID, undo.Request{Chat: true})
	require.NoError(t, err, "what came after the summary can go")
	require.Equal(t, []string{"first", "summary"}, r.texts())
}
