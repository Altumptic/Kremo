---
title: Getting Started
summary: Go from zero to your first prompt in about two minutes.
description: Install Kremo, choose a model, send your first prompt, and connect your own provider in about two minutes.
tags: getting-started, setup, models, providers, terminal
---

Install [Kremo](/installation) first, any method you like, then come back here :D

## 1. Pick a model

Run `kremo` and the model picker shows up on first launch. Choose a provider
and paste its API key, or point Kremo at a local server such as Ollama or LM
Studio (see [Local models](/providers/local)). Press <kbd>ctrl+l</kbd> to bring
the picker back at any time.

## 2. Say hello

Type a prompt and hit <kbd>enter</kbd>. At the bottom of the screen is your
prompt box — and if you'd rather write a longer message in your editor of
choice, <kbd>ctrl+o</kbd> opens it in `$EDITOR`.

![Kremo doing its thing](/img/kremo/main-page.png)

Let's have Kremo build something. A small CLI that uses
[Lip Gloss](http://github.com/charmbracelet/lipgloss) and gives you random
facts about pigeons:

```md
Let's design a small CLI in Go with lipgloss that has some neat facts
on pigeons and then renders a random one whenever the CLI is ran
```

### The permission popup

What you'll notice pretty quickly is the permission popup. By default, Kremo
asks for your permission before running tool calls — file writes, edits, and
most commands need your consent first. Switch between the options with the
arrow keys, approve for the session or just once, or deny. (Impatient? See
[Permissions](/configuration/permissions) for auto-approving the safe
stuff.)

The `bash` tool additionally runs a small set of read-only commands (`ls`,
`pwd`, `git status`, `git log`, …) without prompting. Kremo parses the command
to decide, and anything it doesn't recognize as read-only falls back to the
normal permission prompt: a redirection, a variable assignment, a command
substitution, a pipeline, or an argument that mutates state (`git branch -D`,
`git remote set-url`).

This check is best effort. It's there to stop the agent from breaking something
by accident, not to contain malicious code. If you don't trust a repository, run
Kremo in a container or VM.

![Permission popup](/img/kremo/permissions.png)

### Queue it up

Kremo busy? No problem — write out your message and hit <kbd>enter</kbd> and
it goes into a queue, sent to Kremo whenever it becomes free next:

```md
Can you make sure you use some gorgeous #0BC161 in the CLI?
It matches the plumage of some pigeons :)
```

![Queued messages](/img/kremo/queued.png)

## Bring your own provider

Not a Hyper person? No problem. You can also use Kremo with many other
providers such as Anthropic, OpenAI, Gemini, OpenRouter and so on:

1. Press <kbd>ctrl+l</kbd> to open the model picker.
2. Choose the provider of your choice.
3. Paste your API key.

Kremo also automatically detects [provider API keys](/providers) from your
environment, so you have something like for your fav provider you won't be
asked to paste it:

<code-group>

```bash title="kremorc"
export HYPER_API_KEY="sk-hyper-xxxxxxxxxxxxxxxxxxxxxxxx"
```

```json title="kremo.json"
{
  "env": {
    "HYPER_API_KEY": "sk-hyper-xxxxxxxxxxxxxxxxxxxxxxxx"
  }
}
```

</code-group>

See [Providers](/providers) for the full story, including
[local models](/providers/local).
