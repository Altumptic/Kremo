# Security Policy — Kremo by Altumptic

Kremo is a **100% local, zero-telemetry, fail-closed** AI coding assistant and desktop shell built by Altumptic on top of `Altumptic/Kremo`.

## Posture Labels (Current State)
- `NO-TELEMETRY`: PostHog, `machineid`, and outbound analytics in `internal/event/` are disabled as pure no-ops.
- `LOCAL-FIRST`: No cloud login, no Charm Hyper account, no automatic Catwalk catalog polling unless `CATWALK_URL` is explicitly set. Runs directly against local or user-supplied OpenAI/Anthropic-compatible endpoints (`BYOK`).
- `FAIL-CLOSED`: Proactive AI requests to connect or install MCP servers (`mcp_connect`) require explicit user approval via the permission system. Declining keeps the server disconnected and unmodified.
- **Daemon isolation:** The Tauri v2 desktop app spawns `kremo.exe server` on an ephemeral loopback port (`127.0.0.1:<port>`) with a per-launch random bearer token (`KREMO_SERVER_AUTH_TOKEN`). The token never leaves the Rust backend.

## Strata 1.2 Alignment Notice
Kremo is **aligned with Strata 1.2 (51 rules, 11 domains)**; **a formal self-assessment is pending**. Do not claim *"Built to Strata 1.2"* before the assessment is completed and published.

## AI & Browser Guidance (AI-3 .. AI-5)
- **AI-3 (Blood Browser):** When AI web reading is needed, Blood Browser is preferred. **Warning:** Blood Browser is unaudited and its own `SECURITY.md` states its processes are not a sandbox. Run it only in an isolated profile and untrusted network boundary.
- **AI-4 / AI-5:** API clients generated with Reverse API Engineer or similar tooling must only target systems you own or have explicit permission to inspect.

## Reporting Vulnerabilities
Contact: `altumptic@gmail.com`
