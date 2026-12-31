---
title: Allowing Tools
summary: Decide which tools run silently, which need approval, and which stay completely hidden.
description: Configure Kremo permissions with allow, deny, safe, block, and unblock commands, understand read-only Bash safeguards, disable built-in and MCP tools, and assess --yolo carefully.
tags: Allowing Tools, permissions allow, permissions deny, permissions safe, --yolo
---

By default, Kremo will ask you for permission before running tool calls. If
you'd like, you can allow tools to be executed without prompting you for
permissions. Use this with care.

<code-group>

```bash title="kremorc"
permissions allow view ls grep edit mcp_context7_get-library-doc
```

```json title="kremo.json"
{
  "permissions": {
    "allowed_tools": ["view", "ls", "grep", "edit", "mcp_context7_get-library-doc"]
  }
}
```

</code-group>

The `bash` tool additionally runs a small set of read-only commands (`ls`,
`pwd`, `git status`, `git log`, …) without prompting. Kremo parses the command
to decide, and anything it doesn't recognize as read-only falls back to the
normal permission prompt: a redirection, a variable assignment, a command
substitution, a pipeline, or an argument that mutates state (`git branch -D`,
`git remote set-url`).

This check is best effort. It's there to stop the agent from breaking something
by accident, not to contain malicious code. If you don't trust a repository, run
Kremo in a container or VM.

### Disabling Built-In Tools

You can also deny tools, hiding then from the agent entirely:

<code-group>

```bash title="kremorc"
permissions deny bash sourcegraph
```

```json title="kremo.json"
{
  "options": { "disabled_tools": ["bash", "sourcegraph"] }
}
```

</code-group>

A denied tool isn't merely prompted for: the agent never sees it. If a tool is
both allowed and denied, deny wins.

To disable tools from MCP servers, see the [MCP config section](/integrations/mcps).

## Shell Commands

Three more subcommands act on the commands the `bash` tool runs rather than on
whole tools.

`permissions safe` adds command lines that run without a prompt. Each entry is
matched exactly: `"go build"` covers `go build` and nothing more, so
`go build -o /usr/local/bin/thing` still asks. Quote a command line that has
arguments so it stays one entry.

Kremo also keeps a built-in list of dangerous commands, such as `curl`, `ssh`,
`sudo`, and package managers. A dangerous command always asks in normal mode,
with a warning, and is refused outright in `yolo` mode. `permissions block`
adds commands to that list, and `permissions unblock` removes them, built-in
ones included.

<code-group>

```bash title="kremorc"
permissions safe "go build" "cargo check"
permissions block kubectl terraform
permissions unblock curl
```

```json title="kremo.json"
{
  "permissions": {
    "safe_commands": ["go build", "cargo check"],
    "blocked_commands": ["kubectl", "terraform"],
    "allowed_commands": ["curl"]
  }
}
```

</code-group>

Adding the same value twice has no effect.

## Modes

A mode decides how much Kemchyk does without asking. Pick one next to the
message field in the desktop app, with `alt+m` or by cycling with `shift+tab`
in the terminal, or with a flag at launch.

| Mode | Flag | What it does |
| ---- | ---- | ------------ |
| Request review | `--normal` | Asks before every edit and command that changes something. |
| Auto | `--auto` | Does routine work inside the project and asks about the rest. |
| Turbo | `-y`, `--yolo` | Never asks for permission. Dangerous commands are refused. |
| Full access | `-yy`, `--sysadmin` | Never asks and refuses nothing. |

In every mode Kemchyk can still ask a question when something is unclear.

Routine work in Auto is editing the project's files, reading web pages, looking
around, building, testing, formatting, installing what the lock file lists, and
git steps that lose nothing, such as `git add` and `git commit`. These still
ask:

- deleting, `git push`, `git reset`, publishing and deploying
- adding a new package, or running code given on the command line
- a program Kremo does not know, and anything that is only known at run time
- files in `.git`, `.kremo` and `.husky`, and anything outside the project
- MCP tools that are not allowed yet
- everything, when Kremo runs in the home directory or on a whole drive

Like the rest of the permission checks this is best effort: a project's own
scripts and tests run as they are. Turbo runs whatever is not on the list of
dangerous commands, deletions included, so use it on work you can restore.

