package gitutil

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
)

// ErrNoRepository is returned for a folder that is not under Git.
var ErrNoRepository = errors.New("this folder is not a Git repository")

// maxDiff bounds the diff of one file.
const maxDiff = 1 << 20

// Change is a file that differs from the last commit.
type Change struct {
	// Path is relative to the folder asked about, with forward slashes.
	Path string
	// Old is the path before a rename.
	Old string
	// Status is "added", "modified", "deleted", or "renamed".
	Status string
	// Added and Removed count lines. Both are 0 for a binary file.
	Added, Removed int
	Binary         bool
}

// git runs Git in dir. Programs a repository can name in its config to look
// at files stay off, and it does not take the index lock from the user.
func git(ctx context.Context, dir string, args ...string) ([]byte, error) {
	args = append([]string{"-c", "core.fsmonitor=false", "-c", "core.quotepath=false", "--no-optional-locks"}, args...)
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "LC_ALL=C", "GIT_TERMINAL_PROMPT=0", "GIT_EXTERNAL_DIFF=")
	hideWindow(cmd)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		return out, fmt.Errorf("git %s: %w: %s", args[5], err, strings.TrimSpace(stderr.String()))
	}
	return out, nil
}

// base is what the working tree is compared with: the last commit, or
// nothing in a repository without one.
func base(ctx context.Context, dir string) (string, error) {
	if _, err := git(ctx, dir, "rev-parse", "--verify", "--quiet", "HEAD"); err == nil {
		return "HEAD", nil
	}
	// The empty tree, which Git knows without storing it.
	out, err := git(ctx, dir, "hash-object", "-t", "tree", os.DevNull)
	return strings.TrimSpace(string(out)), err
}

// Changes lists the files below dir that differ from the last commit,
// untracked ones included, sorted by path.
func Changes(ctx context.Context, dir string) ([]Change, error) {
	if findGitDir(dir) == "" {
		return nil, ErrNoRepository
	}
	from, err := base(ctx, dir)
	if err != nil {
		return nil, err
	}
	common := []string{"--relative", "-M", "--no-ext-diff", "--no-textconv", "-z", from, "--", "."}
	names, err := git(ctx, dir, append([]string{"diff", "--name-status"}, common...)...)
	if err != nil {
		return nil, err
	}
	counts, err := git(ctx, dir, append([]string{"diff", "--numstat"}, common...)...)
	if err != nil {
		return nil, err
	}
	untracked, err := git(ctx, dir, "ls-files", "--others", "--exclude-standard", "-z", "--", ".")
	if err != nil {
		return nil, err
	}

	changes := map[string]Change{}
	fields := strings.Split(string(names), "\x00")
	for i := 0; i+1 < len(fields); i += 2 {
		c := Change{Path: fields[i+1], Status: "modified"}
		switch fields[i][:1] {
		case "A":
			c.Status = "added"
		case "D":
			c.Status = "deleted"
		case "R", "C":
			if i+2 >= len(fields) {
				return nil, errors.New("git diff: unexpected output")
			}
			c.Status, c.Old, c.Path = "renamed", fields[i+1], fields[i+2]
			i++
		}
		changes[c.Path] = c
	}
	fields = strings.Split(string(counts), "\x00")
	for i := 0; i < len(fields); i++ {
		parts := strings.SplitN(fields[i], "\t", 3)
		if len(parts) < 3 {
			continue
		}
		path := parts[2]
		if path == "" && i+2 < len(fields) {
			path = fields[i+2]
			i += 2
		}
		c := changes[path]
		c.Added, _ = strconv.Atoi(parts[0])
		c.Removed, _ = strconv.Atoi(parts[1])
		c.Binary = parts[0] == "-"
		changes[path] = c
	}
	for path := range strings.SplitSeq(string(untracked), "\x00") {
		if path == "" {
			continue
		}
		c := Change{Path: path, Status: "added"}
		c.Added, c.Binary = countLines(filepath.Join(dir, filepath.FromSlash(path)))
		changes[path] = c
	}

	out := make([]Change, 0, len(changes))
	for _, c := range changes {
		out = append(out, c)
	}
	slices.SortFunc(out, func(a, b Change) int { return strings.Compare(a.Path, b.Path) })
	return out, nil
}

// countLines counts the lines of a new file. A large one is not read.
func countLines(path string) (lines int, binary bool) {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxDiff {
		return 0, false
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return 0, false
	}
	if bytes.IndexByte(data[:min(len(data), 8000)], 0) >= 0 {
		return 0, true
	}
	lines = bytes.Count(data, []byte{'\n'})
	if len(data) > 0 && data[len(data)-1] != '\n' {
		lines++
	}
	return lines, false
}

// Diff returns the unified diff of one of the files Changes lists. It is cut
// at a line when it is very long.
func Diff(ctx context.Context, dir string, c Change) (diff string, truncated bool, err error) {
	if findGitDir(dir) == "" {
		return "", false, ErrNoRepository
	}
	from, err := base(ctx, dir)
	if err != nil {
		return "", false, err
	}
	paths := []string{c.Path}
	if c.Old != "" {
		paths = append(paths, c.Old)
	}
	args := []string{"diff", "--relative", "-M", "--no-color", "--no-ext-diff", "--no-textconv", from, "--"}
	for _, p := range paths {
		args = append(args, ":(literal)"+p)
	}
	out, err := git(ctx, dir, args...)
	if err != nil {
		return "", false, err
	}
	if len(out) == 0 && c.Status == "added" {
		// Git leaves out a file it does not track. Comparing it with
		// nothing exits with 1, for "they differ".
		out, err = git(ctx, dir, "diff", "--no-index", "--no-color", "--no-ext-diff", "--no-textconv", "--", os.DevNull, c.Path)
		var exit *exec.ExitError
		if err != nil && (!errors.As(err, &exit) || exit.ExitCode() != 1) {
			return "", false, err
		}
	}
	if len(out) > maxDiff {
		out = out[:maxDiff]
		out = out[:bytes.LastIndexByte(out, '\n')+1]
		truncated = true
	}
	return strings.ToValidUTF8(string(out), "\uFFFD"), truncated, nil
}
