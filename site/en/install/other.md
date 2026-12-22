---
title: Other methods
description: "Standalone binaries, Homebrew, desktop client, Android as a server, phone shortcuts, Cloudflare Workers, split deployment and building from source."
---

# Other methods

Besides [Docker](/en/install/docker) and [OpenWrt](/en/install/openwrt), clip9 ships several other installation methods. Every server method listens on `9501` and answers the same `/healthz` check.

## Standalone binary {#standalone-binary}

Download the `clip9-cli` archive for your platform from [Releases](https://github.com/Jonnyan404/clip9/releases), unpack it and run:

```bash
./clip9-cli -port 9501 -auth mypassword123
```

Common flags: `-host`, `-port`, `-auth`, `-config`, `-data`, `-static`, `-allow-origin`, `-prefix`, `-history`, `-text_limit`, `-file_expire`, `-file_limit`, `-cert`, `-key`, `-dbpath`, `-storage`. Run `./clip9-cli --help` for the full list.

- Every flag also reads an environment variable: `CLIP9_` plus the uppercased flag name (for example `CLIP9_PORT`, `CLIP9_CONFIG`). Command-line flags win.
- The config file defaults to `config.json` in the current directory and is generated with defaults if missing. See the [configuration reference](/en/install/config).
- For a build without the embedded frontend, use `clip9-cli-noui` — see [split deployment](#frontend-backend-split).

## Homebrew {#homebrew}

On macOS and Linux, Homebrew can install two different things:

```bash
# Server (CLI + embedded UI); installs the clip9-cli command
brew install Jonnyan404/tap/clip9

# Desktop client (windowed app with an embedded server)
brew install --cask Jonnyan404/tap/clip9
```

- Run the server with `clip9-cli -port 9501 -auth mypassword123`.
- Upgrade with `brew upgrade clip9` (server) or `brew upgrade --cask clip9` (desktop). The formula and cask share the same name, so installing the desktop app **requires `--cask`**.
- The desktop `.app` is unsigned: the first launch is blocked by Gatekeeper. Right-click → Open, or allow it under System Settings → Privacy & Security → Open Anyway.
- Both are updated automatically by the release workflow in [homebrew-tap](https://github.com/Jonnyan404/homebrew-tap); run `brew update` before upgrading.

## Desktop client {#desktop-client}

The desktop app (Tauri shell) **includes a server**, for when you only need it on your computer. Download the installer for your OS from [Releases](https://github.com/Jonnyan404/clip9/releases) (macOS `.dmg`, Windows `.msi` / `.exe`, Linux `.deb` / `.AppImage`). It opens straight into the UI; no Docker or binary setup is required.

Artifacts follow the naming pattern `clip9-desktop-v<version>-<platform>-<arch>.<ext>`. The embedded server defaults to port **9502** on localhost (so it does not collide with your own 9501 instance), and the app's webview connects to `http://127.0.0.1:9502`. It can sync the system clipboard. To use it from a phone or other devices, run a server on an always-on machine with Docker or a binary instead of relying on the desktop app.

## Android phone as a server {#android-phone-as-a-server}

Download `clip9-android-v<version>.apk` from [Releases](https://github.com/Jonnyan404/clip9/releases) (one merged package with all three ABIs), install it, set the port and password, and tap **Start service**. Other devices on the LAN can then open `http://<phone-ip>:9501`.

## Phone shortcuts {#shortcuts}

- **Android**: import [`shortcuts/android/shortcuts.zip`](https://github.com/Jonnyan404/clip9/blob/main/shortcuts/android/shortcuts.zip) into HTTP Shortcuts. It includes **Send file**, **Display file** and other shortcuts. The two file-transfer shortcuts ship with a **5-minute timeout**; if they still time out, follow the dialog and raise the timeout in HTTP Shortcuts: open the shortcut → Edit → Advanced settings → Timeout to 10 minutes or more.
- **Apple (iOS / macOS)**: [`shortcuts/apple/`](https://github.com/Jonnyan404/clip9/tree/main/shortcuts/apple) contains `Clip9-Send-Text.shortcut`, `Clip9-Send-File.shortcut`, `Clip9-Receive.shortcut` and `Clip9-Receive-By-ID.shortcut`. Download and double-click to import into Shortcuts, fill in server address, room, password and device name, then run each one once manually to grant network and notification permissions.

## Cloudflare Workers {#cloudflare-workers}

A serverless deployment built on Workers + D1 + R2: Workers handle the API and WebSocket, D1 stores history and file metadata, R2 stores file contents, and the static frontend is served from Workers Static Assets.

- **GitHub Actions auto deploy**: configure `CF_API_TOKEN`, `CF_ACCOUNT_ID`, `AUTH_PASSWORD`, `ROOM_AUTH_JSON` and other secrets under Settings → Secrets. Pushes to `main` touching frontend or Worker paths deploy automatically; you can also run the `Deploy Cloudflare Worker` workflow manually.
- **Local deploy**: requires Node.js ≥ 22.12 and Wrangler (`npm install -g wrangler && wrangler login`), then:

  ```bash
  cd cloudflare
  bash deploy.sh
  ```

For the full secret list, D1 / R2 setup, quota protection for public instances (`FILE_LIMIT`, `FILE_TOTAL_LIMIT`, `FILE_EXPIRE`, `FILE_CLEANUP`) and the demo configuration, see [`cloudflare/README.md`](https://github.com/Jonnyan404/clip9/blob/main/cloudflare/README.md).

## Split frontend/backend deployment {#frontend-backend-split}

Host the UI on a CDN or any static host while a machine runs only the API. Both halves have their own release artifacts:

1. **Backend**: use `clip9-cli-noui-<version>-<arch>.tar.gz` (no embedded frontend; `/` only shows a note). On start, whitelist the frontend origin:

   ```bash
   ./clip9-cli-noui -port 9501 -auth mypassword123 -allow-origin https://clip.example.com
   ```

   This is equivalent to the `server.allowOrigins` array (or Docker's comma-separated `ALLOW_ORIGINS`). **Do not skip it**: every browser API call is cross-origin, and without it CORS blocks them with nothing in the server log.

2. **Frontend**: download `clip9-web-<version>.tar.gz`; it is a static site. Point it at the backend in the root `config.js`:

   ```js
   window.__CLIP9_API_BASE__ = 'https://api.example.com/';   // empty = same origin as the page
   ```

   You can also set it under Settings → Server → Backend address (stored locally, overrides `config.js`, multiple backends can be saved and switched). That entry is hidden in the desktop client's webview.

Two differences from same-origin deployments:

- **Share links** point at the frontend domain (`<frontend>/s/<token>`) and the share page is rendered by the frontend. Social OG preview cards only work in same-origin deployments.
- **Static hosting needs SPA fallback** (all paths → `index.html`; Netlify `_redirects` or Nginx `try_files` work). Otherwise deep links such as `/s/<token>` and `/board` return 404. The backend `-prefix` and the frontend sub-path are independent.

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
