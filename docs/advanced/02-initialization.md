---
title: Initialization
summary: Generate the project context Iskro needs to work better in future sessions.
description: Use Iskro initialization to analyze your codebase and write a context file, choosing AGENTS.md by default or a custom name and location with initialize-as.
tags: Initialization, AGENTS.md, initialize-as, context file
---

When you initialize a project, Iskro analyzes your codebase and creates
a context file that helps it work more effectively in future sessions. By
default, this file is named `AGENTS.md`, but you can customize the name and
location with the `initialize-as` option:

<code-group>

```bash title="iskrorc"
# iskrorc
option initialize-as AGENTS.md
```

```json title="iskro.json"
{
  "options": { "initialize_as": "AGENTS.md" }
}
```

</code-group>

This is useful if you prefer a different naming convention or want to place the
file in a specific directory (e.g., `ISKRO.md` or `docs/LLMs.md`). Iskro will
fill the file with project-specific context like build commands, code patterns,
and conventions it discovered during initialization.

