---
title: Memory
summary: Notes Kemchyk keeps from one chat to the next.
description: Ask Kemchyk to remember something, see and delete his notes in the desktop app or with kremo memory, and turn the memory off.
tags: memory, kremo memory, remember, forget, notes, preferences
---

Say "remember that I like short answers", and every later chat starts with it.
Kemchyk also notes your corrections, and what took effort to find out about a
project, such as how to run its tests.

There are two lists. Notes about you apply in every project. Notes about a
project stay with it. A note is one fact of up to 400 characters, and a list
holds 60. Kemchyk refuses to note passwords and keys.

- **Desktop app:** Settings, **Memory**. Read the notes, forget one, or turn the
  memory off.
- **Terminal:** ask him, or use `kremo memory`.

```bash
kremo memory
kremo memory add "Run the tests with task test"
kremo memory add --user "I like short answers"
kremo memory forget "Run the tests with task test"
```

To turn it off in `kremorc`:

```bash
option memory false
```

The notes are two files named `memory.md`, in the data directory of Kremo and of
the project. With a [passcode](/advanced/passcode) they are encrypted like
your chats.
