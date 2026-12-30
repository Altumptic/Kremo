---
title: Commands
summary: See which Kremo CLI behaviors change when client/server mode is enabled.
description: Compare kremo, login, run, logout, logs, acp, session, stats, and projects behavior, including local fallbacks, startup timing, and direct database reads.
tags: Commands, kremo run, kremo logout, kremo session, kremo stats, kremo projects
---

Most commands work the same with or without client/server mode. These are the
ones that don't:

| Command        | With `KREMO_CLIENT_SERVER=1`                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------------- |
| `kremo`        | Connects to the server, and starts one if needed.                                                                     |
| `kremo login`  | Same as `kremo`.                                                                                                      |
| `kremo run`    | Uses the server only if one is already running. Otherwise it runs locally, so a one-off prompt leaves nothing behind. |
| `kremo logout` | Same as `kremo`.                                                                                                      |
| `kremo logs`   | Shows the logs of the server and its clients too, together with the project's.                                        |
| `kremo acp`    | Same as `kremo`, so the threads in your editor and your Kremo windows share their projects.                           |

If a running server doesn't answer within a few seconds, `kremo run` stops with
an error instead of working locally. If the running server is an old version
with nothing open, `kremo run` replaces it with a new one.

`kremo logout` opens the current directory as a workspace while it runs, so it
can create a `.kremo` folder there.

`kremo session` goes through the server if one is already running, like
`kremo run`, and otherwise reads the project database straight from disk. Only
`kremo session vacuum` doesn't work in client/server mode. `kremo stats` always
reads the databases from disk, so it works whether a server is running or not.

