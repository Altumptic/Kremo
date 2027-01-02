---
title: CLI Reference
summary: The iskro command offers non-interactive and day-to-day operations beyond the TUI.
description: Reference for the iskro command and its subcommands, including server, acp, logs, dirs, session vacuum, models, and update-providers.
tags: CLI Reference, commands, flags, dirs, session vacuum, update-providers
---

## `iskro`

Run Iskro in the current directory. Useful flags:

| Flag | Description |
|------|-------------|
| `-y`, `--yolo` | Skip permission prompts and block dangerous commands. Use `-yy` or `--sysadmin` to allow those too. Be very, very careful. |
| `-yy`, `--sysadmin` | Skip permission prompts and allow dangerous commands too. Be very, very careful. |
| `--auto` | Do routine work in the project without asking and ask about the rest. |
| `--normal` | Ask for permission again, overriding another `default_mode`. |
| `-d`, `--debug` | Enable debug logging |
| `-c`, `--cwd <path>` | Set the working directory (also keys the shared [workspace](/advanced/sessions)) |
| `-D`, `--data-dir <path>` | Use a custom Iskro data directory |
| `-C`, `--continue` | Continue the most recent session |
| `-s`, `--session <id>` | Continue a previous session by ID |
| `-H`, `--host <address>` | Connect to a specific Iskro [server](/server) |
| `--clean` | Start without reading any config, plugins, skills, context files, custom commands, or saved sessions |
| `--prompt <name=path>` | Replace a built-in [prompt](/configuration/prompts) for this run (repeatable) |

For how commands behave when client/server mode is enabled, see
[Commands](/reference/cli).

## `iskro run`

Run one prompt and exit. `--output-format` (`-o`) picks what it prints:

| Format        | Output                                                     |
| ------------- | ---------------------------------------------------------- |
| `text`        | The answer, as it is written. This is the default.         |
| `json`        | One object when the run ends.                              |
| `stream-json` | One event per line as things happen, with that object last. |

```bash
iskro run -o json "How many tests are there?" | jq -r .result
```

The object has `result`, `is_error`, `error`, `session_id`, `provider`,
`model`, `tool_calls`, `duration_ms`, `cost_usd` and `context_tokens`. The
events before it have the type `start`, `text`, `tool_call` or `tool_result`.
A run that fails exits with an error code in every format. A run that never
started, for example because of a wrong model name, prints only the error.

`--strata` runs the prompt at a [Strata level](/configuration/strata), `base`,
`ridge`, `peak` or `summit`, whatever the settings say. `off` runs it without
one. `--model` and `--reasoning-effort` win over what the level would take.

## `iskro server`

Run Iskro as a shared backend that multiple clients can attach to. See
[Client/Server Mode](/server) for how to start, stop, and address it,
the [Server API](/server/api) for its HTTP API, and
[Sharing a workspace across clients](/advanced/sessions) for how clients group
into workspaces.

## `iskro acp`

Run Iskro as an [Agent Client Protocol](https://agentclientprotocol.com) agent
for editors such as Zed and JetBrains IDEs. The editor starts it and talks to
it over stdin and stdout, and each thread in the editor is an Iskro session of
the project the editor has open. In Zed's `settings.json`:

```json
{
  "agent_servers": {
    "Iskro": {
      "type": "custom",
      "command": "iskro",
      "args": ["acp"]
    }
  }
}
```

JetBrains IDEs read the same `agent_servers`, without `type`, from
`~/.jetbrains/acp.json`. Add flags such as `--normal` or `--yolo` to `args` to
pick the permission mode. Stdout carries the protocol alone: logs go to Iskro's
log file, and with `--debug` to stderr too. Add a provider key in Iskro first.
In [client/server mode](../server/index.md), `iskro acp` works through the
server, so the editor's threads share the project with the TUI windows on it.

## `iskro logs`

Print or follow Iskro's logs:

```bash
# Print the last 1000 lines
iskro logs

# Print the last 500 lines
iskro logs --tail 500

# Follow logs in real time
iskro logs --follow
```

See [Logging](/advanced/logging) for more.

## `iskro dirs`

Show where Iskro stores its configuration and data, including any
project-level config files found from the current directory up to the project
root:

```bash
iskro dirs
```

## `iskro passcode`

Lock Iskro and encrypt your data with a [passcode](../advanced/09-passcode.md):

```bash
# Say whether one is set
iskro passcode

# Set it, or change it
iskro passcode set

# Turn it off and decrypt everything
iskro passcode off
```

## `iskro session vacuum`

Shrink the project's database. Deleting a session frees its space on disk
shortly after, but a database created by an older version of Iskro can't do that
until it is rewritten once, which this command does:

```bash
iskro session vacuum
```

The rewrite can take a while on a large database and needs enough free disk
space for a copy of it. Run it while no other Iskro is using the project; it
refuses to run while an Iskro server owns the project's data directory.

## `iskro models`

List available models, in the same `<provider>/<id>` form used by the
[configuration commands](/providers/reference).

## `iskro update-providers`

Update the provider and model catalog from
[Catwalk](/advanced/provider-updates):

```bash
iskro update-providers              # from Catwalk
iskro update-providers https://…    # from a custom URL
iskro update-providers embedded     # reset to the built-in catalog
```

## More

Run `iskro --help` (or any subcommand with `--help`) for the full list of
commands and flags.
