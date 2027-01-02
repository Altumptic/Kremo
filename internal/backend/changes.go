package backend

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/Altumptic/Kremo/internal/agent/tools"
	"github.com/Altumptic/Kremo/internal/diff"
	"github.com/Altumptic/Kremo/internal/history"
	"github.com/Altumptic/Kremo/internal/home"
	"github.com/Altumptic/Kremo/internal/message"
	"github.com/Altumptic/Kremo/internal/proto"
)

// maxComparedFile bounds the files whose lines are compared.
const maxComparedFile = 1 << 20

// sessionChange is a file the agent edited in a session that is not as it was
// before. A nil content means there is no file.
type sessionChange struct {
	proto.GitChange
	before, now []byte
}

// diff compares the lines, unless there is too much of them or no text.
func (c *sessionChange) diff() string {
	if c.Binary {
		return ""
	}
	text, added, removed := diff.GenerateDiff(string(c.before), string(c.now), filepath.Base(c.Path))
	c.Added, c.Removed = added, removed
	return text
}

func isBinary(data []byte) bool {
	return len(data) > maxComparedFile || bytes.IndexByte(data[:min(len(data), 8000)], 0) >= 0
}

func (b *Backend) sessionChanges(ctx context.Context, workspaceID, sessionID string) ([]sessionChange, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return nil, err
	}
	if err := ws.requireSession(ctx, sessionID); err != nil {
		return nil, err
	}
	originals, err := ws.History.Originals(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	var out []sessionChange
	for _, original := range originals {
		now, err := os.ReadFile(original.Path)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			slog.Warn("Failed to read a file the agent edited", "file", original.Path, "error", err)
			continue
		}
		c := sessionChange{before: original.Before, now: now}
		switch {
		case err != nil && original.Before == nil:
			continue
		case err != nil:
			c.Status = "deleted"
		case original.Before == nil:
			c.Status = "added"
		case bytes.Equal(original.Before, now):
			continue
		default:
			c.Status = "modified"
		}
		c.Path = ws.shownPath(original.Path)
		c.Binary = isBinary(c.before) || isBinary(c.now)
		out = append(out, c)
	}
	written, err := commandFiles(ctx, ws, sessionID)
	if err != nil {
		return nil, err
	}
	for _, path := range written {
		if slices.ContainsFunc(originals, func(e history.Edit) bool { return samePath(e.Path, path) }) {
			continue
		}
		// What was there before is not known, so there are no lines to compare.
		out = append(out, sessionChange{GitChange: proto.GitChange{Path: ws.shownPath(path), Status: "written", Binary: true}})
	}
	return out, ctx.Err()
}

// shownPath is relative in the project, and uses forward slashes.
func (ws *Workspace) shownPath(path string) string {
	if local, err := filepath.Rel(ws.Cfg.WorkingDir(), path); err == nil && filepath.IsLocal(local) {
		path = local
	}
	return filepath.ToSlash(path)
}

func samePath(a, b string) bool {
	a, b = filepath.Clean(a), filepath.Clean(b)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(a, b)
	}
	return a == b
}

// maxNamedFiles bounds how many names found in commands are looked up.
const maxNamedFiles = 500

var (
	// namedFile finds what may be a path: a quoted text or a single word.
	namedFile = regexp.MustCompile("\"[^\"\\n]+\"|'[^'\\n]+'|[^\\s\"'`<>|;,()=]+")
	// changedDir finds the folders a command goes to.
	changedDir = regexp.MustCompile(`(?:^|[\s;&])cd\s+("[^"\n]+"|'[^'\n]+'|[^\s;&|]+)`)
	// driveOfBash finds a Windows drive the way Bash writes it.
	driveOfBash = regexp.MustCompile(`^/([a-zA-Z])/`)
)

// commandFiles lists the files that shell commands of a session name and that
// were written while the command ran. A command does not tell what it changes,
// so files it does not name are missing.
func commandFiles(ctx context.Context, ws *Workspace, sessionID string) ([]string, error) {
	msgs, err := ws.Messages.List(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	results := map[string]message.ToolResult{}
	for _, msg := range msgs {
		for _, result := range msg.ToolResults() {
			results[result.ToolCallID] = result
		}
	}
	var out []string
	looked := 0
	// The latest commands count first, should there be too many.
	for _, msg := range slices.Backward(msgs) {
		for _, call := range msg.ToolCalls() {
			result, done := results[call.ID]
			var input tools.BashParams
			if call.Name != tools.BashToolName || !done || result.FinishedAtMs == 0 || json.Unmarshal([]byte(call.Input), &input) != nil {
				continue
			}
			from, to := time.Unix(msg.CreatedAt, 0), time.UnixMilli(result.FinishedAtMs).Add(time.Second)
			dirs := []string{ws.Path}
			if input.WorkingDir != "" {
				dirs = []string{absolute(input.WorkingDir, ws.Path)}
			}
			for _, match := range changedDir.FindAllStringSubmatch(input.Command, 5) {
				dirs = append(dirs, absolute(match[1], dirs[0]))
			}
			seen := map[string]bool{}
			for _, name := range namedFile.FindAllString(input.Command+"\n"+result.Content, -1) {
				if !strings.ContainsAny(name, `./\`) || seen[name] {
					continue
				}
				seen[name] = true
				for _, dir := range dirs {
					if looked++; looked > maxNamedFiles {
						return out, ctx.Err()
					}
					path := absolute(name, dir)
					if path == "" || slices.ContainsFunc(out, func(p string) bool { return samePath(p, path) }) {
						continue
					}
					info, err := os.Stat(path)
					if err == nil && info.Mode().IsRegular() && !info.ModTime().Before(from) && !info.ModTime().After(to) {
						out = append(out, path)
						break
					}
				}
			}
		}
	}
	return out, ctx.Err()
}

// absolute reads a path as a command writes it. It is empty for what can't be
// looked up, and for a network share, as asking for one tells its server who
// the user is.
func absolute(name, dir string) string {
	name = strings.Trim(name, `"'`)
	name = strings.TrimRight(name, ".:!?")
	if runtime.GOOS == "windows" {
		name = driveOfBash.ReplaceAllString(strings.ReplaceAll(name, `\\`, `\`), "$1:/")
	}
	name = home.Long(name)
	if name == "" || strings.HasPrefix(name, "//") || strings.HasPrefix(name, `\\`) || strings.HasPrefix(name, `\`) {
		return ""
	}
	if !filepath.IsAbs(name) {
		name = filepath.Join(dir, name)
	}
	if strings.HasPrefix(filepath.VolumeName(name), `\\`) {
		return ""
	}
	return filepath.Clean(name)
}

// SessionChanges lists the files the agent edited in a session that differ
// from what they were before it, and those its commands wrote. Unlike [Backend.GitChanges] it needs no Git.
func (b *Backend) SessionChanges(ctx context.Context, workspaceID, sessionID string) (proto.GitChanges, error) {
	out := proto.GitChanges{Files: []proto.GitChange{}}
	changes, err := b.sessionChanges(ctx, workspaceID, sessionID)
	if err != nil {
		return out, err
	}
	for _, c := range changes {
		c.diff()
		out.Files = append(out.Files, c.GitChange)
	}
	return out, nil
}

// SessionDiff returns the diff of one of the files SessionChanges lists.
func (b *Backend) SessionDiff(ctx context.Context, workspaceID, sessionID, path string) (proto.GitDiff, error) {
	changes, err := b.sessionChanges(ctx, workspaceID, sessionID)
	if err != nil {
		return proto.GitDiff{}, err
	}
	for _, c := range changes {
		if c.Path == path {
			return proto.GitDiff{Path: path, Diff: c.diff()}, nil
		}
	}
	return proto.GitDiff{}, ErrNoChange
}
