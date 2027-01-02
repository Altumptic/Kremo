---
title: Commands
summary: See which Iskro CLI behaviors change when client/server mode is enabled.
description: Compare iskro, login, run, logout, logs, acp, session, stats, and projects behavior, including local fallbacks, startup timing, and direct database reads.
tags: Commands, iskro run, iskro logout, iskro session, iskro stats, iskro projects
---

Most commands work the same with or without client/server mode. These are the
ones that don't:

| Command        | With `ISKRO_CLIENT_SERVER=1`                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------------- |
| `iskro`        | Connects to the server, and starts one if needed.                                                                     |
| `iskro run`    | Uses the server only if one is already running. Otherwise it runs locally, so a one-off prompt leaves nothing behind. |
| `iskro logout` | Same as `iskro`.                                                                                                      |
| `iskro logs`   | Shows the logs of the server and its clients too, together with the project's.                                        |
| `iskro acp`    | Same as `iskro`, so the threads in your editor and your Iskro windows share their projects.                           |

If a running server doesn't answer within a few seconds, `iskro run` stops with
an error instead of working locally. If the running server is an old version
with nothing open, `iskro run` replaces it with a new one.

`iskro logout` opens the current directory as a workspace while it runs, so it
can create a `.iskro` folder there.

`iskro session` goes through the server if one is already running, like
`iskro run`, and otherwise reads the project database straight from disk. Only
`iskro session vacuum` doesn't work in client/server mode. `iskro stats` and
`iskro activity` always read the databases from disk, so they work whether a server is running or not.

