# Kremo

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg" />
    <img width="420" alt="Kremo" src="brand/logo-light.svg" />
  </picture>
</p>

<p align="center">A local-first AI coding assistant for your terminal and desktop,
by <a href="https://github.com/Altumptic">Altumptic</a>.</p>

<p align="center"><b>NO-TELEMETRY · LOCAL-FIRST · FAIL-CLOSED</b></p>

![The desktop app: Kemchyk has fixed two bugs and shows the changes](docs/img/desktop.png)

| | |
| --- | --- |
| ![Four Strata levels to choose from](docs/img/desktop-strata.png) | ![A year of activity by day and model](docs/img/desktop-activity.png) |
| ![The catalog of MCP servers](docs/img/desktop-connectors.png) | ![Themes and three app icons](docs/img/desktop-icons.png) |

![The terminal: Kemchyk asks before it changes a file](docs/img/terminal-permission.png)

## What it does

- **Bring your own key.** Over 300 providers in the catalog, Qwen, Mistral,
  Kimi and GLM among them, or any OpenAI- or Anthropic-compatible address. No
  accounts.
- **Or no key at all.** The desktop app finds Ollama, LM Studio, llama.cpp,
  vLLM, KoboldCpp and other servers running on your computer. Any model they
  have works, uncensored ones included.
- **Where you want it.** One folder, a project of several folders, or the whole
  computer.
- **Kemchyk.** The agent you talk to. It answers in English or Ukrainian: by
  itself, or always in the one you pick.
- **Terminal and desktop.** A TUI, and a Tauri desktop app with a quick widget
  (<kbd>Alt+Space</kbd>) and a command palette (<kbd>Ctrl+K</kbd>).
- **Everything beside the chat.** A side panel in the desktop app
  (<kbd>Ctrl+J</kbd>) with the changes, which need no Git, files, terminals and a
  browser with tabs, into which you can bring your sign-ins
  ([more](docs/reference/05-side-panel.md)).
- **Pictures and videos in the chat.** In full quality, from your disk. A click
  opens them large, or on the right.
- **Your browser.** Links open in the one you pick, Tor Browser too. Kemchyk can
  drive Chrome, Edge, Firefox or Zen when you switch that on (needs Node.js).
- **You set the limits.** Three modes: *Request review* asks before every
  change, *Auto* does the routine work in the project and asks about the rest,
  *Turbo* asks only when the task itself is unclear. Dangerous commands always
  ask, and *Turbo* refuses them
  ([permissions](docs/configuration/03-permissions.md)).
- **Lock it.** With an optional passcode, <kbd>Ctrl+L</kbd> hides the screen and
  your chats and keys are [encrypted on disk](docs/advanced/09-passcode.md).
  Kemchyk keeps working behind the lock.
- **Yours to set up.** Themes in both, colour-blind ones included, and in the
  desktop app three app icons to choose from, interface language, text size, chat width, sounds, sleep and more.
- **Plan first.** In *Plan* mode Kemchyk studies the project, changes nothing and
  waits until you agree.
- **Undo.** Roll back any step: the files, the messages, or both. Your text
  returns to the editor, so you can change it and send it again
  ([sessions](docs/advanced/01-sessions.md#undoing-a-step)).
- **Your own commands and agents,** as Markdown files, called with `/`
  ([how](docs/configuration/09-agents.md)).
- **Four Strata levels.** BASE for a quick question, RIDGE for daily coding,
  PEAK for hard bugs and audits, SUMMIT for whole systems. Each sets the model,
  the thinking, the context and the tools, with
  [any provider](docs/configuration/11-strata.md).
- **A brain and a worker.** The [orchestrator](docs/configuration/10-orchestrator.md)
  lets a strong model plan and check while a cheaper one of your choice does the
  work, and shows what that saved.
- **Activity.** A [calendar](docs/reference/04-activity.md) of tokens, cost and
  requests by day, model and project, in both and as `kremo activity`.
- **Memory.** Tell Kemchyk to remember something and later chats start with it.
  [Read and delete his notes](docs/reference/06-memory.md) any time.
- **Steer while he works.** What you write meanwhile he reads after his current
  step, or at once with **Send now**.
- **For scripts.** `kremo run --output-format json` prints the result as JSON.
- **Sessions per project,** stored locally in SQLite under `.kremo/`.
- **Skills by Altumptic,** built in: code review, debugging, interface design,
  authorized bug bounty work and more.
- **MCP servers in one click.** A [catalog](docs/integrations/01-mcps.md) of
  recommended ones, search in the official MCP registry, sign-in in your browser
  and import from Claude, Cursor, VS Code or OpenCode. In the terminal it is
  `kremo mcp`. When the agent wants to connect a server it asks you first.
- **LSP, skills, hooks and plugins.**
- **No telemetry.** The provider catalog is embedded; nothing is fetched unless
  you ask for it.

## Install

Windows: take the installer from
[Releases](https://github.com/Altumptic/Kremo/releases/latest). It has the
desktop app and, beside it, `kremo.exe` for the terminal. For Linux and macOS
there is the terminal app. Nothing is signed yet, so Windows and macOS ask before the first start:
compare the file with `SHA256SUMS` first.
[More](docs/01-installation.md).

## Build

```bash
git clone https://github.com/Altumptic/Kremo.git
cd Kremo
CGO_ENABLED=0 go build -o kremo .
```

The desktop app and notes for users coming from Crush are in
[Installation](docs/01-installation.md). More in [`docs/`](docs/index.md).

## Status

Early. Releases are not signed yet, and the Strata 1.2 self-assessment is
pending ([checklist](STRATA-CHECKLIST.md)). Security reports:
[SECURITY.md](SECURITY.md).

## Support

Kremo is free. If it saves you time, you can support its author, Altumptic (the
fear078), on [Ko-fi](https://ko-fi.com/thefear).

## License and origin

Kremo is a modified version of [Crush](https://github.com/charmbracelet/crush)
by Charmbracelet, Inc., and is **source-available, not open source**: it is
distributed under [FSL-1.1-MIT](LICENSE.md), which forbids competing commercial
use and turns into MIT two years after each version's release. Altumptic is not
affiliated with or endorsed by Charmbracelet. See [NOTICE](NOTICE.md).
