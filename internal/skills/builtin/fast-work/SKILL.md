---
name: fast-work
description: Use for a large or slow task, such as a change across many files, a long build or test suite, or broad research, to finish sooner without checking less.
metadata:
  author: Altumptic
---

# Fast work

Time goes into waiting and into doing things twice. Cut those, not the checks.

## Ask for everything at once

- Calls that do not need each other's result go into one message: several
  `view`, `grep` and `glob` together.
- Find with `grep` or `lsp_symbols`, then read only that part of a large file.
- Join quick shell commands into one `bash` call and print only what you need.

## Do not wait

- Start a build, a server or a long suite with `run_in_background`, go on with
  something else, then read `job_output`. Stop what you started with
  `job_kill`.
- Run independent parts of a suite at the same time, but no more of them than
  the machine has cores for, and never two that write to the same place.

## Check in rings

1. While editing: the one test, the one package, the type checker.
2. When a part is done: the tests of everything that uses it.
3. Before you say it is finished: the whole suite, once.

## Share the work

Give independent questions to `agent`, several in one message. Each brief
stands alone: the goal, where to look, what is known, and the form of the
answer. Agents that write must not touch the same files. Do not repeat what an
agent is already doing, and check its result before you rely on it. For a
handful of calls, do it yourself.

## The same change in many places

List all the places first. Do two by hand, so that you know the exceptions.
Script the rest, read the diff, and search again for what is left.

## Do not go in circles

Keep the plan in `todos`. Write down each command that works. If the same thing
fails twice, change the approach instead of the wording.
