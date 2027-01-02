---
title: Plugins
summary: Extend Iskro with Bash plugins for providers and custom tools, without writing Go.
description: Discover plugin locations, precedence, startup failures, GitHub installation, updates, project-local installs, trust controls, and the security risks of running third-party Bash.
tags: Plugins, Provider plugins, Tool plugins, plugin install, plugin update
---

A plugin is a Bash script that adds providers or tools to Iskro, using the
same commands as an `iskrorc`. Drop it into `~/.config/iskro/plugins/` (or
`.iskro/plugins/` in a project) and Iskro runs it on startup:

<code-group>

```bash title="iskrorc"
# ~/.config/iskro/plugins/example.sh
provider add example \
  --type completions \
  --base-url "https://api.example.com/v1" \
  --api-key "$EXAMPLE_API_KEY"
model add example/code-1 --name "Code 1"
```

```json title="iskro.json"
{
  "providers": {
    "example": {
      "type": "completions",
      "base_url": "https://api.example.com/v1",
      "api_key": "$EXAMPLE_API_KEY",
      "models": [
        {
          "id": "code-1",
          "name": "Code 1"
        }
      ]
    }
  }
}
```

</code-group>

Providers you sign in to work too. Declare the OAuth server with the
`--oauth-*` flags and pick one of its models: Iskro takes care of the rest, including
refreshing tokens. Plugins can also report how much of a plan's quota is left,
which `iskro usage` and the sidebar show.

Plugins can give the agent new tools too. Each tool is backed by a shell
command, so the agent can talk to your issue tracker, an internal API, or any
CLI you already use:

<code-group>

```bash title="iskrorc"
tool add jira_search \
  --description "Search Jira issues with a JQL query" \
  --param jql "The JQL query" --required jql \
  --command 'jira issue list --jql "$jql"'
```

```json title="iskro.json"
{
  "custom_tools": {
    "jira_search": {
      "description": "Search Jira issues with a JQL query",
      "params": {
        "jql": "The JQL query"
      },
      "required": [
        "jql"
      ],
      "command": "jira issue list --jql \"$jql\""
    }
  }
}
```

</code-group>

Plugins published on GitHub install with one command:

```bash
iskro plugin install example/iskro-plugins
iskro plugin update
```

<callout type="warn">
Plugins run as regular Bash with your permissions every time Iskro starts.
Iskro doesn't sandbox or review them, so only install plugins you trust and
read them first.
</callout>

See [Plugins](/plugins) for installing, writing, and
publishing plugins.

A plugin is a Bash script that adds providers or tools to Iskro. You write it
with the same commands you'd use in an `iskrorc` (`provider add`, `tool add`,
and so on), drop it in a plugins folder, and Iskro picks it up the next time
it starts. You don't need any Go code or a new Iskro release.

- [Provider plugins](/plugins/providers): add a model provider, including ones you
  sign in to with OAuth
- [Tool plugins](/plugins/tools): give the agent new tools, backed by any shell
  command

When you need every flag, see the
[Provider Plugin Reference](/plugins/provider-reference) and the
[Tool Reference](/plugins/tool-reference).

## Where plugins live

Iskro looks in two places:

- `~/.config/iskro/plugins/` for plugins you want everywhere (or
  `$XDG_CONFIG_HOME/iskro/plugins/` if you've set that, or
  `$ISKRO_GLOBAL_CONFIG/plugins/` if you've moved Iskro's global config)
- `.iskro/plugins/` inside a project, for plugins that only belong there

Every `*.sh` file that isn't hidden gets run, in alphabetical order, global
plugins first. Iskro also looks one folder down, which is where installed
repositories end up.

When two places declare the same thing, the more specific one wins: a project
plugin beats a global one, and your own `iskrorc` beats both. That means you
can always change or switch off something a plugin added without editing the
plugin.

Plugins load after your global config, so a plugin can override what your
global `iskrorc` says about a provider. Tools are the exception: the tool
settings in your global config are applied again after the plugins, so you can
tweak or turn off a plugin's tool from either your global or your project
config.

If a plugin fails, Iskro won't start, same as a broken `iskrorc`. That's on
purpose: you'd rather find out now than halfway through a session.

## Installing plugins from GitHub

You don't have to copy files around by hand. If someone publishes plugins in
a GitHub repository, install them with:

```bash
iskro plugin install example/iskro-plugins
```

The rest of the commands do what you'd expect:

```bash
iskro plugin install example/iskro-plugins@v1.2.3  # a branch, tag, or commit
iskro plugin update example/iskro-plugins          # update one repository
iskro plugin update                                # update everything
iskro plugin list                                  # what's installed, and at which commit
iskro plugin uninstall example/iskro-plugins
```

A few things worth knowing:

- Only the `.sh` files at the root of the repository count as plugins.
  Everything else in the repo is ignored.
- Add `--project` to install into `.iskro/plugins` instead. You can commit
  that folder so everyone on the team runs the same version.
- Iskro records the exact commit it installed. `iskro plugin update` tells you
  which commit it moved from and to, and deletes plugins the repository has
  removed.
- `iskro plugin list --json` outputs machine-readable JSON, and `--global` and
  `--project` scope `update`, `list`, `uninstall`, and `trust` to one
  directory.
- If you edit an installed plugin, `update` leaves it alone so your changes
  don't get lost. Run `iskro plugin trust example/iskro-plugins` to keep your
  edits, or `iskro plugin update --force` to throw them away.
- For a private repository, export `GITHUB_TOKEN` or `GH_TOKEN` first.

## Only install plugins you trust

A plugin is ordinary Bash that runs with your permissions every time Iskro
starts. Iskro doesn't sign, sandbox, or review plugins. Installing one is a
lot like piping a script from the internet into your shell, so read it first.
`iskro plugin install` prints the commit it fetched, so you know exactly what
to look at.
