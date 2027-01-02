---
title: Strata levels
summary: Choose how much model, context and tooling every message gets.
description: Four levels of the agent, from a light model with one tool to a top model with every tool and subagents that verify. They work with any provider and model.
tags: strata, levels, base, ridge, peak, summit, reasoning effort, context, tokens, cost
---

![The levels in the desktop app](../img/desktop-strata.png)

A level decides what a message gets: which model answers, how hard it thinks,
how much of the chat and the project it reads, and which tools it holds. A
question about a word needs none of what an audit needs, and you pay for
everything sent.

| Level                | For                                                                            | Request | Thinking | Tools                                             |
| -------------------- | ------------------------------------------------------------------------------ | ------- | -------- | ------------------------------------------------- |
| **STRATA-01 BASE**   | Quick questions, translation, small edits to text, logs                        | 4K      | Least    | Reading files                                     |
| **STRATA-02 RIDGE**  | Daily coding, changes to a file or a few, tests                                | 12K     | Medium   | A few, the rest when a task needs them            |
| **STRATA-03 PEAK**   | Hard architecture, security audits, bugs nobody can place                      | 32K     | High     | All of Iskro's, MCP servers' when they fit        |
| **STRATA-04 SUMMIT** | Systems from scratch, deep audits, big migrations                              | None    | Maximum  | All, MCP servers and subagents that verify        |

Without a level a message goes to the chat's model with its own settings and
every tool, which is how Iskro starts.

## Choose a level

- **Desktop app:** the **Strata** button beside the model under the message
  field, or `/base`, `/ridge`, `/peak`, `/summit` and `/strata-off` in a message.
- **Terminal:** press <kbd>Ctrl+P</kbd> and pick **Strata Level**.

  ![The levels in the terminal](../img/terminal-strata.png)

- **One prompt:** `iskro run --strata peak "Find why the login fails"`. A model
  or an effort named in the same command wins over the level's.
- **Config:**

<code-group>

```bash title="iskrorc"
option strata ridge
```

```json title="iskro.json"
{
  "options": { "strata": "ridge" }
}
```

</code-group>

A change of level applies from the next message. A change of the model that
answers applies at once: see [switching models](../providers/index.md#switching-models-in-a-chat).

## Models

Every provider and model works, a local one included. BASE runs on your small
model, the others on the chat's. Each level can have a model of its own: in the
app and the terminal choose it from the list of models while the level is on, or
write it down:

```bash title="iskrorc"
model base   ollama/llama3.3
model ridge  deepseek/deepseek-chat
model peak   anthropic/claude-opus-5-6
model summit anthropic/claude-opus-5-6
```

Models name their levels of thinking differently and some have none. A level
takes the nearest one the model has, and leaves a model that can't think as it
is. When a level's own model is not available, the one it would use without it
answers, and both screens say so.

## How a level keeps to its size

- **The chat.** When the chat is longer than the level allows, the older part
  goes as a short state: what was asked, which files changed, how it ended. The
  chat itself stays whole, and a higher level reads all of it again.
- **The tools.** RIDGE starts with the tools for reading, editing and running.
  PEAK has all of Iskro's. Descriptions of your MCP servers' tools can outweigh
  the chat itself, so on both levels they stay away when they are long. Vatra
  takes out what the task needs and keeps it for the rest of the chat.
- **The project.** PEAK looks for the parts of the project that match the
  message and reads those first. The search runs on your computer and leaves out
  secrets and what Git ignores.

The size is a target for what Iskro sends. A message that is longer by itself
goes whole, and so does what you attach to it.
