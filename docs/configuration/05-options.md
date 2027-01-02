---
title: Options
summary: Tune logging, providers, context, caching, skills, attribution, and terminal behavior from one config surface.
description: Reference Kremo settings for core utilities, startup modes, cache warming, environment exports, prompt overrides, completions, terminal UI, scrollbars, and exit banners.
tags: option, coreutils, option reset, Environment variables, option ui
---

Configure general Kremo behavior, paths, attribution, and the terminal UI.
Boolean values are optional and default to `true`.

```text
Usage:
  option <key> [value]
  option [command]

Available Commands:
  reset       Clear every value from a list option
  ui          Configure terminal UI behavior
  compaction  Configure how sessions are compacted

Boolean Keys:
  debug                          enable debug logging
  debug-lsp                      enable LSP debug logging
  auto-lsp                       automatically configure language servers
  progress                       show progress indicators
  pinentry-integrated            render GPG passphrase prompts as a native
                                 Kremo dialog instead of an external
                                 pinentry program; never modifies GPG or
                                 git configuration (default true)
  save-plans                     save finished plans to .kremo/plans
                                 (default true)
  compact-prompt                 use the compact coder prompt; false restores
                                 the full one (default true)
  redact-secrets                 hide API keys, tokens, and passwords from
                                 the model (default true)
  cache-warming                  keep the prompt cache warm during long tool
                                 runs (default false)
  metrics                        send anonymous usage metrics
  auto-summarize                 automatically summarize long conversations
  provider-auto-update           update the provider catalog automatically
  default-providers              include built-in providers
  subagents                      let agents start subagents (agent,
                                 agent_dispatch, agentic_fetch)
  activity                       keep the use of tokens for the activity
                                 calendar (default true)
  memory                         keep notes from one session to the next
                                 (default true)
  attribution-generated-with     add the Generated with Kremo line

String Keys:
  data-directory string            directory for project data and state
  initialize-as string             context filename created by kremo init
  notifications string             notification style: auto, native, osc, bell,
                                   or disabled
  coreutils string                 core utilities used by shell commands:
                                   turtle, system, auto, or off (default
                                   turtle)
  default-mode string              mode Kremo starts in: normal, auto,
                                   yolo, sysadmin, or plan (default normal)
  strata string                    level every message runs at: off, base,
                                   ridge, peak, or summit (default off)
  language string                  language the agent answers in: auto, en, or
                                   uk (default auto)
  attribution-trailer-style string attribution trailer: none, co-authored-by,
                                   or assisted-by

Integer Keys:
  request-timeout int              seconds before an LLM request is aborted;
                                   streaming responses are only aborted after
                                   this much inactivity between tokens, while
                                   the wait for the first token gets at least
                                   five minutes; 0 waits forever
                                   (default 60)
  max-background-jobs int          background shell jobs allowed to run at
                                   once; finished jobs never count against it
                                   (default 50)
  max-subagent-steps int           model steps a subagent may take in one
                                   turn before it must wrap up and report
                                   (default 350)
  pinentry-cache-timeout int       seconds Kremo keeps an entered GPG
                                   passphrase in memory so repeated signing
                                   does not re-prompt; 0 disables it
                                   (default 0)
  cache-warming-interval int       seconds a tool runs before each cache
                                   warming request (default 240)
  auto-summarize-threshold int     percentage of the context window that may
                                   fill before the conversation is
                                   summarized, 1 to 99 (default: 20k tokens
                                   left on windows over 200k, otherwise 80)

List Keys:
  context-path string             append a project context path
  global-context-path string      append a global context path
  skill-path string               append a skill directory
  global-skill-path string        replace the default global skill
                                   directories (repeatable)
  disable-skill string            hide a skill from the agent
  hide-model string               leave a model, as provider/model, out of the
                                  lists to choose from
  enable-tool string              give the agent an opt-in tool (the LSP
                                   refactoring and lookup tools)
```

<code-group>

```bash title="kremorc"
option progress false
option skill-path ./skills
option attribution-trailer-style assisted-by
```

```json title="kremo.json"
{
  "options": {
    "progress": false,
    "skills_paths": ["./skills"],
    "attribution": { "trailer_style": "assisted-by" }
  }
}
```

</code-group>

List keys take one value per call. Repeat the line to add more.

A few details worth knowing:

- `subagents false` removes the tools agents use to start and manage other
  agents (`agent`, `agent_dispatch`, `agent_send`, `agent_status`,
  `agent_stop`, and `agentic_fetch`).
- `redact-secrets false` sends tool output, `!` commands, and attachments to
  the model without hiding the secrets in them. See
  [Secret Redaction](/advanced/secret-redaction).
- `default-providers false` ignores every built-in provider, so each provider
  must be fully defined in your config, with its base URL, models, and API key.
- `data-directory` is resolved against the working directory when it's
  relative. By default Kremo uses the closest existing `.kremo` directory up to
  the root of the Git repository, or creates one in the working directory.
- `max-background-jobs` applies per session. Across all sessions, at most 500
  jobs run at once, or this many if it is higher.
- `max-subagent-steps` caps one subagent turn. A subagent that reaches the cap
  gets one final tool-free step to report progress, and the parent can continue
  it with `agent_send`. Zero or negative restores the default.
- `auto-summarize-threshold` sets how full the model's context window may get,
  in percent, before Kremo summarizes the conversation. `option
  auto-summarize-threshold 90` summarizes once 90% of the window is used.
  Without it, Kremo summarizes when 20k tokens are left on windows larger
  than 200k tokens, and at 80% on smaller ones. It has no effect when
  `auto-summarize` is off.
- To tune what a compaction keeps, see [`option compaction`](#option-compaction).
- For `export`ed variables, see [Environment variables](#environment-variables).

## In kremo.json

Option keys are kebab-case in `kremorc` and snake_case under `options` in
`kremo.json`. Keys phrased positively in `kremorc` are stored negated in JSON:
`option metrics false` is `"disable_metrics": true`.

| kremorc                              | kremo.json                                  |
| ------------------------------------ | ------------------------------------------- |
| `option debug`                       | `options.debug`                             |
| `option debug-lsp`                   | `options.debug_lsp`                         |
| `option auto-lsp`                    | `options.auto_lsp`                          |
| `option progress`                    | `options.progress`                          |
| `option pinentry-integrated`         | `options.pinentry_integrated`               |
| `option save-plans`                 | `options.save_plans`                        |
| `option redact-secrets`              | `options.redact_secrets`                    |
| `option compact-prompt`             | `options.compact_prompt`                    |
| `option cache-warming`               | `options.cache_warming`                     |
| `option metrics false`               | `options.disable_metrics: true`             |
| `option auto-summarize false`        | `options.disable_auto_summarize: true`      |
| `option provider-auto-update false`  | `options.disable_provider_auto_update: true` |
| `option default-providers false`     | `options.disable_default_providers: true`   |
| `option subagents false`             | `options.disable_subagents: true`           |
| `option activity false`              | `options.disable_activity: true`            |
| `option memory false`                | `options.disable_memory: true`              |
| `option hide-model`                  | `options.hidden_models`                     |
| `option orchestrator true`           | `options.orchestrator: true`                |
| `option strata`                      | `options.strata`                            |
| `option attribution-generated-with`  | `options.attribution.generated_with`        |
| `option attribution-trailer-style`   | `options.attribution.trailer_style`         |
| `option data-directory`              | `options.data_directory`                    |
| `option initialize-as`               | `options.initialize_as`                     |
| `option notifications`               | `options.notifications`                     |
| `option coreutils`                   | `options.coreutils`                         |
| `option default-mode`                | `options.default_mode`                      |
| `option language`                    | `options.language`                          |
| `option request-timeout`             | `options.request_timeout`                   |
| `option max-background-jobs`         | `options.max_background_jobs`               |
| `option max-subagent-steps`          | `options.max_subagent_steps`                |
| `option pinentry-cache-timeout`      | `options.pinentry_cache_timeout`            |
| `option cache-warming-interval`      | `options.cache_warming_interval`            |
| `option auto-summarize-threshold`    | `options.auto_summarize_threshold`          |
| `option compaction tail-tokens`      | `options.compaction.tail_tokens`            |
| `option compaction prune-tool-results` | `options.compaction.prune_tool_results`   |
| `option compaction observe-memory`   | `options.compaction.observe_memory`         |
| `option context-path`                | `options.context_paths`                     |
| `option global-context-path`         | `options.global_context_paths`              |
| `option skill-path`                  | `options.skills_paths`                      |
| `option global-skill-path`           | `options.global_skills_paths`               |
| `option disable-skill`               | `options.disabled_skills`                   |
| `option enable-tool`                 | `options.enabled_tools`                     |
| `option prompt <name> <path>`        | `options.prompts.<name>`                    |
| `option ui compact`                  | `options.tui.compact_mode`                  |
| `option ui diff`                     | `options.tui.diff_mode`                     |
| `option ui transparent`              | `options.tui.transparent`                   |
| `option ui mouse`                    | `options.tui.mouse`                         |
| `option ui nerd-fonts`               | `options.tui.nerd_fonts`                    |
| `option ui key-glyphs`               | `options.tui.key_glyphs`                    |
| `option ui images`                   | `options.tui.images`                        |
| `option ui scrollbar`                | `options.tui.scrollbar`                     |
| `option ui exit-banner`              | `options.tui.exit_banner`                   |
| `option ui timestamps`               | `options.tui.timestamps`                    |
| `option ui completions-max-depth`    | `options.tui.completions.max_depth`         |
| `option ui completions-max-items`    | `options.tui.completions.max_items`         |

#### `option coreutils`

Select which implementation of the Unix core utilities Kremo's shell runs
for commands like `ls`, `find`, or `sed`.

- `turtle` (default): always run
  [`charm.land/turtle`](https://github.com/charmbracelet/turtle)'s
  implementations.
- `system`: prefer the system utilities found in PATH, falling back to
  Turtle when one is missing.
- `auto`: Turtle on Windows, the system utilities elsewhere.
- `off`: skip the coreutils middleware entirely, so every core utility
  resolves through the host system.

<code-group>

```bash title="kremorc"
option coreutils turtle
```

```json title="kremo.json"
{
  "options": { "coreutils": "turtle" }
}
```

</code-group>

The setting applies to the agent's bash tool, `!` commands, and hooks. A
`kremorc` itself always runs with Turtle while its own configuration is
being read.

#### `option language`

Kemchyk, Kremo's agent, speaks two languages: English and Ukrainian. This sets
which one it answers in, both in the terminal and in the desktop app. The
terminal interface, `kremo --help` and the messages of the commands follow it
too; with `auto` they are in the language of your system.

- `auto` (default): Ukrainian when you write in Ukrainian, English otherwise.
- `en`: always English.
- `uk`: always Ukrainian.

<code-group>

```bash title="kremorc"
option language uk
```

```json title="kremo.json"
{
  "options": { "language": "uk" }
}
```

</code-group>

A change applies from the next message. In the TUI, open the command palette
and choose Kemchyk's Language. Code, files, and quoted text keep whatever
language the task needs.

#### `option default-mode`

Select the mode Kremo starts in.

- `normal` (default, shown as Request review): ask before running anything
  that needs permission.
- `auto` (Auto): do routine work inside the project and ask about the rest.
  Same as `--auto`. See
  [Permissions](/configuration/permissions#modes) for what counts as routine.
- `yolo` (Turbo): skip permission prompts; dangerous commands stay blocked. Same as
  `-y`.
- `sysadmin`: skip permission prompts and allow dangerous commands too.
  Same as `-yy` or `--sysadmin`.
- `plan`: start with the planning agent. New sessions start in plan mode
  too.

<code-group>

```bash title="kremorc"
option default-mode plan
```

```json title="kremo.json"
{
  "options": { "default_mode": "plan" }
}
```

</code-group>

The `-y`, `-yy`, and `--sysadmin` flags take precedence over the configured
mode, and `--normal` brings back permission prompts for one launch when the
configured mode is `auto`, `yolo` or `sysadmin`. The configured mode only shapes
interactive sessions: `kremo run` always codes, and skips the dangerous
command block list only when `-yy` or `--sysadmin` is given. In client/server
mode a project the server already has open keeps the mode it is running in.
To change which commands count as dangerous, see
[Permissions](/configuration/permissions#shell-commands).

#### `option reset`

Clear every value previously added to a list option. Values added after the
reset are kept.

```text
Usage:
  option reset <key>

Available Keys:
  context-path          clear project context paths
  global-context-path   clear global context paths
  skill-path            clear additional skill directories
  global-skill-path     restore the default global skill directories
  disable-skill         clear disabled skill names
  enable-tool           clear enabled opt-in tools
```

`option reset` is most useful after a `source`, to drop values a shared base
config added. See [Composing configs](/configuration#composing-configs).

#### `option compaction`

Tune what Kremo keeps when it compacts a long session into a checkpoint.

```text
Usage:
  option compaction <key> <value>

Available Keys:
  tail-tokens int               tokens of the most recent conversation a
                                compaction keeps word for word instead of
                                summarizing; capped at 25% of the model's
                                context window, 0 keeps the default (15% of
                                the window)
  prune-tool-results bool       once the context window is 60% full, replace
                                the output of older tool calls with a
                                one-line note naming what ran; stored history
                                is never changed (default true)
  observe-memory bool           record the session's decisions and
                                constraints after each turn and keep them
                                word for word beside every checkpoint; costs
                                one small-model call per turn (default false)
```

Like `option ui`, `option compaction` keys always take a value.

<code-group>

```bash title="kremorc"
option compaction tail-tokens 40000
option compaction prune-tool-results false
option compaction observe-memory true
```

```json title="kremo.json"
{
  "options": {
    "compaction": {
      "tail_tokens": 40000,
      "prune_tool_results": false,
      "observe_memory": true
    }
  }
}
```

</code-group>

#### Environment variables

Variables you `export` in a `kremorc` are set in Kremo's environment when it
starts, before providers are configured, the same as the `env` object in
`kremo.json`. This is useful for variables that affect provider
authentication (e.g. the AWS SDK credential chain) without wrapping the
`kremo` command in a shell script or exporting them in your shell profile.
Only variables the script exports or changes count; the environment Kremo
inherited is left alone.

<code-group>

```bash title="kremorc"
export AWS_PROFILE=work
```

```json title="kremo.json"
{
  "env": {
    "AWS_PROFILE": "work"
  }
}
```

</code-group>

Anything a sourced script exports comes along too. To override it, export
again after the `source`; the last assignment wins, as in any shell.


#### `option ui`

Configure terminal UI presentation and completion-list limits.

```text
Usage:
  option ui <key> <value>

Available Keys:
  compact bool                  use the compact chat layout
  diff unified|split            choose unified or side-by-side diffs
  transparent bool              use the terminal background
  mouse bool                    enable terminal mouse capture for clicks,
                                selection, and scrolling in the TUI (default
                                true); disable to let the terminal emulator
                                or tmux handle text selection and copy/paste
  nerd-fonts bool               override Nerd Font glyph detection: true
                                forces glyphs on, false forces them off, and
                                unset keeps automatic detection (the NERDFONT
                                environment variable wins when both are set);
                                detection checks fonts on this machine, so
                                set it when running over SSH or when a Nerd
                                Font is installed but not used by the terminal
  key-glyphs bool               show ctrl, alt, and shift as glyphs (⌃ ⌥ ⇧)
                                in key hints (default: false)
  images bool                   show pictures the agent views (default
                                true); terminals without graphics get
                                colored half blocks
  scrollbar string              control chat scrollbar visibility: default,
                                always, or never
  exit-banner default|compact|none
                                control the post-session banner: default shows
                                the Kremo logo, compact shows only the resume
                                hint, none hides it entirely
  timestamps 12h|24h|off        choose the completion timestamp format (default
                                24h); off hides the timestamp
  completions-max-depth int     maximum directory depth shown by completions
  completions-max-items int     maximum items returned to completions
```

Unlike other boolean options, `option ui` keys always take a value.

<code-group>

```bash title="kremorc"
option ui compact true
option ui diff unified
option ui transparent true
option ui mouse false
option ui nerd-fonts false
option ui key-glyphs false
option ui images false
option ui scrollbar always
option ui exit-banner compact
option ui timestamps 12h
option ui completions-max-depth 4
option ui completions-max-items 200
```

```json title="kremo.json"
{
  "options": {
    "tui": {
      "compact_mode": true,
      "diff_mode": "unified",
      "transparent": true,
      "mouse": false,
      "nerd_fonts": false,
      "key_glyphs": false,
      "images": false,
      "scrollbar": "always",
      "exit_banner": "compact",
      "timestamps": "12h",
      "completions": {
        "max_depth": 4,
        "max_items": 200
      }
    }
  }
}
```

</code-group>

Completion timestamps use the local timezone and include the date for replies
from an earlier day. The JSON equivalent is `options.tui.timestamps`.

<callout type="warn">
These skill paths load by default — you do NOT need `skill-path`
for them: `.agents/skills`, `.kremo/skills`, `.claude/skills`,
`.cursor/skills`.
</callout>

<callout type="note">
The command palette's "Disable Background Color" and "Disable Mouse"
toggles always write to the global config. If a project config
also sets `transparent` or `mouse`, project settings win on the next
launch (see [Where config lives](/configuration#where-config-lives)), so the
toggle can look like it silently reverted.
</callout>
