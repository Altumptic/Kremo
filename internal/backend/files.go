package backend

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/Altumptic/Kremo/internal/fsext"
	"github.com/Altumptic/Kremo/internal/proto"
	"github.com/Altumptic/Kremo/internal/ui/completions"
)

// ListFiles returns up to limit of the project's files and folders, as
// [fsext.ListFiles] does: those that match query, best first, or all of them
// in order when it is empty. They are the ones the TUI suggests after an @.
func (b *Backend) ListFiles(workspaceID, dir, query string, limit int) ([]string, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return nil, err
	}
	dir, err = folderOf(ws, dir)
	if err != nil {
		return nil, err
	}
	depth, items := ws.Cfg.Config().Options.TUI.Completions.Limits()
	files, err := fsext.ListFiles(dir, depth, items)
	if err != nil {
		return nil, err
	}
	if query != "" {
		files = completions.Match(query, files)
	}
	return files[:min(len(files), limit)], nil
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
