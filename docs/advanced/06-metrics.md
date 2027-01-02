---
title: Metrics
summary: Iskro collects none.
description: Iskro sends no usage metrics, analytics or device identifiers.
tags: Metrics, telemetry, privacy
---

Iskro sends no usage metrics, analytics or device identifiers. The telemetry
code inherited from upstream is replaced with functions that do nothing, see
[`internal/event`](https://github.com/Altumptic/Iskro/tree/main/internal/event).

Network requests go where you point them: your model provider, your MCP
servers, and the web tools you allow the agent to use. The provider catalog is
embedded and is fetched only when you set `CATWALK_URL`.
