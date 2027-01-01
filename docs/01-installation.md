---
title: Installation
summary: Install Kremo or build it from source.
description: Install Kremo from a release, or build the CLI with the Go toolchain and the desktop app with Tauri.
tags: Installation, Go, Tauri, source
---

Take a file of the [latest release](https://github.com/Altumptic/Kremo/releases/latest):

| System  | File                                      | What you get                               |
| ------- | ----------------------------------------- | ------------------------------------------ |
| Windows | `Kremo_<version>_x64-setup.exe`           | The desktop app and the terminal app       |
| Windows | `Kremo_<version>_x64_en-US.msi`           | The same, for installing on many computers |
| Windows | `kremo_<version>_windows_x64.zip`         | The terminal app alone                     |
| Linux   | `kremo_<version>_linux_<x64 or arm64>.tar.gz` | The terminal app                       |
| macOS   | `kremo_<version>_macos_<x64 or arm64>.tar.gz` | The terminal app                       |

The files are not signed yet, so Windows SmartScreen and macOS Gatekeeper warn
about an unknown author. Compare the file with `SHA256SUMS` of the release
before you start it:

```powershell
Get-FileHash .\Kremo_0.1.0_x64-setup.exe
```

The installer puts `kremo.exe` beside the desktop app, in
`%LOCALAPPDATA%\Kremo`. Add that folder to `PATH` to start it from any terminal.
The desktop app needs Microsoft's WebView2, which Windows 11 has. The installer
adds it where it is missing. Your settings and chats stay when you remove Kremo.

Or build it from source.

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
