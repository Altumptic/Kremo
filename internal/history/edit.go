package history

import (
	"context"
	"database/sql"
	"errors"

	"github.com/Altumptic/Iskro/internal/db"
)

// Edit is one change the agent made to a file.
type Edit struct {
	ID int64
	// MessageID is the message of the user that led to the edit.
	MessageID string
	Path      string
	// Before is nil when there was no file.
	Before []byte
	After  []byte
}

// RecordEdit keeps an edit made in a session, or in a subagent of it, so it
// can be undone. MessageID and ID are filled in from the session.
func (s *service) RecordEdit(ctx context.Context, sessionID string, edit Edit) error {
	messageID, err := s.q.LatestPromptID(ctx, sessionID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return s.q.CreateFileEdit(ctx, db.CreateFileEditParams{
		MessageID: messageID,
		Path:      edit.Path,
		Before:    edit.Before,
		After:     edit.After,
	})
}

// EditsSince returns the edits that belong to messages of a session, from the
// second in which messageID was sent on, oldest first.
func (s *service) EditsSince(ctx context.Context, sessionID, messageID string) ([]Edit, error) {
	rows, err := s.q.ListFileEditsSince(ctx, db.ListFileEditsSinceParams{SessionID: sessionID, MessageID: messageID})
	if err != nil {
		return nil, err
	}
	edits := make([]Edit, len(rows))
	for i, row := range rows {
		edits[i] = Edit{ID: row.ID, MessageID: row.MessageID, Path: row.Path, Before: row.Before, After: row.After}
		if edits[i].After == nil {
			edits[i].After = []byte{}
		}
	}
	return edits, nil
}

// Originals returns the files the agent edited in a session as they were before
// it, in the order they were first edited. Only Path and Before are set.
func (s *service) Originals(ctx context.Context, sessionID string) ([]Edit, error) {
	rows, err := s.q.FirstFileEdits(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	edits := make([]Edit, len(rows))
	for i, row := range rows {
		edits[i] = Edit{Path: row.Path, Before: row.Before}
	}
	return edits, nil
}

// ForgetEdit drops an edit that was undone.
func (s *service) ForgetEdit(ctx context.Context, id int64) error {
	return s.q.DeleteFileEdit(ctx, id)
}

// MoveEdit puts an edit under another message, for when its own goes away.
func (s *service) MoveEdit(ctx context.Context, id int64, messageID string) error {
	return s.q.MoveFileEdit(ctx, db.MoveFileEditParams{MessageID: messageID, ID: id})
}
