package lsp

import (
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

// pathIndex answers which commands are missing from PATH on Windows.
//
// Dozens of bundled servers handle a JavaScript file, and few are installed.
// [exec.LookPath] stats every directory of PATH once per extension to find
// out that one is missing, thousands of files in all. With a long PATH and a
// virus scanner that held up every edit for ten seconds. The index lists the
// directories once instead.
type pathIndex struct {
	mu    sync.Mutex
	path  string
	built time.Time
	// names are the lowercase names of the files in PATH. It is nil when a
	// directory could not be listed, so nothing is known to be missing.
	names map[string]struct{}
}

// newLookPath returns the function that finds the command of a server.
func newLookPath() func(string) (string, error) {
	if runtime.GOOS != "windows" {
		return exec.LookPath
	}
	index := new(pathIndex)
	return func(command string) (string, error) {
		if index.missing(command) {
			return "", &exec.Error{Name: command, Err: exec.ErrNotFound}
		}
		return exec.LookPath(command)
	}
}

// missing reports whether command is certainly not in PATH.
func (p *pathIndex) missing(command string) bool {
	if command == "" || strings.ContainsAny(command, `:\/`) {
		return false
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	path := os.Getenv("PATH")
	// Servers are looked for again after unavailableRetryDelay, so that one
	// installed meanwhile is found. The index must not be older than that.
	if p.path != path || time.Since(p.built) >= unavailableRetryDelay {
		p.names, p.path, p.built = listPath(path), path, time.Now()
	}
	if p.names == nil {
		return false
	}
	command = strings.ToLower(command)
	exts := os.Getenv("PATHEXT")
	if exts == "" {
		exts = ".com;.exe;.bat;.cmd"
	}
	for _, ext := range append(strings.Split(strings.ToLower(exts), ";"), "") {
		if ext != "" && ext[0] != '.' {
			ext = "." + ext
		}
		if _, ok := p.names[command+ext]; ok {
			return false
		}
	}
	return true
}

// listPath returns the lowercase names of the files in the directories of
// path, or nil if one of them exists but cannot be listed.
func listPath(path string) map[string]struct{} {
	names := make(map[string]struct{})
	for _, dir := range filepath.SplitList(path) {
		if dir == "" {
			continue
		}
		f, err := os.Open(dir)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil
		}
		files, err := f.Readdirnames(-1)
		f.Close()
		if err != nil {
			// A file in PATH, not a directory, holds no commands.
			if info, statErr := os.Stat(dir); statErr == nil && !info.IsDir() {
				continue
			}
			return nil
		}
		for _, name := range files {
			names[strings.ToLower(name)] = struct{}{}
		}
	}
	return names
}
