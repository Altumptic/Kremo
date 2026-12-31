---
name: bug-bounty
description: Use for authorized security testing, such as a bug bounty program, a pentest or the user's own app. Covers scope, recon, testing, validating a finding and writing the report.
metadata:
  author: Altumptic
---

# Bug bounty

The aim is a finding that a triager can reproduce and that matters to the
company. Ten weak reports are worth less than one of those.

## 1. Scope comes first

Send nothing to a target before these are written down, in `scope.md` in the
project:

- the program or the written permission, with a link;
- what is in scope and what is excluded, copied word for word;
- the rules: request rate, forbidden tests, required headers, test accounts.

Ask the user for whatever is missing. Before each new host, check it against
the list. A host that is not covered is out, even if it clearly belongs to the
same company. A redirect or an asset found in recon does not widen the scope.

Never do these, whatever the program says: denial of service, social
engineering, touching other people's data, staying in a system after the proof.

## 2. Recon

1. Start without touching the target: certificate logs, the program's own
   docs, public code, old versions of pages.
2. List what is alive, what it runs, and who can reach it.
3. Read the JavaScript of the app: routes, API hosts, feature flags, roles.
4. Walk through the app as a user, with two accounts of different roles, and
   note each request that changes something or returns someone's data.

Rank by what an attacker would want: money, accounts, private data, then admin
functions. New and rarely used features come before the login page.

## 3. Test one idea at a time

Write down the idea as "as A, I can do B, though only C should". Then:

| Where | What to try |
| --- | --- |
| IDs in requests | the same request from the second account, or with none |
| Roles | calls of the admin UI with a normal user's session |
| Steps in a flow | skipping, repeating, reordering, two at the same moment |
| Prices, amounts, counts | negative, zero, huge, another currency |
| URLs the server loads | your own listener first, then what it can reach |
| Input shown to others | whether it runs as markup, in which context |
| Sign-in, reset, OAuth | reused tokens, changed host or redirect, other user |
| Uploads | type, name and path as the server sees them, not the form |
| Files and errors | source maps, backups, stack traces, open buckets |

Keep to the allowed rate, and use one request where one is enough. Stop at the
first proof: one record of your own second account shows the hole as well as a
thousand of strangers'. If you see someone's real data, stop, save nothing more
than needed, and tell the user.

## 4. Try to kill the finding

It is a finding only if every answer is yes:

- Is the asset in scope, and the kind of bug not on the excluded list?
- Does it work again from a clean session?
- Can a real attacker get there, without rights they would not have?
- Does something bad follow, which you have shown and not assumed?
- Is it a bug, not documented behaviour?

A missing header, a version number or a scanner line alone is not a finding.
If a bug is weak alone, look for one more that makes it matter, still in scope.

## 5. Report

```markdown
# <What an attacker can do> in <where>

**Asset:** ...   **Severity:** ... (CVSS vector and one line why)

## Summary
Two or three sentences: the flaw, who can use it, what they get.

## Steps
1. Numbered, with exact requests, from two fresh test accounts.

## Impact
What was shown. Mark clearly what follows but was not tested.

## Fix
The check that is missing, and where.
```

Cut tokens, cookies and personal data out of requests and screenshots. Claim
only the severity that was proven. Show the report to the user: sending it is
their decision. Afterwards list what was left behind on the target, such as
test accounts and files, so that it can be removed.
