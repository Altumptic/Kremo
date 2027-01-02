package tools

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/Altumptic/Iskro/internal/fsext"
)

// writeTarget is a file a tool wants to write, resolved before asking so that
// what the user approves is what gets written.
type writeTarget struct {
	path     string // As the tool was asked for it.
	physical string // With symlinks resolved.
	shown    string // What the prompt names.
	missing  bool   // Nothing was there when the prompt opened.
	// grantPath and grantKey are what allowing it for the session covers: the
	// project or extra session directory an ordinary file is in, else only the
	// file itself.
	grantPath, grantKey string
	routine             bool // An ordinary file of the project.
}

func newWriteTarget(ctx context.Context, root fsext.Root, path string) writeTarget {
	physical, inside := root.Resolve(path)
	t := writeTarget{path: path, physical: physical, shown: path, grantPath: root.Lexical}
	if !inside {
		t.shown = physical
	}
	t.missing = !exists(physical)
	rel, _ := root.Rel(physical)
	project := root.Lexical
	if extra := rootOf(ctx, physical); !inside && extra != "" {
		inside, t.grantPath, project = true, extra, extra
		rel, _ = filepath.Rel(extra, physical)
	}
	// Files in .git can name programs that git later runs.
	if !inside || inGitDir(rel) {
		t.grantPath, t.grantKey = filepath.Dir(physical), physical
	} else {
		t.routine = isProject(project) && !runsOnItsOwn(rel)
	}
	return t
}

func exists(path string) bool {
	_, err := os.Lstat(path)
	return !os.IsNotExist(err)
}

// isProject reports whether dir is a folder somebody keeps a project in, and
// not a whole drive, the home directory or a folder that holds it. Iskro can be
// started in those too, but nothing there counts as routine work.
func isProject(dir string) bool {
	dir = filepath.Clean(dir)
	if filepath.Dir(dir) == dir {
		return false
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return false
	}
	rel, err := filepath.Rel(dir, home)
	return err != nil || !filepath.IsLocal(rel)
}

// runsOnItsOwn reports whether a file of the project is one that tools run
// without being told to: the config and plugins of Iskro, hooks, and the
// environment of a folder.
func runsOnItsOwn(rel string) bool {
	return slices.ContainsFunc(strings.Split(strings.ToLower(rel), string(filepath.Separator)), func(elem string) bool {
		switch elem {
		case ".iskro", ".husky", ".envrc", "iskro.json", ".iskro.json", "iskrorc", ".iskrorc",
			".kremo", "kremo.json", ".kremo.json", "kremorc", ".kremorc":
			return true
		}
		return false
	})
}

// inGitDir ignores case because some file systems do.
func inGitDir(rel string) bool {
	return slices.ContainsFunc(strings.Split(rel, string(filepath.Separator)), func(elem string) bool {
		return strings.EqualFold(elem, ".git")
	})
}

// replace writes content, creating missing parent directories, unless the
// file no longer holds seen ("" when missing) or a symlink replaced part of
// its path while the prompt was open. Call it only once permission is granted.
func (t writeTarget) replace(ctx context.Context, seen, content string) error {
	// The host below goes by path, following whatever links it has by now.
	if physical, err := fsext.ResolvePath(t.path); err != nil || physical != t.physical {
		return fmt.Errorf("%s no longer leads to the approved file %s", t.path, t.physical)
	}
	// An editor may still hold a deleted file, so only the disk says whether
	// a missing one is still missing.
	if !t.missing || exists(t.physical) {
		current, err := readFile(ctx, t.path)
		if err != nil && !os.IsNotExist(err) {
			return err
		}
		if string(current) != seen {
			return fmt.Errorf("%s changed while waiting for permission; read it again before modifying it", t.path)
		}
	}
	if err := os.MkdirAll(filepath.Dir(t.physical), 0o755); err != nil {
		return fmt.Errorf("failed to create parent directories: %w", err)
	}
	if ok, err := writeHost(ctx, t.path, content); ok {
		return err
	}
	f, err := fsext.CreateNoFollow(t.physical, 0o644)
	if err != nil {
		return err
	}
	_, err = f.WriteString(content)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	return err
}
