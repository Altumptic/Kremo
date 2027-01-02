---
title: Passcode and Screen Lock
summary: Lock the screen with Ctrl+L and encrypt chats, settings, and keys on disk.
description: Set an optional passcode for Iskro, lock the terminal or desktop app while the agent keeps working, unlock a server, and learn what is and is not encrypted.
tags: Passcode, Lock, Encryption, Privacy, ISKRO_PASSCODE
---

A passcode is optional. With one set, <kbd>ctrl+l</kbd> hides Iskro behind a
lock screen, and what Iskro stores on this computer is encrypted. The agent
keeps working behind the lock. Its questions wait until you unlock.

**A forgotten passcode cannot be recovered, and neither can the data it
protects.**

## Set it

- In the terminal, press <kbd>ctrl+l</kbd> and choose one, or run
  `iskro passcode set`.
- In the desktop app, open Settings, then Passcode. There you can also have
  the app lock itself after 1, 5 or 60 minutes without you.

The passcode belongs to the computer, so the terminal and the desktop app share
it. Change it with `iskro passcode set`, and turn it off, which decrypts
everything, with `iskro passcode off`.

## Lock and unlock

Press <kbd>ctrl+l</kbd>, then type the passcode to come back. After several
wrong ones in a row Iskro makes you wait. While the interactive terminal of a
session has the keyboard, <kbd>ctrl+l</kbd> goes to the program in it.

Iskro also asks for the passcode when it starts. Without a terminal to ask on,
it takes the passcode from the environment and removes it from there, so
commands the agent runs do not see it:

```bash
ISKRO_PASSCODE=... iskro run "Summarize this repository"
```

## What is encrypted

| Encrypted                              | Not encrypted                           |
| -------------------------------------- | --------------------------------------- |
| Chats and history of every project     | Your project's files                    |
| Saved settings, keys and sign-ins      | `iskrorc` and `iskro.json` you write    |
| The list of projects                   | Skills, plugins, and themes             |
|                                        | [Logs](/advanced/logging)               |

A project that another Iskro has open follows when it is opened next.

The key is made from the passcode with Argon2id, chats are encrypted with
Adiantum, and the rest with XChaCha20-Poly1305. The key stays in the memory of
Iskro while the screen is locked, because the agent needs it to go on. So the
lock keeps people away from the screen and from the files, but not a program
that already runs as you. Quit Iskro to drop the key.
