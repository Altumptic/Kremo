---
title: Global context files
summary: Give every Iskro project the same baseline instructions without repeating yourself.
description: Manage global ISKRO.md and AGENTS.md context files, add custom context paths, and exclude files with Gitignore-style .iskroignore rules.
tags: Global context files, ISKRO.md, AGENTS.md, .iskroignore
---

Iskro automatically includes two files for cross-project instructions. Think of
these are personal additions to the system prompt.

- `~/.config/iskro/ISKRO.md`: Iskro-specific rules that would confuse other
  agentic coding tools. If you only use Iskro, this is the only one you need to
  edit.
- `~/.config/AGENTS.md`: generic instructions that other coding tools might
  read. Avoid referring to Iskro-specific features or workflows here. You
  probably only care about this if you use multiple agentic coding tools and
  want to share instructions between them.

You can customize these paths with `option global-context-path`. Repeat the
command to add multiple paths:

<code-group>

```bash title="iskrorc"
# Load a single markdown file.
option global-context-path "~/path/to/custom/context/file.md"

# Recursively load all Markdown files in the folder.
option global-context-path "/full/path/to/folder/of/files/"
```

```json title="iskro.json"
{
  "options": {
    "global_context_paths": [
      "~/path/to/custom/context/file.md",
      "/full/path/to/folder/of/files/"
    ]
  }
}
```

</code-group>

Setting any global context path replaces the two defaults above, so add them
back too if you still want them. `option reset global-context-path` clears
paths added earlier, for example by a sourced base config.

## Project Context Files

In each project, Iskro also reads well-known context files from the working
directory, including `AGENTS.md`, `ISKRO.md`, `CLAUDE.md`, `GEMINI.md`,
`.cursorrules`, `.github/copilot-instructions.md`, `CLAUDE.local.md`, and
`ISKRO.local.md`. To have it read more, add paths with
`option context-path`. These add to the defaults rather than replacing them:

<code-group>

```bash title="iskrorc"
option context-path docs/CONVENTIONS.md
```

```json title="iskro.json"
{
  "options": { "context_paths": ["docs/CONVENTIONS.md"] }
}
```

</code-group>

### Ignoring Files

Iskro respects `.gitignore` files by default, but you can also create a
`.iskroignore` file to specify additional files and directories that Iskro
should ignore. This is useful for excluding files that you want in version
control but don't want Iskro to consider when providing context.

The `.iskroignore` file uses the same syntax as `.gitignore` and can be placed
in the root of your project or in subdirectories.

