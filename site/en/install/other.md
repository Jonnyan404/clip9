---
title: Other methods
description: "Desktop client, phone shortcuts and building from source. Standalone binary, Homebrew, Android server, Cloudflare Workers and split deployment have their own pages."
---

# Other methods

The standalone binary, Homebrew, Android as a server, Cloudflare Workers and split frontend/backend deployment now have their own pages; this page covers the desktop client, phone shortcuts and building from source.

## Desktop client {#desktop-client}

The desktop app (Tauri shell) **includes a server**, for when you only need it on your computer. Download the installer for your OS from [Releases](https://github.com/Jonnyan404/clip9/releases) (macOS `.dmg`, Windows `.msi` / `.exe`, Linux `.deb` / `.AppImage`). It opens straight into the UI; no Docker or binary setup is required.

Artifacts follow the naming pattern `clip9-desktop-v<version>-<platform>-<arch>.<ext>`. The embedded server defaults to port **9502** on localhost (so it does not collide with your own 9501 instance), and the app's webview connects to `http://127.0.0.1:9502`. It can sync the system clipboard. To use it from a phone or other devices, run a server on an always-on machine with [Docker](/en/install/docker) or a [standalone binary](/en/install/binary) instead of relying on the desktop app.

On macOS and Linux you can also install the desktop app via the Homebrew cask; see [Homebrew](/en/install/homebrew).

## Phone shortcuts {#shortcuts}

- **Android**: import [`shortcuts/android/shortcuts.zip`](https://github.com/Jonnyan404/clip9/blob/main/shortcuts/android/shortcuts.zip) into HTTP Shortcuts. It includes **Send file**, **Display file** and other shortcuts. The two file-transfer shortcuts ship with a **5-minute timeout**; if they still time out, follow the dialog and raise the timeout in HTTP Shortcuts: open the shortcut → Edit → Advanced settings → Timeout to 10 minutes or more.
- **Apple (iOS / macOS)**: [`shortcuts/apple/`](https://github.com/Jonnyan404/clip9/tree/main/shortcuts/apple) contains `Clip9-Send-Text.shortcut`, `Clip9-Send-File.shortcut`, `Clip9-Receive.shortcut` and `Clip9-Receive-By-ID.shortcut`. Download and double-click to import into Shortcuts, fill in server address, room, password and device name, then run each one once manually to grant network and notification permissions.

The server can be your own deployment or the [Android phone as a server](/en/install/android) setup.

## Build from source {#build-from-source}

Requirements: Node.js ≥ 22, Rust stable.

```bash
cd web && npm install && npm run deploy    # build the frontend and sync into rust/crates/server/static/
cd ../rust && cargo build --release -p clip9-server
```

- `cargo` must run inside `rust/`; there is no `Cargo.toml` at the repository root.
- Frontend artifacts are not committed. A plain `cargo build` produces a server **without an embedded UI** (opening `/` only shows a note). Run `npm run deploy` first if you want the UI inside the binary.
- For local development you do not need this step: `cd web && npm run dev` serves the UI via Vite and the server only handles the API.
- The binary is at `rust/target/release/clip9-server`; verify it with `curl -fsS http://127.0.0.1:9501/healthz`.

## Next steps

- Set an access password, HTTPS and a sub-path: [HTTPS & reverse proxy](/en/install/https)
- Tune history, file limits and room passwords: [Configuration reference](/en/install/config)
- Move data from the Go version: [Migrate from Go](/en/install/migrate)
