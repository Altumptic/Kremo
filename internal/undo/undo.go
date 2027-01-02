// Package undo takes back what the agent changed in files. It works on the
// edits [history] keeps and on the disk, and leaves alone a file that somebody
// changed after the agent, unless told otherwise.
package undo

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/Altumptic/Iskro/internal/diff"
	"github.com/Altumptic/Iskro/internal/fsext"
	"github.com/Altumptic/Iskro/internal/history"
)

var (
	// ErrNothing means the chat has no message to go back to.
	ErrNothing = errors.New("there is nothing to undo in this chat")
	// ErrCompacted means the messages to remove are already part of a summary.
	ErrCompacted = errors.New("this part of the chat is compacted; bring back the full chat first")
)

// Request says what to take back: everything since a message of the user, the
// latest one when MessageID is empty.
type Request struct {
	MessageID string `json:"message_id,omitempty"`
	// Files puts the files back as they were before the message.
	Files bool `json:"files"`
	// Chat removes the message and all after it from the chat.
	Chat bool `json:"chat"`
	// Overwrite also puts back files somebody changed after the agent.
	Overwrite bool `json:"overwrite,omitempty"`
}

// File is a file that undoing would touch.
type File struct {
	Path string `json:"path"`
	// Removed is set for a file the agent created: undoing deletes it.
	Removed bool `json:"removed,omitempty"`
	// Changed is set when somebody changed the file after the agent did.
	Changed bool `json:"changed,omitempty"`
	// Additions and Removals count the lines undoing adds and removes.
	Additions int `json:"additions"`
	Removals  int `json:"removals"`
}

// Preview is what undoing would do.
type Preview struct {
	MessageID string `json:"message_id"`
	// Prompt is the text of that message.
	Prompt string `json:"prompt"`
	Files  []File `json:"files"`
	// Compacted is set when the messages can't be removed (see
	// [ErrCompacted]). The files still can be put back.
	Compacted bool `json:"compacted,omitempty"`
}

// Result is what undoing did.
type Result struct {
	// Prompt is the text of the message that was removed, to write it anew.
	Prompt   string   `json:"prompt,omitempty"`
	Restored []string `json:"restored"`
	// Kept lists the files left alone because somebody changed them.
	Kept []string `json:"kept"`
}

// Change joins all edits of one file: what it was before the first of them,
// and what it was after the last. A nil content means there was no file.
type Change struct {
	Path   string
	Before []byte
	After  []byte
	Edits  []history.Edit
	// Interrupted is set when somebody changed the file between two edits.
	Interrupted bool
}

// Collect joins edits by file, in the order the files were first edited.
func Collect(edits []history.Edit) []Change {
	var out []Change
	at := map[string]int{}
	for _, e := range edits {
		i, ok := at[e.Path]
		if !ok {
			at[e.Path] = len(out)
			out = append(out, Change{Path: e.Path, Before: e.Before, After: e.After, Edits: []history.Edit{e}})
			continue
		}
		c := &out[i]
		c.Interrupted = c.Interrupted || !same(c.After, e.Before)
		c.After = e.After
		c.Edits = append(c.Edits, e)
	}
	return out
}

// same compares contents, telling an empty file from a missing one.
func same(a, b []byte) bool {
	return (a == nil) == (b == nil) && bytes.Equal(a, b)
}

func read(path string) ([]byte, error) {
	content, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err == nil && content == nil {
		content = []byte{}
	}
	return content, err
}

// Look describes what undoing c would do now, and reports false when the file
// already is as it was.
func (c Change) Look() (File, bool, error) {
	now, err := read(c.Path)
	if err != nil {
		return File{}, false, err
	}
	if same(now, c.Before) {
		return File{}, false, nil
	}
	_, added, removed := diff.GenerateDiff(string(now), string(c.Before), filepath.Base(c.Path))
	return File{
		Path:      c.Path,
		Removed:   c.Before == nil,
		Changed:   c.Interrupted || !same(now, c.After),
		Additions: added,
		Removals:  removed,
	}, true, nil
}

// Restore puts the file back as it was.
func (c Change) Restore() error {
	if c.Before == nil {
		if err := os.Remove(c.Path); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("failed to remove %s: %w", c.Path, err)
		}
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(c.Path), 0o755); err != nil {
		return fmt.Errorf("failed to restore %s: %w", c.Path, err)
	}
	f, err := fsext.CreateNoFollow(c.Path, 0o644)
	if err != nil {
		return fmt.Errorf("failed to restore %s: %w", c.Path, err)
	}
	_, err = f.Write(c.Before)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return fmt.Errorf("failed to restore %s: %w", c.Path, err)
	}
	return nil
}
