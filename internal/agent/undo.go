package agent

import (
	"context"
	"fmt"
	"log/slog"
	"path/filepath"
	"slices"
	"strings"

	"github.com/Altumptic/Iskro/internal/compaction"
	"github.com/Altumptic/Iskro/internal/history"
	"github.com/Altumptic/Iskro/internal/message"
	"github.com/Altumptic/Iskro/internal/session"
	"github.com/Altumptic/Iskro/internal/undo"
)

// undoScope is the part of a chat that undoing takes back.
type undoScope struct {
	session session.Session
	// before is the chat up to the message, and from the rest of it.
	before, from []message.Message
	changes      []undo.Change
	// compacted is set when a summary already stands for the message.
	compacted bool
}

func (s undoScope) target() message.Message { return s.from[0] }

// undoScope finds what to take back since a message of the user, the latest
// one when messageID is empty.
func (c *coordinator) undoScope(ctx context.Context, sessionID, messageID string) (undoScope, error) {
	sess, err := c.sessions.Get(ctx, sessionID)
	if err != nil {
		return undoScope{}, err
	}
	msgs, err := c.messages.List(ctx, sessionID)
	if err != nil {
		return undoScope{}, fmt.Errorf("failed to list messages: %w", err)
	}
	at := -1
	for i, msg := range slices.Backward(msgs) {
		if msg.Role != message.User || (messageID != "" && msg.ID != messageID) {
			continue
		}
		// Left to choose, take what the user wrote and not what Iskro did.
		if messageID != "" || (msg.IsPrompt() && !msg.Content().Hidden) {
			at = i
			break
		}
	}
	if at < 0 {
		return undoScope{}, undo.ErrNothing
	}
	scope := undoScope{session: sess, before: msgs[:at], from: msgs[at:]}
	scope.compacted = slices.ContainsFunc(scope.from, func(m message.Message) bool {
		return m.ID == sess.SummaryMessageID
	})

	edits, err := c.history.EditsSince(ctx, sessionID, scope.target().ID)
	if err != nil {
		return undoScope{}, fmt.Errorf("failed to list edits: %w", err)
	}
	ids := map[string]bool{}
	for _, msg := range scope.from {
		ids[msg.ID] = true
	}
	scope.changes = undo.Collect(slices.DeleteFunc(edits, func(e history.Edit) bool { return !ids[e.MessageID] }))
	return scope, nil
}

// UndoPreview tells what [coordinator.Undo] would do.
func (c *coordinator) UndoPreview(ctx context.Context, sessionID, messageID string) (undo.Preview, error) {
	scope, err := c.undoScope(ctx, sessionID, messageID)
	if err != nil {
		return undo.Preview{}, err
	}
	target := scope.target()
	preview := undo.Preview{
		MessageID: target.ID,
		Prompt:    target.Content().Text,
		Files:     []undo.File{},
		Compacted: scope.compacted,
	}
	for _, change := range scope.changes {
		file, differs, err := change.Look()
		if err != nil {
			return undo.Preview{}, err
		}
		if differs {
			file.Path = c.shownPath(file.Path)
			preview.Files = append(preview.Files, file)
		}
	}
	return preview, nil
}

// Undo takes back what the agent did since a message of the user: its edits of
// files, the messages, or both. It fails with [ErrSessionBusy] while the agent
// works in the session.
func (c *coordinator) Undo(ctx context.Context, sessionID string, req undo.Request) (undo.Result, error) {
	result := undo.Result{Restored: []string{}, Kept: []string{}}
	err := c.currentAgent().WhileIdle(ctx, sessionID, func(ctx context.Context) error {
		scope, err := c.undoScope(ctx, sessionID, req.MessageID)
		if err != nil {
			return err
		}
		if req.Chat && scope.compacted {
			return undo.ErrCompacted
		}
		left := scope.changes
		if req.Files {
			if left, err = c.undoFiles(ctx, sessionID, scope.changes, req.Overwrite, &result); err != nil {
				return err
			}
		}
		if !req.Chat {
			if len(result.Restored) > 0 {
				c.AddNote(sessionID, "The user undid your edits. These files have the content again that they had before: "+
					strings.Join(result.Restored, ", ")+". Read them before you go on.")
			}
			return nil
		}
		target := scope.target()
		result.Prompt = target.Content().Text
		return c.undoChat(ctx, scope, left)
	})
	return result, err
}

// undoFiles puts files back and returns the changes that stay.
func (c *coordinator) undoFiles(ctx context.Context, sessionID string, changes []undo.Change, overwrite bool, result *undo.Result) ([]undo.Change, error) {
	var left []undo.Change
	for _, change := range changes {
		file, differs, err := change.Look()
		if err != nil {
			return nil, err
		}
		shown := c.shownPath(change.Path)
		if differs && file.Changed && !overwrite {
			result.Kept = append(result.Kept, shown)
			left = append(left, change)
			continue
		}
		if differs {
			if err := change.Restore(); err != nil {
				return nil, err
			}
			result.Restored = append(result.Restored, shown)
			// The list of changed files compares the versions of the session.
			if _, err := c.history.GetByPathAndSession(ctx, change.Path, sessionID); err == nil {
				if _, err := c.history.CreateVersion(ctx, sessionID, change.Path, string(change.Before)); err != nil {
					slog.Warn("Failed to record an undone file", "file", shown, "error", err)
				}
			}
		}
		for _, edit := range change.Edits {
			if err := c.history.ForgetEdit(ctx, edit.ID); err != nil {
				return nil, fmt.Errorf("failed to forget an edit: %w", err)
			}
		}
	}
	return left, nil
}

// undoChat removes the messages. The edits that stay go to the message of the
// user before them, so undoing that one still finds them.
func (c *coordinator) undoChat(ctx context.Context, scope undoScope, left []undo.Change) error {
	for _, msg := range slices.Backward(scope.before) {
		if msg.Role != message.User {
			continue
		}
		for _, change := range left {
			for _, edit := range change.Edits {
				if err := c.history.MoveEdit(ctx, edit.ID, msg.ID); err != nil {
					return fmt.Errorf("failed to keep an edit: %w", err)
				}
			}
		}
		break
	}
	// From the end, so a failure leaves a chat that is merely longer.
	gone := make([]string, 0, len(scope.from))
	for _, msg := range slices.Backward(scope.from) {
		if err := c.messages.Delete(ctx, msg.ID); err != nil {
			return fmt.Errorf("failed to remove a message: %w", err)
		}
		gone = append(gone, msg.ID)
	}
	if c.ledger != nil {
		if err := c.ledger.Forget(ctx, scope.session.ID, gone); err != nil {
			slog.Warn("Failed to forget what was undone", "error", err)
		}
	}

	sess, err := c.sessions.Get(ctx, scope.session.ID)
	if err != nil {
		return err
	}
	if len(sess.Todos) > 0 {
		sess.Todos = nil
		if sess, err = c.sessions.Save(ctx, sess); err != nil {
			return fmt.Errorf("failed to clear the plan: %w", err)
		}
	}
	view := scope.before
	if i := slices.IndexFunc(view, func(m message.Message) bool { return m.ID == sess.SummaryMessageID }); i >= 0 {
		view = view[i:]
	}
	sess.PromptTokens = compaction.EstimateAll(view)
	sess.CompletionTokens = 0
	sess.EstimatedUsage = true
	if _, err := c.sessions.SaveCheckpoint(ctx, sess); err != nil {
		return fmt.Errorf("failed to save session: %w", err)
	}
	return nil
}

// shownPath is path relative to the project, when it is inside.
func (c *coordinator) shownPath(path string) string {
	// Edits keep the real path, while the project may be open through a link.
	dirs := []string{c.cfg.WorkingDir()}
	if physical, err := filepath.EvalSymlinks(dirs[0]); err == nil {
		dirs = append(dirs, physical)
	}
	for _, dir := range dirs {
		if rel, err := filepath.Rel(dir, path); err == nil && filepath.IsLocal(rel) {
			return filepath.ToSlash(rel)
		}
	}
	return path
}
