---
title: Provider Auto-Updates
summary: Keep Kremo's provider catalog current automatically or take control yourself.
description: Configure Catwalk provider updates, override the catalog URL, disable automatic downloads, or use kremo update-providers for remote, local, embedded, and manual updates.
tags: Provider Auto-Updates, Catwalk, CATWALK_URL, update-providers
---

By default, Kremo automatically checks for the latest and greatest list of
providers and models from [Catwalk](https://github.com/charmbracelet/catwalk),
the open source Kremo provider database. This means that when new providers and
models are available, or when model metadata changes, Kremo automatically
updates your local configuration.

### Custom provider catalog

You can also override [Catwalk](https://github.com/charmbracelet/catwalk) default URL (for testing, using a fork).

You can do so by setting the `CATWALK_URL` environment variable. (e.g. `export CATWALK_URL=http://localhost:8000`)

### Disabling automatic provider updates

For those with restricted internet access, or those who prefer to work in
air-gapped environments, this might not be what you want, and this feature can
be disabled.

To disable automatic provider updates in your `kremorc`:

<code-group>

```bash title="kremorc"
option provider-auto-update false
```

```json title="kremo.json"
{
  "options": { "disable_provider_auto_update": true }
}
```

</code-group>

Or set the `KREMO_DISABLE_PROVIDER_AUTO_UPDATE` environment variable:

<code-group>

```bash title="kremorc"
export KREMO_DISABLE_PROVIDER_AUTO_UPDATE=1
```

```json title="kremo.json"
{
  "env": {
    "KREMO_DISABLE_PROVIDER_AUTO_UPDATE": "1"
  }
}
```

</code-group>

### Manually updating providers

Manually updating providers is possible with the `kremo update-providers`
command:

```bash
# Update providers remotely from Catwalk.
kremo update-providers

# Update providers from a custom Catwalk base URL.
kremo update-providers https://example.com/

# Update providers from a local file.
kremo update-providers /path/to/local-providers.json

# Reset providers to the embedded version, embedded at kremo at build time.
kremo update-providers embedded

# For more info:
kremo update-providers --help
```

