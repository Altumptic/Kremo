// Package memory keeps what Kemchyk should remember from one chat to the
// next: short notes about the user, which apply everywhere, and about a
// project. They are plain Markdown lists, encrypted while a passcode is set.
package memory

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/lock"
	"github.com/Altumptic/Kremo/internal/redact"
)

// FileName is the name of both files with notes.
const FileName = "memory.md"

const (
	// MaxNote bounds one note, in characters.
	MaxNote = 400
	// MaxNotes bounds a file. Every note is part of every request.
	MaxNotes = 60

	header       = "# What Kemchyk remembers\n\n"
	lockDeadline = 5 * time.Second
)

// Scope says what a note is about.
type Scope string

const (
	User    Scope = "user"
	Project Scope = "project"
)

var (
	// ErrFull is returned for a note that no longer fits.
	ErrFull = fmt.Errorf("the memory is full (%d notes): forget some first", MaxNotes)
	// ErrUnknown is returned for a note that is not there.
	ErrUnknown = errors.New("there is no such note")
	// ErrNote is returned for a note that can't be kept as it is.
	ErrNote = fmt.Errorf("a note must be one short text of at most %d characters", MaxNote)
	// ErrSecret is returned for a note with a key or a password in it.
	ErrSecret = errors.New("this note has a secret in it, which the memory must not keep")
	// ErrScope is returned for a scope that is neither of the two.
	ErrScope = errors.New(`the scope must be "user" or "project"`)
)

// Notes are all the notes that apply in a project.
type Notes struct {
	User    []string `json:"user"`
	Project []string `json:"project"`
}

// Empty reports whether there is nothing to remember.
func (n Notes) Empty() bool { return len(n.User)+len(n.Project) == 0 }

// UserPath returns the file with the notes that apply everywhere.
func UserPath() string {
	return filepath.Join(filepath.Dir(config.GlobalConfigData()), FileName)
}

func pathOf(scope Scope, dataDir string) (string, error) {
	switch scope {
	case User:
		return UserPath(), nil
	case Project:
		return filepath.Join(dataDir, FileName), nil
	}
	return "", ErrScope
}

// Load reads the notes that apply in the project that keeps its data in
// dataDir.
func Load(dataDir string) (Notes, error) {
	user, err := read(UserPath())
	project, projectErr := read(filepath.Join(dataDir, FileName))
	return Notes{User: user, Project: project}, errors.Join(err, projectErr)
}

func read(path string) ([]string, error) {
	notes := []string{}
	data, err := config.ReadStateFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return notes, nil
	}
	if err != nil {
		return notes, err
	}
	for line := range strings.Lines(string(data)) {
		if note, ok := strings.CutPrefix(strings.TrimSpace(line), "- "); ok && len(notes) < MaxNotes {
			notes = append(notes, strings.TrimSpace(note))
		}
	}
	return notes, nil
}

// clean puts a note on one line.
func clean(note string) string { return strings.Join(strings.Fields(note), " ") }

// Save keeps a note. One that is there already is not kept twice.
func Save(ctx context.Context, scope Scope, dataDir, note string) error {
	note = clean(note)
	if note == "" || len([]rune(note)) > MaxNote {
		return ErrNote
	}
	if redact.Hide(redact.WithEnabled(ctx, true), note) != note {
		return ErrSecret
	}
	return change(ctx, scope, dataDir, func(notes []string) ([]string, error) {
		if slices.ContainsFunc(notes, func(n string) bool { return strings.EqualFold(n, note) }) {
			return notes, nil
		}
		if len(notes) >= MaxNotes {
			return nil, ErrFull
		}
		return append(notes, note), nil
	})
}

// Forget removes a note, named by its text.
func Forget(ctx context.Context, scope Scope, dataDir, note string) error {
	note = clean(note)
	return change(ctx, scope, dataDir, func(notes []string) ([]string, error) {
		left := slices.DeleteFunc(slices.Clone(notes), func(n string) bool { return strings.EqualFold(n, note) })
		if len(left) == len(notes) {
			return nil, ErrUnknown
		}
		return left, nil
	})
}

// mu orders the writers of this process, which a file lock may not.
var mu sync.Mutex

func change(ctx context.Context, scope Scope, dataDir string, edit func([]string) ([]string, error)) error {
	path, err := pathOf(scope, dataDir)
	if err != nil {
		return err
	}
	mu.Lock()
	defer mu.Unlock()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	lockCtx, cancel := context.WithTimeout(ctx, lockDeadline)
	defer cancel()
	release, err := lock.File(lockCtx, path+".lock")
	if err != nil {
		return fmt.Errorf("lock the memory: %w", err)
	}
	defer release()
	notes, err := read(path)
	if err != nil {
		return err
	}
	if notes, err = edit(notes); err != nil {
		return err
	}
	var b strings.Builder
	b.WriteString(header)
	for _, note := range notes {
		fmt.Fprintf(&b, "- %s\n", note)
	}
	return config.WriteStateFile(path, []byte(b.String()), 0o600)
}
