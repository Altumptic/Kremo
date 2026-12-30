---
title: Logging
summary: Read project logs, follow live output, and increase diagnostic detail when something goes wrong.
description: Locate Kremo project logs and use kremo logs with --tail and --follow, or enable detailed agent and LSP logging with --debug, option debug, and option debug-lsp.
tags: Logging, kremo logs, debug, debug-lsp
---

Sometimes you need to look at logs. Luckily, Kremo logs all sorts of
stuff. Logs are stored in `./.kremo/logs/kremo.log` relative to the project.

The CLI also contains some helper commands to make perusing recent logs easier:

```bash
# Print the last 1000 lines
kremo logs

# Print the last 500 lines
kremo logs --tail 500

# Follow logs in real time
kremo logs --follow
```

Want more logging? Run `kremo` with the `--debug` flag, or enable it in your
`kremorc`:

<code-group>

```bash title="kremorc"
# kremorc
option debug true
option debug-lsp true
```

```json title="kremo.json"
{
  "options": { "debug": true, "debug_lsp": true }
}
```

</code-group>

