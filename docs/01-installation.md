---
title: Installation
summary: Install Iskro or build it from source.
description: Install Iskro from a release, or build the CLI with the Go toolchain and the desktop app with Tauri.
tags: Installation, Go, Tauri, source
---

Take a file of the [latest release](https://github.com/Altumptic/Iskro/releases/latest):

| System  | File                                      | What you get                               |
| ------- | ----------------------------------------- | ------------------------------------------ |
| Windows | `Iskro_<version>_x64-setup.exe`           | The desktop app and the terminal app       |
| Windows | `Iskro_<version>_x64_en-US.msi`           | The same, for installing on many computers |
| Windows | `iskro_<version>_windows_x64.zip`         | The terminal app alone                     |
| Linux   | `iskro_<version>_linux_<x64 or arm64>.tar.gz` | The terminal app                       |
| macOS   | `iskro_<version>_macos_<x64 or arm64>.tar.gz` | The terminal app                       |

The files are not signed yet, so Windows SmartScreen and macOS Gatekeeper warn
about an unknown author. Compare the file with `SHA256SUMS` of the release
before you start it:

```powershell
Get-FileHash .\Iskro_0.2.0_x64-setup.exe
```

The installer puts `iskro.exe` beside the desktop app, in
`%LOCALAPPDATA%\Iskro`. Add that folder to `PATH` to start it from any terminal.
The desktop app needs Microsoft's WebView2, which Windows 11 has. The installer
adds it where it is missing. Your settings and chats stay when you remove Iskro.

Or build it from source.

## Terminal app

You need [Go](https://go.dev/dl/) 1.27 or newer.

```bash
git clone https://github.com/Altumptic/Iskro.git
cd Iskro
CGO_ENABLED=0 go build -o iskro .
./iskro
```

## Desktop app

You also need [Node.js](https://nodejs.org/) 20 or newer, the
[Rust toolchain](https://rustup.rs/) and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/). The desktop app
starts the `iskro` binary as a local sidecar, so build it first and copy it to
`desktop/src-tauri/binaries/iskro-<target-triple>` (`.exe` on Windows).
`rustc -vV` prints your target triple as `host`.

```bash
cd desktop
npm install
npm run tauri build
```

On Windows with the GNU toolchain, keep the checkout in a path without spaces:
`dlltool` fails otherwise.

## Coming from Kremo

Up to version 0.1 Iskro was called Kremo. Quit Kremo, next to the clock too, and
start Iskro: your settings, keys, passcode and the look of the app move to the
new name on the first start, and the chats of a project when you open it. The
new folders are `.iskro` in a project, `~/.config/iskro`, and
`%LOCALAPPDATA%\iskro` or `~/.local/share/iskro`.

Old files that you wrote keep working: `kremorc`, `kremo.json`, `.kremoignore`
and `KREMO.md` in a project, and variables that start with `KREMO_`. The new
names win where both are there.

The installer puts Iskro beside Kremo. Remove Kremo in the Windows settings once
your chats are in Iskro. Leave **Delete the application data** unticked.

## Coming from Crush

On first start Iskro copies your Crush settings, and the `.crush` folder of a
project when you open it, to the Iskro locations. It never changes or deletes
the originals. Project files such as `crush.json` or `crushrc` in a repository
root are not copied; rename them to `iskro.json` or `iskrorc`.
