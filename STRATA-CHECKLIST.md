# Strata 1.2 Alignment Checklist — Kremo by Altumptic

> **Status:** Aligned in design; **formal self-assessment pending**. Do not claim *"Built to Strata 1.2"* until every applicable rule across the 11 domains (51 rules) is assessed and signed off.

| Domain / Rule | Mechanism in Kremo | Status |
| --- | --- | --- |
| Telemetry / Privacy (`NO-TELEMETRY`) | `internal/event/` replaced with pure no-ops; zero PostHog or `machineid`. | Implemented |
| Local-First / Auth (`LOCAL-FIRST`) | No account: BYOK + local HTTP endpoints (`Ollama`, `LM Studio`). `login` is not registered; the hidden `logout` only deletes stored sign-ins. | Implemented |
| Loopback Daemon Auth (`FAIL-CLOSED`) | Random per-launch bearer token + ephemeral `127.0.0.1:0` port; Rust IPC proxy keeps token out of WebView. | Implemented |
| Proactive MCP Approval (`FAIL-CLOSED`) | `mcp_connect` tool lists states/presets and requires explicit user permission before saving/enabling/connecting. | Implemented |
| **AI-3** (Web Reading via Blood Browser) | `blood-browser` preset included first with explicit notice: unaudited, non-sandboxed process. | Implemented |
| **AI-4 / AI-5** (Responsible API / Recon) | Documented in `SECURITY.md`; explicit user approval on all MCP/command calls. | Documented |
| **BRD-1** (Key / Payload Fingerprints) | Real WebCrypto SHA-256 fingerprint displayed alongside QR payloads in QR Studio. | Implemented |
| **BRD-2** (Stitched QR Codes) | Real scannable QR codes framed in black/white/red vyshyvanka embroidery (`QrStudioView`). | Implemented |
| **BRD-3** (3-Color Stitch Palette) | `#0D0E0F` (black), `#F4F0EA` (white), `#C81E2B` (red) in the default theme of the TUI and the desktop app and in all embroidery. Green and light red mark added, removed and failed; the other themes are the user's choice and have their own colors. | Implemented |
| Open Gaps (`REL-1,4-6,8,9`, `DEP-2`, `CRY-3`, `ORG-2`) | Signed releases, SBOM/attestations, formal Strata 1.2 self-assessment. | Pending |
