---
title: Installation
summary: Build Kremo from source.
description: Build the Kremo CLI with the Go toolchain and the desktop app with Tauri.
tags: Installation, Go, Tauri, source
---

Kremo has no published packages or signed releases yet. Build it from source.

## Terminal app

You need [Go](https://go.dev/dl/) 1.27 or newer.

```bash
git clone https://github.com/Altumptic/Kremo.git
cd Kremo
CGO_ENABLED=0 go build -o kremo .
./kremo
```

## Desktop app

You also need [Node.js](https://nodejs.org/) 20 or newer, the
[Rust toolchain](https://rustup.rs/) and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/). The desktop app
starts the `kremo` binary as a local sidecar, so build it first and copy it to
`desktop/src-tauri/binaries/kremo-<target-triple>` (`.exe` on Windows).
`rustc -vV` prints your target triple as `host`.

```bash
cd desktop
npm install
npm run tauri build
```

On Windows with the GNU toolchain, keep the checkout in a path without spaces:
`dlltool` fails otherwise.

## Coming from Crush

On first start Kremo copies your Crush settings and the current project's
`.crush` folder to the Kremo locations. It never changes or deletes the
originals. Project files such as `crush.json` or `crushrc` in a repository root
are not copied; rename them to `kremo.json` or `kremorc`.
