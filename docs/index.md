---
title: Remember Your first Iskro?
summary: Iskro is a terminal-based coding agent that wires your tools, code, and workflows into your LLM of choice.
description: Your new coding bestie, now available in your favourite terminal.
tags: iskro, terminal, coding-agent, llm, cli, tui
---

<callout type="note">
This site was designed for both humans and agents' [llms.txt](/llms.txt)/[llms-full.txt](/llms-full.txt).
</callout>

## Features

- **Multi-Model:** choose from a wide range of LLMs or add your own via OpenAI- or Anthropic-compatible APIs
- **Flexible:** switch LLMs mid-session while preserving context
- **Session-Based:** maintain multiple work sessions and contexts per project
- **LSP-Enhanced:** Iskro uses LSPs for additional context, just like you do
- **Extensible:** add capabilities via MCPs (`http`, `stdio`, and `sse`)
- **Channel-Ready:** MCP servers can push real-time events into your session via [Claude Channels](https://code.claude.com/docs/en/channels-reference) — CI failures, webhooks, and more, acting on them without you typing a thing
- **Works Everywhere:** first-class support in every terminal on macOS, Linux, Windows (PowerShell and WSL), Android, FreeBSD, OpenBSD, and NetBSD

## Installation

Iskro is a single binary. Build it as described in
[Installation](/installation), then run `iskro` and pick your provider.

Questions and bugs: [GitHub issues](https://github.com/Altumptic/Iskro/issues).
