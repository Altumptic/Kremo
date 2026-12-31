---
name: debugging
description: Use when something fails, crashes, hangs, is slow or gives a wrong result and the cause is not known yet, including tests that fail only sometimes.
metadata:
  author: Altumptic
---

# Debugging

Fix the cause, not the place where it hurts. No change before you can explain
the failure.

1. **Reproduce it.** Get one command that fails. Write down the exact message
   and the versions. If it fails only sometimes, run it in a loop and count.
2. **Read the whole error**, the first one most of all: later ones often follow
   from it. Open the line it names.
3. **Ask what changed:** `git log` and `git diff` around the area, then
   dependencies, configuration, data, environment. If it once worked and the
   check is quick, use `git bisect`.
4. **Halve the distance.** Check a value in the middle between good input and
   bad output, then go on in the half that is wrong. Trust what you print, not
   what the name of a variable promises.
5. **State the cause in one sentence** that explains every symptom, also why it
   worked elsewhere. Then predict something new from it and check that. If the
   prediction fails, the cause is wrong: go back, do not add a patch.
6. **Write the test that fails**, then the smallest fix. See the test pass, and
   the tests around it.
7. **Look for siblings:** the same mistake elsewhere in the code.

## Kinds of trouble

- **Fails only sometimes:** order of tests, shared state, time, ports, real
  concurrency. Waiting longer hides it. Wait for the condition instead.
- **Hangs:** get a stack dump of all threads and see who waits for whom.
- **Slow:** measure first, change the one biggest cost, measure again.
- **Only on another machine:** compare versions, line endings, path
  separators, locale, rights, free disk space.

After three fixes that did not work, stop: the picture of the system is wrong.
Tell the user what is known, what was ruled out, and what you would check next.

Take out the prints and temporary files before you finish. Report the cause,
the fix, and how it was checked.
