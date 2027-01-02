package backend

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/Altumptic/Kremo/internal/fsext"
	"github.com/Altumptic/Kremo/internal/proto"
	"github.com/Altumptic/Kremo/internal/ui/completions"
)

// ListFiles returns up to limit of the project's files and folders, as
// [fsext.ListFiles] does: those that match query, best first, or all of them
// in order when it is empty. They are the ones the TUI suggests after an @.
func (b *Backend) ListFiles(ctx context.Context, workspaceID, dir, query string, limit int) ([]string, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return nil, err
	}
	dir, err = folderOf(ws, dir)
	if err != nil {
		return nil, err
	}
	depth, items := ws.Cfg.Config().Options.TUI.Completions.Limits()
	files, err := fsext.ListFiles(ctx, dir, depth, items)
	if err != nil {
		return nil, err
	}
	if query != "" {
		files = completions.Match(query, files)
	}
	return files[:min(len(files), limit)], nil
}

// ListFolder returns what is right inside a folder of the project, folders
// first, whether it is ignored or not. The paths are like those of ListFiles.
func (b *Backend) ListFolder(workspaceID, dir, folder string, limit int) ([]string, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return nil, err
	}
	if dir, err = folderOf(ws, dir); err != nil {
		return nil, err
	}
	local := filepath.FromSlash(cmp.Or(strings.TrimSuffix(folder, "/"), "."))
	if !filepath.IsLocal(local) {
		return nil, ErrNotAProjectFile
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	opened, err := root.Open(local)
	if errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	if err != nil {
		return nil, fmt.Errorf("failed to open %s: %w", folder, err)
	}
	defer opened.Close()
	entries, err := opened.ReadDir(-1)
	if err != nil && len(entries) == 0 {
		return nil, fmt.Errorf("failed to list %s: %w", folder, err)
	}
	slices.SortFunc(entries, func(a, b os.DirEntry) int {
		if a.IsDir() != b.IsDir() {
			if a.IsDir() {
				return -1
			}
			return 1
		}
		return cmp.Or(strings.Compare(strings.ToLower(a.Name()), strings.ToLower(b.Name())), strings.Compare(a.Name(), b.Name()))
	})
	out := make([]string, 0, min(len(entries), limit))
	for _, e := range entries[:min(len(entries), limit)] {
		path := filepath.ToSlash(filepath.Join(local, e.Name()))
		if e.IsDir() {
			path += "/"
		}
		out = append(out, path)
	}
	return out, nil
}

// folderOf returns the folder a request about files is for: the workspace's
// own, or another one of a project that spans several.
func folderOf(ws *Workspace, dir string) (string, error) {
	if dir == "" {
		return ws.Cfg.WorkingDir(), nil
	}
	if !filepath.IsAbs(dir) {
		return "", fmt.Errorf("%w: %q is not an absolute path", ErrInvalidPath, dir)
	}
	if info, err := os.Stat(dir); err != nil || !info.IsDir() {
		return "", fmt.Errorf("%w: %s is not a directory", ErrInvalidPath, dir)
	}
	return filepath.Clean(dir), nil
}

// ErrNotAProjectFile is returned for a path that names no file of the
// project.
var ErrNotAProjectFile = errors.New("not a file of this project")

// maxFileContent bounds what ReadProjectFile returns.
const maxFileContent = 1 << 20

// ReadProjectFile returns a text file of the project.
func (b *Backend) ReadProjectFile(workspaceID, dir, path string) (proto.FileContent, error) {
	out := proto.FileContent{Path: path}
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return out, err
	}
	local := filepath.FromSlash(path)
	if !filepath.IsLocal(local) {
		return out, ErrNotAProjectFile
	}
	dir, err = folderOf(ws, dir)
	if err != nil {
		return out, err
	}
	// A root follows no symbolic link out of the project.
	root, err := os.OpenRoot(dir)
	if err != nil {
		return out, err
	}
	defer root.Close()
	info, err := root.Stat(local)
	if errors.Is(err, os.ErrNotExist) {
		return out, err
	}
	if err != nil || !info.Mode().IsRegular() {
		return out, ErrNotAProjectFile
	}
	file, err := root.Open(local)
	if err != nil {
		return out, fmt.Errorf("failed to open %s: %w", path, err)
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxFileContent+1))
	if err != nil {
		return out, fmt.Errorf("failed to read %s: %w", path, err)
	}
	out.Size = info.Size()
	if bytes.IndexByte(data[:min(len(data), 8000)], 0) >= 0 {
		out.Binary = true
		return out, nil
	}
	if len(data) > maxFileContent {
		data, out.Truncated = data[:maxFileContent], true
	}
	out.Content = strings.ToValidUTF8(string(data), "\uFFFD")
	return out, nil
}
