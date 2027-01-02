---
title: Logging
summary: Read project logs, follow live output, and increase diagnostic detail when something goes wrong.
description: Locate Iskro project logs and use iskro logs with --tail and --follow, or enable detailed agent and LSP logging with --debug, option debug, and option debug-lsp.
tags: Logging, iskro logs, debug, debug-lsp
---

Sometimes you need to look at logs. Luckily, Iskro logs all sorts of
stuff. Logs are stored in `./.iskro/logs/iskro.log` relative to the project.

The CLI also contains some helper commands to make perusing recent logs easier:

```bash
# Print the last 1000 lines
iskro logs

# Print the last 500 lines
iskro logs --tail 500

# Follow logs in real time
iskro logs --follow
```

Want more logging? Run `iskro` with the `--debug` flag, or enable it in your
`iskrorc`:

<code-group>

```bash title="iskrorc"
# iskrorc
option debug true
option debug-lsp true
```

```json title="iskro.json"
{
  "options": { "debug": true, "debug_lsp": true }
}
```

</code-group>

