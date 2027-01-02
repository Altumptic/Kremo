---
title: Attribution Settings
summary: Control when and how Iskro signs the commits and pull requests it creates.
description: Choose an attribution trailer for Git commits, keep the default assisted-by line, select co-authored-by or none, and toggle the generated-with message.
tags: Attribution Settings, trailer_style, generated_with, Git commits
---

By default, Iskro adds attribution information to Git commits and pull requests
it creates. You can customize this behavior with `option` commands:

<code-group>

```bash title="iskrorc"
option attribution-trailer-style co-authored-by
option attribution-generated-with true
```

```json title="iskro.json"
{
  "options": {
    "attribution": {
      "trailer_style": "co-authored-by",
      "generated_with": true
    }
  }
}
```

</code-group>

- `trailer_style`: Controls the attribution trailer added to commit messages
  (default: `assisted-by`)
  - `assisted-by`: Adds `Assisted-by: Iskro:[ModelID]` as specified in [the convention](https://docs.kernel.org/process/coding-assistants.html#attribution)
  - `co-authored-by`: Adds `Co-Authored-By: Iskro <noreply@altumptic.com>`
  - `none`: No attribution trailer
- `generated_with`: When true (default), adds `💘 Generated with Iskro` line to
  commit messages and PR descriptions

