---
title: CLI Reference
summary: The kremo command offers non-interactive and day-to-day operations beyond the TUI.
description: Reference for the kremo command and its subcommands, including server, acp, logs, dirs, session vacuum, models, and update-providers.
tags: CLI Reference, commands, flags, dirs, session vacuum, update-providers
---

## `kremo`

Run Kremo in the current directory. Useful flags:

| Flag | Description |
|------|-------------|
| `-y`, `--yolo` | Skip permission prompts and block dangerous commands. Use `-yy` or `--sysadmin` to allow those too. Be very, very careful. |
| `-yy`, `--sysadmin` | Skip permission prompts and allow dangerous commands too. Be very, very careful. |
| `--auto` | Do routine work in the project without asking and ask about the rest. |
| `--normal` | Ask for permission again, overriding another `default_mode`. |
| `-d`, `--debug` | Enable debug logging |
| `-c`, `--cwd <path>` | Set the working directory (also keys the shared [workspace](/advanced/sessions)) |
| `-D`, `--data-dir <path>` | Use a custom Kremo data directory |
| `-C`, `--continue` | Continue the most recent session |
| `-s`, `--session <id>` | Continue a previous session by ID |
| `-H`, `--host <address>` | Connect to a specific Kremo [server](/server) |
| `--clean` | Start without reading any config, plugins, skills, context files, custom commands, or saved sessions |
| `--prompt <name=path>` | Replace a built-in [prompt](/configuration/prompts) for this run (repeatable) |

For how commands behave when client/server mode is enabled, see
[Commands](/reference/cli).

## `kremo run`

Run one prompt and exit. `--output-format` (`-o`) picks what it prints:

| Format        | Output                                                     |
| ------------- | ---------------------------------------------------------- |
| `text`        | The answer, as it is written. This is the default.         |
| `json`        | One object when the run ends.                              |
| `stream-json` | One event per line as things happen, with that object last. |

```bash
kremo run -o json "How many tests are there?" | jq -r .result
```

The object has `result`, `is_error`, `error`, `session_id`, `provider`,
`model`, `tool_calls`, `duration_ms`, `cost_usd` and `context_tokens`. The
events before it have the type `start`, `text`, `tool_call` or `tool_result`.
A run that fails exits with an error code in every format. A run that never
started, for example because of a wrong model name, prints only the error.

`--strata` runs the prompt at a [Strata level](/configuration/strata), `base`,
`ridge`, `peak` or `summit`, whatever the settings say. `off` runs it without
one. `--model` and `--reasoning-effort` win over what the level would take.

## `kremo server`

Run Kremo as a shared backend that multiple clients can attach to. See
[Client/Server Mode](/server) for how to start, stop, and address it,
the [Server API](/server/api) for its HTTP API, and
[Sharing a workspace across clients](/advanced/sessions) for how clients group
into workspaces.

## `kremo acp`

Run Kremo as an [Agent Client Protocol](https://agentclientprotocol.com) agent
for editors such as Zed and JetBrains IDEs. The editor starts it and talks to
it over stdin and stdout, and each thread in the editor is a Kremo session of
the project the editor has open. In Zed's `settings.json`:

```json
{
  "agent_servers": {
    "Kremo": {
      "type": "custom",
      "command": "kremo",
      "args": ["acp"]
    }
  }
}
```

JetBrains IDEs read the same `agent_servers`, without `type`, from
`~/.jetbrains/acp.json`. Add flags such as `--normal` or `--yolo` to `args` to
pick the permission mode. Stdout carries the protocol alone: logs go to Kremo's
log file, and with `--debug` to stderr too. Add a provider key in Kremo first.
In [client/server mode](../server/index.md), `kremo acp` works through the
server, so the editor's threads share the project with the TUI windows on it.

## `kremo logs`

Print or follow Kremo's logs:

```bash
# Print the last 1000 lines
kremo logs

# Print the last 500 lines
kremo logs --tail 500

# Follow logs in real time
kremo logs --follow
```

See [Logging](/advanced/logging) for more.

## `kremo dirs`

Show where Kremo stores its configuration and data, including any
project-level config files found from the current directory up to the project
root:

```bash
kremo dirs
```

## `kremo passcode`

Lock Kremo and encrypt your data with a [passcode](../advanced/09-passcode.md):

```bash
# Say whether one is set
kremo passcode

# Set it, or change it
kremo passcode set

# Turn it off and decrypt everything
kremo passcode off
```

## `kremo session vacuum`

Shrink the project's database. Deleting a session frees its space on disk
shortly after, but a database created by an older version of Kremo can't do that
until it is rewritten once, which this command does:

```bash
kremo session vacuum
```

The rewrite can take a while on a large database and needs enough free disk
space for a copy of it. Run it while no other Kremo is using the project; it
refuses to run while a Kremo server owns the project's data directory.

## `kremo models`

List available models, in the same `<provider>/<id>` form used by the
[configuration commands](/providers/reference).

## `kremo update-providers`

Update the provider and model catalog from
[Catwalk](/advanced/provider-updates):

```bash
kremo update-providers              # from Catwalk
kremo update-providers https://…    # from a custom URL
kremo update-providers embedded     # reset to the built-in catalog
```

## More

Run `kremo --help` (or any subcommand with `--help`) for the full list of
commands and flags.
