# Kremo

<p align="center"><img width="220" alt="Kremo mascot in an embroidered belt" src="brand/kremo.webp" /></p>

<p align="center">A local-first AI coding assistant for your terminal and desktop,
by <a href="https://github.com/Altumptic">Altumptic</a>.</p>

<p align="center"><b>NO-TELEMETRY · LOCAL-FIRST · FAIL-CLOSED</b></p>

## What it does

- **Bring your own key.** Any OpenAI- or Anthropic-compatible endpoint,
  including Ollama and LM Studio on localhost. No accounts.
- **Terminal and desktop.** A TUI, and a Tauri desktop app with a quick widget
  (<kbd>Alt+Space</kbd>) and a command palette (<kbd>Ctrl+K</kbd>).
- **Sessions per project,** stored locally in SQLite under `.kremo/`.
- **MCP, LSP, skills, hooks and plugins.** When the agent wants to connect an
  MCP server it asks you first.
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

## License and origin

Kremo is a modified version of [Crush](https://github.com/charmbracelet/crush)
by Charmbracelet, Inc., and is **source-available, not open source**: it is
distributed under [FSL-1.1-MIT](LICENSE.md), which forbids competing commercial
use and turns into MIT two years after each version's release. Altumptic is not
affiliated with or endorsed by Charmbracelet. See [NOTICE](NOTICE.md).
