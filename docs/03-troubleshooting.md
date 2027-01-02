---
title: Q&A
summary: Fix common Iskro problems such as clipboard copy and paste not working.
description: Troubleshoot Iskro clipboard copy and paste issues and mouse selection, rule out your config with --clean, and find where Iskro keeps its logs.
tags: troubleshooting, clipboard, logs, linux, clean
---

## Why is clipboard copy and paste not working?

Installing an extra tool might be needed on Unix-like environments.

| Environment         | Tool                     |
| ------------------- | ------------------------ |
| Windows             | Native support           |
| macOS               | Native support           |
| Linux/BSD + Wayland | `wl-copy` and `wl-paste` |
| Linux/BSD + X11     | `xclip` or `xsel`        |

## Why can't I select text with my mouse?

Iskro captures the mouse for clicks and scrolling. To let your terminal or tmux
handle selection and copy/paste instead, turn mouse capture off:

<code-group>

```bash title="iskrorc"
# iskrorc
option ui mouse false
```

```json title="iskro.json"
{
  "options": { "tui": { "mouse": false } }
}
```

</code-group>

## Is my config causing this?

Start Iskro with `--clean` to rule it out. It ignores all of your config,
plugins, skills, and context files for that run, and keeps nothing afterward.
See [Starting clean](/configuration#starting-clean).

```bash
iskro --clean
```

## Still stuck?

Logs are your friend: [Logging](/advanced/logging) covers `iskro logs`,
`--follow`, and `--debug`.

Questions and bugs: [GitHub issues](https://github.com/Altumptic/Iskro/issues).
