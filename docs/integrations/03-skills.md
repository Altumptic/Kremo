---
title: Agent Skills
summary: Package reusable instructions that Kremo can discover, invoke, and control.
description: Load Agent Skills from global and project directories, manage paths and disabled skills, invoke user commands, and control model invocation for custom instructions.
tags: Agent Skills, SKILL.md, user-invocable, disable-model-invocation
---

### Built-in Skills

Kremo comes with skills by Altumptic. The agent loads one when a task calls
for it:

| Skill              | For                                                       |
| ------------------ | --------------------------------------------------------- |
| `blood-browser`    | Reading, screenshotting and extracting from web pages     |
| `bug-bounty`       | Authorized security testing, from scope to report         |
| `code-review`      | Finding what a change breaks                              |
| `debugging`        | Getting from a failure to its cause                       |
| `fast-work`        | Finishing large tasks sooner without checking less        |
| `interface-design` | Interfaces that look deliberate and work for everyone     |

`jq`, `kremo-config` and `kremo-hooks` cover Kremo itself. The `blood-browser`
skill needs [Blood Browser](https://github.com/context-dot-dev/blood-browser)
on your `PATH`; without it the agent reads pages with its own `fetch`.

A skill of your own with the same name takes the place of a built-in one.

### Disabling Skills

You can prevent Kremo from using certain skills entirely. Disabled skills are
hidden from the agent, including builtin skills and skills discovered from
disk.

<code-group>

```bash title="kremorc"
option disable-skill kremo-config
```

```json title="kremo.json"
{
  "options": { "disabled_skills": ["kremo-config"] }
}
```

</code-group>

### Agent Skills

Kremo supports the [Agent Skills](https://agentskills.io) open standard for
extending agent capabilities with reusable skill packages. Skills are folders
containing a `SKILL.md` file with instructions that Kremo can discover and
activate on demand.

The global paths we looks for skills are:

- `$KREMO_SKILLS_DIR`
- `$XDG_CONFIG_HOME/agents/skills` or `~/.config/agents/skills/`
- `$XDG_CONFIG_HOME/kremo/skills` or `~/.config/kremo/skills/`
- `~/.agents/skills/`
- `~/.claude/skills/`
- On Windows, we _also_ look at
  - `%LOCALAPPDATA%\agents\skills\` or `%USERPROFILE%\AppData\Local\agents\skills\`
  - `%LOCALAPPDATA%\kremo\skills\` or `%USERPROFILE%\AppData\Local\kremo\skills\`
- Additional paths configured with `option skill-path`

To use your own set of global directories instead of the defaults above, list
them with `option global-skill-path`, once per directory.
`option reset global-skill-path` restores the defaults. Setting
`$KREMO_SKILLS_DIR` replaces the global directories too, with that single
directory, and wins over the option.

On top of that, we _also_ load skills in your project from the following
relative paths:

- `.agents/skills`
- `.kremo/skills`
- `.claude/skills`
- `.cursor/skills`

Or load directories of skills specifically in your config. `option
skill-path` takes one directory per call, so repeat it to add more:

<code-group>

```bash title="kremorc"
option skill-path "$HOME/squid-skills"
option skill-path ./other-skills
```

```json title="kremo.json"
{
  "options": {
    "skills_paths": ["$HOME/squid-skills", "./other-skills"]
  }
}
```

</code-group>

You can get started with example skills from [anthropics/skills](https://github.com/anthropics/skills):

<code-group>

```bash title="Unix"
# Unix
mkdir -p ~/.config/kremo/skills
cd ~/.config/kremo/skills
git clone https://github.com/anthropics/skills.git _temp
mv _temp/skills/* . && rm -rf _temp
```

```powershell title="Windows (PowerShell)"
# Windows (PowerShell)
mkdir -Force "$env:LOCALAPPDATA\kremo\skills"
cd "$env:LOCALAPPDATA\kremo\skills"
git clone https://github.com/anthropics/skills.git _temp
mv _temp/skills/* . ; rm -r -force _temp
```

</code-group>

#### User-Invocable Skills

Skills can be made invocable as commands from the commands palette
(<kbd>ctrl+p</kbd>). Add `user-invocable: true` to the skill's YAML
frontmatter:

```yaml
---
name: my-hot-skill
description: A skill that can be invoked as a command.
user-invocable: true
---
```

User-invocable skills appear in the commands palette with a `user:` or `project:` prefix:

- Skills from global directories show as `user:skill-name`
- Skills from project directories show as `project:skill-name`

When invoked, the skill's instructions are loaded into the conversation context.

To prevent the model from auto-triggering a skill (while still allowing user invocation), add `disable-model-invocation: true`:

```yaml
---
name: my-skill
description: Only invocable by users, not the model.
user-invocable: true
disable-model-invocation: true
---
```

Skills with `disable-model-invocation` won't appear in the model's available skills list but can still be invoked manually by users.

