---
title: Orchestrator
summary: Let a strong model think and a cheaper one do the work.
description: Pair the chat's model with a cheaper worker model that reads, edits and tests for it, and see what the pairing saved.
tags: orchestrator, worker model, subagents, cost, tokens, savings
---

A strong model is worth its price when it decides, and wasted when it reads
long files. With the orchestrator on, the chat's model is the brain: it plans,
writes exact briefs and checks the results. A cheaper model, the worker, does
the reading, editing and testing in its helpers.

![The brain and the worker in the desktop app](../img/desktop-orchestrator.png)

## Turn it on

- **Desktop app:** click the model under the message field, turn on
  **Orchestrator** and choose the **Worker**.
- **Terminal:** press <kbd>Ctrl+P</kbd> and pick **Orchestrator**. The worker is
  also the third list of the model dialog (<kbd>Alt+P</kbd>, then
  <kbd>Tab</kbd>).
- **Config:**

<code-group>

```bash title="iskrorc"
model large anthropic/claude-opus-5-6
model worker deepseek/deepseek-chat
option orchestrator true
```

```json title="iskro.json"
{
  "models": {
    "large": { "provider": "anthropic", "model": "claude-opus-5-6" },
    "worker": { "provider": "deepseek", "model": "deepseek-chat" }
  },
  "options": { "orchestrator": true }
}
```

</code-group>

Any two models work, from different providers too, a local one included.
Without a worker of its own the orchestrator uses the small model. It rests
while the worker is the same model as the chat's or is not available.

## What goes where

The chat's model keeps what needs judgement, and small jobs that a brief would
cost more than. The worker gets a whole piece of work at a time. An agent of
your own that names its model keeps that model, and the chat's model can still
ask for a stronger one where a piece needs it. When the worker stops answering,
the chat's model takes the piece back and tells you.

## What it saves

**Saved** is an estimate: what the helpers' tokens would have cost at the price
of the chat's model, less what they did cost. Where a provider gives no prices,
there is nothing to compare, so nothing is shown. The app shows it beside the
message field, the terminal in the sidebar, and both in the
[activity calendar](/reference/activity).
