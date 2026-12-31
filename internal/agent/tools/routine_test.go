package tools

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Altumptic/Kremo/internal/fsext"
	"github.com/stretchr/testify/require"
)

func TestRoutineCommand(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()

	for _, command := range []string{
		"npm test 2>&1 | tail -40",
		"npm test 2>&1 | grep -E '^(ok|not ok|# (pass|fail))|!=='",
		"npm run build", "npm ci", "npm install", "node --test", "node src/main.js",
		"go test ./...", "go vet ./... && go build -o bin/app .", "go mod tidy",
		"cargo test --all", "make", "make test lint", "python -m pytest -q", "pytest tests",
		"git add -A", "git commit -m 'fix: count items'", "git checkout -b fix/cart", "git stash",
		"git status", "cat README.md | head -5", "mkdir -p src/lib", "cd src && ls",
		"tsc --noEmit > /dev/null", "grep -rn total src",
	} {
		ok, _ := routineCommand(command, dir)
		require.True(t, ok, command)
	}

	for _, command := range []string{
		// Deletes or cannot be taken back.
		"rm a.txt", "rm -rf node_modules", "npm test; rm -rf .", "make clean", "make deploy",
		"git push", "git push --force", "git reset --hard", "git clean -fd", "git checkout -- .",
		"git checkout main.go", "git branch -D main", "git stash drop", "git commit --amend",
		"git commit --no-verify -m x", "npm publish", "npm run deploy", "npm run release:prod",
		"find . -delete", "find . -exec rm {} +",
		// Adds or fetches code to run.
		"npm install left-pad", "npx cowsay", "pip install x", "go get example.com/x", "curl example.com",
		// Code on the command line, or known only at run time.
		"node -e 'x()'", "python -c 'x()'", "bash -c 'npm test'", "bash build.sh", "$CMD", "npm run $X",
		"cat $(echo /etc/passwd)", "go test -exec sh ./...", "go vet -toolexec=./x ./...",
		"PATH=. npm test", "git -c core.pager=x log", "env npm test", "./npm test",
		// Outside the project.
		"cat /etc/passwd", "cat ../secret", "cat ~/.ssh/id_rsa", "grep -r key /etc", "cd ..",
		"go build -o=/usr/bin/x .", "touch /tmp/x", "node ../x.js", "go build -o /usr/bin/x .",
		// Writes past the edit tools, or outlives the call.
		"echo x > main.go", "cat a.txt >> b.txt", "sort -o b.txt a.txt", "npm start &",
		"", "unknown-program", "if true; then npm test; fi",
	} {
		ok, _ := routineCommand(command, dir)
		require.False(t, ok, command)
	}
}

func TestRoutineNeedsAProject(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	home, err := os.UserHomeDir()
	require.NoError(t, err)

	require.True(t, isProject(dir))
	require.True(t, isProject(filepath.Join(home, "code", "shop")))
	require.False(t, isProject(home))
	require.False(t, isProject(filepath.Dir(home)))
	require.False(t, isProject(filepath.VolumeName(home)+string(filepath.Separator)))

	require.True(t, routineIn(t.Context(), dir, dir, "go test ./..."))
	require.False(t, routineIn(t.Context(), home, home, "go test ./..."))
	require.False(t, routineIn(t.Context(), dir, filepath.Dir(dir), "go test ./..."))
}

func TestRoutineWriteTarget(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	root := fsext.NewRoot(dir)

	for path, routine := range map[string]bool{
		"main.go":               true,
		"src/new/file.ts":       true,
		".git/hooks/pre-commit": false,
		".kremo/plugins/x.sh":   false,
		"kremo.json":            false,
		".husky/pre-commit":     false,
		"../elsewhere.txt":      false,
	} {
		require.Equal(t, routine, newWriteTarget(t.Context(), root, filepath.Join(dir, path)).routine, path)
	}
}
