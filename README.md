# Kremo

<p align="center"><img width="220" alt="Kemchyk, the agent of Kremo, in an embroidered belt" src="brand/kremo.webp" /></p>

<p align="center">A local-first AI coding assistant for your terminal and desktop,
by <a href="https://github.com/Altumptic">Altumptic</a>.</p>

<p align="center"><b>NO-TELEMETRY · LOCAL-FIRST · FAIL-CLOSED</b></p>

![The desktop app: Kemchyk has fixed two bugs and shows the changes](docs/img/desktop.png)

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
  (<kbd>Ctrl+J</kbd>) with the changes, files, a terminal and a browser.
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
  desktop app interface language, text size, chat width, sounds, sleep and more.
- **Plan first.** In *Plan* mode Kemchyk studies the project, changes nothing and
  waits until you agree.
- **Undo.** Roll back any step: the files, the messages, or both. Your text
  returns to the editor, so you can change it and send it again
  ([sessions](docs/advanced/01-sessions.md#undoing-a-step)).
- **Your own commands and agents,** as Markdown files, called with `/`
  ([how](docs/configuration/09-agents.md)).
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

## Build

```bash
git clone https://github.com/Altumptic/Kremo.git
cd Kremo
CGO_ENABLED=0 go build -o kremo .
```

The desktop app and notes for users coming from Crush are in
[Installation](docs/01-installation.md). More in [`docs/`](docs/index.md).

## Status

Early. There are no signed releases yet, and the Strata 1.2 self-assessment is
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
