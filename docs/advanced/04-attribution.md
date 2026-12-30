---
title: Attribution Settings
summary: Control when and how Kremo signs the commits and pull requests it creates.
description: Choose an attribution trailer for Git commits, keep the default assisted-by line, select co-authored-by or none, and toggle the generated-with message.
tags: Attribution Settings, trailer_style, generated_with, Git commits
---

By default, Kremo adds attribution information to Git commits and pull requests
it creates. You can customize this behavior with `option` commands:

<code-group>

```bash title="kremorc"
option attribution-trailer-style co-authored-by
option attribution-generated-with true
```

```json title="kremo.json"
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
  - `assisted-by`: Adds `Assisted-by: Kremo:[ModelID]` as specified in [the convention](https://docs.kernel.org/process/coding-assistants.html#attribution)
  - `co-authored-by`: Adds `Co-Authored-By: Kremo <noreply@altumptic.com>`
  - `none`: No attribution trailer
- `generated_with`: When true (default), adds `💘 Generated with Kremo` line to
  commit messages and PR descriptions

