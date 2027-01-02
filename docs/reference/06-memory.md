---
title: Memory
summary: Notes Vatra keeps from one chat to the next.
description: Ask Vatra to remember something, see and delete its notes in the desktop app or with iskro memory, and turn the memory off.
tags: memory, iskro memory, remember, forget, notes, preferences
---

Say "remember that I like short answers", and every later chat starts with it.
Vatra also notes your corrections, and what took effort to find out about a
project, such as how to run its tests.

There are two lists. Notes about you apply in every project. Notes about a
project stay with it. A note is one fact of up to 400 characters, and a list
holds 60. Vatra refuses to note passwords and keys.

- **Desktop app:** Settings, **Memory**. Read the notes, forget one, or turn the
  memory off.
- **Terminal:** ask Vatra, or use `iskro memory`.

```bash
iskro memory
iskro memory add "Run the tests with task test"
iskro memory add --user "I like short answers"
iskro memory forget "Run the tests with task test"
```

To turn it off in `iskrorc`:

```bash
option memory false
```

The notes are two files named `memory.md`, in the data directory of Iskro and of
the project. With a [passcode](/advanced/passcode) they are encrypted like
your chats.
