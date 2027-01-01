---
title: Your Own Commands and Agents
summary: Keep requests you repeat as slash commands, and instructions for helpers as agents.
description: Write custom commands and subagents as Markdown files for one project or for every project, and call them in the terminal and in the desktop app.
tags: commands, agents, subagents, slash commands
---

Commands and agents are Markdown files. The desktop app edits them under
**Skills**, and both the terminal and the app use the same files.

## Commands

A command is a request you repeat often. Its file name is the name of the
command:

| Folder                       | Where it works  |
| ---------------------------- | --------------- |
| `.kremo/commands/`           | In this project |
| `~/.config/kremo/commands/`  | Everywhere      |

```markdown
Write release notes for $VERSION from the commits since the last tag.
```

Kremo asks for the value of every word like `$VERSION` before it sends the
request. In the app, type `/` and the name. In the terminal, press `/` and pick
the command from the list.

## Agents

An agent is a helper with instructions of its own. Kemchyk hands it a part of
the work when the task fits its description. It works in a context of its own
and reports back.

| Folder                     | Where it works  |
| -------------------------- | --------------- |
| `.kremo/agents/`           | In this project |
| `~/.config/kremo/agents/`  | Everywhere      |

```markdown
---
description: Reviews changes for bugs and missing tests
access: read
model: anthropic/claude-sonnet-5-6
---

You review code. Look for bugs first, then for missing tests. Name the file and
the line of each finding.
```

Everything between the `---` lines is optional:

- `description` tells Kemchyk when to call the agent.
- `access` is `read` by default. With `write` the agent may also change files.
- `model` is `provider/model`. Without it the agent uses the model of the chat.

An agent of the project replaces one of the same name kept for everywhere. In
plan mode every agent only reads.

To call an agent yourself, pick `agent:reviewer` from the same list as the
commands, or name it in a message.
