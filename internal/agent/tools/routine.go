package tools

import (
	"context"
	"regexp"
	"slices"
	"strings"

	"github.com/Altumptic/Iskro/internal/shell"
	"mvdan.cc/sh/v3/syntax"
)

// routineCommand reports whether command, run in dir, is everyday project
// work: building, testing, formatting, looking around, and git steps that lose
// nothing. The auto mode runs such commands without asking.
//
// Like [safeCommandsIn] it names what it lets through and refuses the rest, so
// a program nobody listed, a deletion, a publish or anything that is only
// known at run time costs a prompt.
func routineCommand(command, dir string) (ok, git bool) {
	file, err := syntax.NewParser().Parse(strings.NewReader(command), "")
	if err != nil || len(file.Stmts) == 0 {
		return false, false
	}
	w := routineWalk{safe: safeWalk{dir: dir}}
	return w.stmts(file.Stmts), w.git || slices.Contains(w.safe.programs, "git")
}

// routineIn reports whether auto mode may run command in dir, a folder of the
// project at root. Git counts only where the repository's own config names no
// program to run.
func routineIn(ctx context.Context, root, dir, command string) bool {
	if !isProject(root) || !isLocalOperand(dir, root) {
		return false
	}
	ok, git := routineCommand(command, dir)
	if ok && git {
		_, untrusted := shell.UntrustedGitConfig(ctx, dir)
		return !untrusted
	}
	return ok
}

type routineWalk struct {
	safe safeWalk
	git  bool
}

func (w *routineWalk) stmts(stmts []*syntax.Stmt) bool {
	return len(stmts) > 0 && !slices.ContainsFunc(stmts, func(s *syntax.Stmt) bool { return !w.stmt(s) })
}

func (w *routineWalk) stmt(stmt *syntax.Stmt) bool {
	if stmt == nil || stmt.Cmd == nil || stmt.Background || stmt.Coprocess || stmt.Disown {
		return false
	}
	for _, redir := range stmt.Redirs {
		if !w.redirect(redir) {
			return false
		}
	}
	switch cmd := stmt.Cmd.(type) {
	case *syntax.TimeClause:
		return cmd.Stmt != nil && w.stmt(cmd.Stmt)
	case *syntax.BinaryCmd:
		return w.stmt(cmd.X) && w.stmt(cmd.Y)
	case *syntax.Subshell:
		return w.stmts(cmd.Stmts)
	case *syntax.Block:
		return w.stmts(cmd.Stmts)
	case *syntax.CallExpr:
		// An assignment can steer a program through its environment.
		if len(cmd.Assigns) > 0 || len(cmd.Args) == 0 {
			return false
		}
		argv, globs, ok := literalArgs(cmd.Args)
		return ok && (w.safe.argv(argv, globs) || w.argv(argv, globs))
	}
	return false
}

// redirect lets output be joined or dropped. Writing to a file goes through
// the edit tools, which show what changes.
func (w *routineWalk) redirect(r *syntax.Redirect) bool {
	if r.Word == nil {
		return false
	}
	target, _, ok := literalWord(r.Word)
	if !ok {
		return false
	}
	switch r.Op {
	case syntax.DplOut:
		return target == "1" || target == "2"
	case syntax.RdrOut, syntax.AppOut, syntax.RdrAll, syntax.AppAll:
		return target == "/dev/null"
	}
	return false
}

func (w *routineWalk) argv(argv []string, globs []globRisk) bool {
	// Wrappers such as env and nice are left to a prompt, and so is a program
	// given by its path, which may be any file.
	name, args := argv[0], argv[1:]
	if strings.ContainsAny(name, `/\=~`) || slices.Contains(globs, flagGlob) || globs[0] != noGlob {
		return false
	}
	name = shell.NormalizeCommandName(name)
	if runsCodeViaArgs(name, args) {
		return false
	}
	w.git = w.git || name == "git"
	if rule, ok := routinePrograms[name]; ok {
		return rule(args, w.safe.dir)
	}
	return false
}

// routineRule judges the arguments of one program.
type routineRule func(args []string, dir string) bool

// outward are words in the name of a script or a target that say it reaches
// beyond the project or cannot be taken back.
var outward = regexp.MustCompile(`(?i)deploy|publish|release|upload|push|prod|migrat|drop|reset|destroy|delete|remove|purge|install|clean|seed`)

func operands(args []string) []string {
	return slices.DeleteFunc(slices.Clone(args), func(a string) bool { return isFlag(a) || a == "--" })
}

// localPaths accepts any flag but those denied, and operands in the project.
func localPaths(deny ...string) routineRule {
	return func(args []string, dir string) bool {
		return !hasRunFlag(args, deny) && localValues(args, dir) &&
			!slices.ContainsFunc(operands(args), func(a string) bool { return !isLocalOperand(a, dir) })
	}
}

// localValues refuses a flag whose attached value names a path elsewhere, such
// as -o=/etc/x.
func localValues(args []string, dir string) bool {
	return !slices.ContainsFunc(args, func(a string) bool {
		_, value, ok := strings.Cut(a, "=")
		return ok && isFlag(a) && strings.ContainsAny(value, `/\~`) && !isLocalOperand(value, dir)
	})
}

// subcommands accepts the listed first words, with operands in the project.
func subcommands(names ...string) routineRule {
	paths := localPaths()
	return func(args []string, dir string) bool {
		return len(args) > 0 && slices.Contains(names, args[0]) && paths(args[1:], dir)
	}
}

// packageScripts covers the package managers of JavaScript. Installing what
// the lock file lists is routine, adding a package is not.
func packageScripts(args []string, _ string) bool {
	if len(args) == 0 {
		return false
	}
	switch args[0] {
	case "test", "t", "ls", "list", "outdated", "why":
		return true
	case "ci":
		return len(args) == 1
	case "install", "i":
		return len(args) == 1
	case "run", "run-script":
		return len(args) > 1 && !isFlag(args[1]) && !outward.MatchString(args[1])
	}
	return false
}

// targets covers task runners, which are judged by what they are asked for.
func targets(args []string, _ string) bool {
	return !slices.ContainsFunc(args, func(a string) bool { return isFlag(a) || strings.Contains(a, "=") || outward.MatchString(a) })
}

// script covers interpreters: a file of the project or a listed module, but
// no code on the command line.
func script(modules ...string) routineRule {
	return func(args []string, dir string) bool {
		if len(args) == 0 {
			return false
		}
		switch first := args[0]; {
		case first == "--version" || first == "-V":
			return len(args) == 1
		case first == "--test" || first == "--check":
			return localPaths("-e", "-p", "-r", "--eval", "--print", "--require", "--import", "--loader")(args[1:], dir)
		case first == "-m":
			return len(args) > 1 && slices.Contains(modules, args[1]) && localPaths()(args[2:], dir)
		case isFlag(first) || first == "-":
			return false
		default:
			return isLocalOperand(first, dir) && !outward.MatchString(first)
		}
	}
}

// gitSteps covers the git commands that add to the history or the index and
// lose nothing.
func gitSteps(args []string, dir string) bool {
	if len(args) == 0 {
		return false
	}
	rest := args[1:]
	switch args[0] {
	case "add":
		return localPaths("-f", "--force")(rest, dir)
	case "commit":
		return !hasRunFlag(rest, []string{"--amend", "--no-verify", "-n", "-F", "--file", "-t", "--template"})
	case "fetch":
		return len(rest) == 0 || slices.Equal(rest, []string{"--all"}) || slices.Equal(rest, []string{"origin"})
	case "switch":
		return !hasRunFlag(rest, []string{"-f", "--force", "--discard-changes", "-C", "--force-create"})
	case "checkout":
		return len(rest) == 2 && rest[0] == "-b" && !isFlag(rest[1])
	case "branch":
		return len(rest) == 1 && !isFlag(rest[0])
	case "stash":
		return len(rest) == 0 || rest[0] == "push" || rest[0] == "list"
	case "restore":
		return len(rest) > 1 && rest[0] == "--staged" && !slices.ContainsFunc(rest[1:], isFlag)
	case "mv":
		return !hasRunFlag(rest, []string{"-f", "--force"}) && localPaths()(rest, dir)
	}
	return false
}

func anyArgs([]string, string) bool { return true }

// routinePrograms are the programs auto mode knows. Left out on purpose: rm
// and everything else that deletes, npx and its kin, which fetch code to run,
// inline code (-c, -e), containers, clouds, and whatever talks to a server.
var routinePrograms = map[string]routineRule{
	// Looking at text. sort and uniq can write a file.
	"cat": localPaths(), "head": localPaths(), "tail": localPaths(), "wc": localPaths(),
	"cut": localPaths(), "diff": localPaths(), "stat": localPaths(), "file": localPaths(),
	"grep": searchText, "egrep": searchText, "fgrep": searchText, "rg": searchText,
	"sort": localPaths("-o", "--output", "-T", "--temporary-directory", "--compress-program", "--files0-from"),
	"uniq": func(args []string, dir string) bool { return len(operands(args)) < 2 && localPaths()(args, dir) },
	"tr":   anyArgs, "basename": anyArgs, "dirname": anyArgs, "printf": anyArgs,
	"true": anyArgs, "false": anyArgs, "sleep": anyArgs, "test": localPaths(), "cd": localPaths(),

	// New files and folders in the project.
	"mkdir": localPaths(), "touch": localPaths("-r", "--reference"),

	// Go, Rust, .NET, Java.
	"go":    goSteps,
	"gofmt": localPaths(), "gofumpt": localPaths(), "goimports": localPaths(),
	"golangci-lint": subcommands("run", "fmt"), "staticcheck": localPaths(),
	"cargo":  subcommands("build", "check", "test", "clippy", "fmt", "run", "doc", "bench", "tree"),
	"dotnet": subcommands("build", "test", "run", "format", "restore"),
	"mvn":    subcommands("compile", "test", "package", "verify"), "gradle": targets,

	// JavaScript.
	"npm": packageScripts, "pnpm": packageScripts, "yarn": packageScripts, "bun": packageScripts,
	"node": script(), "tsc": localPaths(), "eslint": localPaths(), "prettier": localPaths(),
	"vitest": localPaths(), "jest": localPaths(),

	// Python.
	"python":  script("pytest", "unittest", "mypy", "ruff", "black", "compileall"),
	"python3": script("pytest", "unittest", "mypy", "ruff", "black", "compileall"),
	"pytest":  localPaths(), "ruff": localPaths(), "mypy": localPaths(), "black": localPaths(),

	// Task runners.
	"make": targets, "just": targets, "task": targets, "ninja": targets,

	"git": gitSteps,
}

// searchText takes the first operand for the pattern.
func searchText(args []string, dir string) bool {
	if hasRunFlag(args, []string{"--pre", "--pre-glob", "--hostname-bin"}) || !localValues(args, dir) {
		return false
	}
	ops := operands(args)
	return len(ops) == 0 || !slices.ContainsFunc(ops[1:], func(a string) bool { return !isLocalOperand(a, dir) })
}

func goSteps(args []string, dir string) bool {
	if len(args) == 0 || hasRunFlag(args[1:], []string{"-exec", "-toolexec", "-overlay", "-C"}) {
		return false
	}
	if args[0] == "mod" {
		return len(args) > 1 && slices.Contains([]string{"tidy", "graph", "why", "verify"}, args[1])
	}
	return subcommands("build", "test", "vet", "fmt", "run", "list", "doc", "version", "generate")(args, dir)
}
