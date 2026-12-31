---
name: code-review
description: Use when the user asks to review code, a diff, a branch or a pull request, or to check a change before it is committed.
metadata:
  author: Altumptic
---

# Code review

Find what would break for a user. Style belongs to the formatter.

## Read before judging

1. Get the whole change: `git diff` against the base branch, and untracked
   files. Say what you reviewed.
2. Find out what it is for: the task, the commit messages, the tests.
3. Open the changed functions in full, not just the diff lines. Then their
   callers: `lsp_references`, or `grep` where there is no language server.

## Look for

- **Broken promises:** callers that relied on the old behaviour, a changed
  default, a renamed field in stored data or an API.
- **Edges:** empty, missing, one, very many, duplicates, not ASCII, time zones.
- **Failure:** errors swallowed or reported as success, a half-written state,
  cleanup that does not run, retries that do the thing twice.
- **Concurrency:** shared state without a lock, a check and a use with a gap
  between them, work that outlives its owner.
- **Security:** input that reaches a query, a shell, a path or a page; a
  missing permission check; secrets in code or logs.
- **What is missing:** the second place that needed the same change, the
  migration, the test that would have failed before.

## Prove it

For every suspicion, name the input and the wrong result. If you cannot, read
on or run it: a small test is better than an argument. Drop what does not hold
up. Say "I did not verify this" where that is so.

## Answer

The worst first. For each: `file:line`, what goes wrong and when, and the
smallest fix. Mark clearly what must be fixed before merging and what is
optional. If you found nothing, say that and what you checked. Do not pad the
list, and change the code only if asked.
