---
title: MCPs
summary: Connect local and remote tools to Iskro over stdio, HTTP, and SSE.
description: Configure MCP transport, headers, tool filters, OAuth and pre-registered clients, dynamic registration, sessionless servers, and experimental channels for real-time events.
tags: MCPs, stdio, http, sse, OAuth, Sessionless servers
---

Iskro also supports Model Context Protocol (MCP) servers through three transport
types: `stdio` for command-line servers, `http` for HTTP endpoints, and `sse`
for Server-Sent Events.

## Find and connect a server

In the desktop app open **MCP servers**. The catalog holds recommended servers
and searches the official registry at `registry.modelcontextprotocol.io` as you
type. A server that needs a key asks for it, and one that needs an account opens
its page in your browser. **Your own server** takes a command or an address, or
the settings of Claude, Cursor, VS Code or OpenCode, pasted as they are.

Each server shows the logo of its service, from the ones that come with the app
or the one its author gave in the registry. Where there is none, it gets an
embroidered pattern of its own.

![The catalog in the desktop app](../img/desktop-connectors.png)

In the terminal:

```bash
iskro mcp search notion          # recommended servers and the registry
iskro mcp add context7           # connect a recommended one
iskro mcp add io.github.example/weather --set API_KEY=...
iskro mcp add docs --url https://example.com/mcp
iskro mcp add files -- npx -y @modelcontextprotocol/server-filesystem .
iskro mcp list
iskro mcp remove docs
```

Anyone may publish in the registry. A local server runs with your rights, so
check who its author is before you connect it.

## Configure by hand

<code-group>

```bash title="iskrorc"
# iskrorc

# Add a local MCP server that runs a Node.js script.
mcp add filesystem --command node --args /path/to/mcp-server.js \
  --timeout 10 --disabled-tools some-tool-name --env NODE_ENV production

# Add a GitHub MCP server that uses an API token.
mcp add github --type http --url https://api.github.com/mcp/ \
  --timeout 10 --header Authorization "Bearer $GH_PAT" \
  --disabled-tools create_issue --disabled-tools create_pull_request

# Add a streaming MCP server that uses SSE.
mcp add streaming-service --type sse --url "https://example.com/mcp/sse" \
  --timeout 10 --header API-Key "$API_KEY"
```

```json title="iskro.json"
{
  "mcp": {
    "filesystem": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/mcp-server.js"],
      "timeout": 10,
      "disabled_tools": ["some-tool-name"],
      "env": { "NODE_ENV": "production" }
    },
    "github": {
      "type": "http",
      "url": "https://api.github.com/mcp/",
      "timeout": 10,
      "headers": { "Authorization": "Bearer $GH_PAT" },
      "disabled_tools": ["create_issue", "create_pull_request"]
    },
    "streaming-service": {
      "type": "sse",
      "url": "https://example.com/mcp/sse",
      "timeout": 10,
      "headers": { "API-Key": "$API_KEY" }
    }
  }
}
```

</code-group>

The type defaults to `stdio`, which runs `--command` with its `--args` and
`--env`. `http` and `sse` servers connect to `--url` and send any `--header`s.
A server gets 10 seconds to start, and to list its tools, unless you set
`--timeout`.

A tool call, resource read or prompt gets 10 minutes to answer. If a server's
tools need longer, or you want to give up sooner, set `--tool-timeout` in
seconds. `0` removes the limit.

To limit which of a server's tools the agent sees, `--disabled-tools` hides the
ones you name, and `--enabled-tools` hides everything except the ones you name.
Both are repeatable. `--disabled true` keeps a server in your config without
starting it.

#### MCP OAuth

HTTP and SSE MCP servers that require OAuth can use Iskro's built-in
authorization-code flow instead of a static `Authorization` header. Set
`"oauth": true` to enable it:

```json
{
  "mcp": {
    "linear": {
      "type": "http",
      "url": "https://mcp.linear.app/mcp",
      "oauth": true
    }
  }
}
```

##### Pre-registered clients

Some servers (GitHub, Slack) don't support dynamic client registration.
For those, register an OAuth app with the provider and supply the
credentials directly. All values support shell expansion:

```json
{
  "mcp": {
    "github": {
      "type": "http",
      "url": "https://api.github.com/mcp/",
      "oauth": true,
      "oauth_client_id": "Iv1.abc123def456",
      "oauth_client_secret": "$GITHUB_MCP_SECRET",
      "oauth_callback_port": 40704
    }
  }
}
```

When `oauth_client_id` is set, Iskro skips dynamic client registration
and authenticates as the specified client. When omitted, Iskro attempts
dynamic registration automatically (works with Linear, Notion, and other
servers that support RFC 7591).

#### Sessionless servers

Some HTTP MCP servers are sessionless — they never issue a
`Mcp-Session-Id` and reject the `subscriptions/listen` stream Iskro opens
for list-changed notifications, which would otherwise break the
connection. Iskro auto-detects known sessionless servers (GitHub MCP,
`api.githubcopilot.com/mcp`), so those need no extra configuration.

For other sessionless servers, mark them explicitly with
`"sessionless": true` (or `--sessionless true` in `iskrorc`); set it to
`false` to force the default behavior for an auto-detected URL. The
tradeoff is that a sessionless server won't push live
tool/prompt/resource list-changed notifications.

#### Channels (experimental)

MCP servers can also act as channels, pushing events like webhooks, CI
failures, or chat messages straight into your session. For details, see
[the channels guide](/integrations/channels).

