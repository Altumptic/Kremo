---
title: Activity
summary: A calendar of what you used each day.
description: See tokens, cost and requests by day, model and project in the desktop app, in the terminal and with kremo activity.
tags: activity, kremo activity, tokens, cost, usage, calendar, statistics
---

![The calendar in the desktop app](../img/desktop-activity.png)

The calendar shows a year of days, the brighter the busier, for this project or
for all of them, by tokens, cost or requests. The arrows beside the year turn
back to the first day there is a record of, and a line sums up all the time
since then. Below it are the totals, the days
in a row, and the busiest models and projects.

- **Desktop app:** **Activity** in the sidebar.
- **Terminal:** <kbd>Ctrl+P</kbd>, then **Activity**. The arrows choose a day,
  <kbd>Enter</kbd> changes the measure, <kbd>Tab</kbd> switches between this
  project and all, <kbd>[</kbd> and <kbd>]</kbd> turn the years.

  ![The calendar in the terminal](../img/terminal-activity.png)

- **Command line:**

```bash
kremo activity                    # This project over the last year
kremo activity --year 2026        # An earlier year
kremo activity --all --by cost    # Every project, by cost
kremo activity --all --json       # As data for a script
```

Everything comes from the databases on your computer and stays there. Deleting
a session does not lower the counts.

## Switch it off

Turn **Activity** off in Settings, or press <kbd>o</kbd> in the terminal's
calendar. In `kremorc` it is:

```bash
option activity false
```

Kremo then keeps no more records and hides the page. What it kept before stays
on your computer and comes back when you switch it on again.

## What is counted

**Tokens** are the ones processed anew. Reading the cache repeats the same text
on every step and costs much less, so it is counted apart. Days before this
version are worked out from the saved messages, which did not always record how
much each request took.
