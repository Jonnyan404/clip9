---
title: Homebrew
description: "Install the clip9 server or desktop app on macOS/Linux with Homebrew, including upgrades and Gatekeeper notes."
---

# Homebrew

On macOS and Linux, Homebrew can install two different things:

```bash
# Server (CLI + embedded UI); installs the clip9-cli command
brew install Jonnyan404/tap/clip9

# Desktop client (windowed app with an embedded server)
brew install --cask Jonnyan404/tap/clip9
```

- Run the server with `clip9-cli -port 9501 -auth mypassword123`.
- Upgrade with `brew upgrade clip9` (server) or `brew upgrade --cask clip9` (desktop). The formula and cask share the same name, so installing the desktop app **requires `--cask`**.
- The desktop `.app` is unsigned: the first launch is blocked by Gatekeeper. Right-click → Open, or allow it under System Settings → Privacy & Security → Open Anyway. See [Other methods: desktop client](/en/install/other#desktop-client).
- Both are updated automatically by the release workflow in [homebrew-tap](https://github.com/Jonnyan404/homebrew-tap); run `brew update` before upgrading.

## Verify

```bash
curl -fsS http://127.0.0.1:9501/healthz   # should return ok
```

Open `http://127.0.0.1:9501` in a browser and the UI should appear.

## Next steps

- Public access and sub-paths: [HTTPS & reverse proxy](/en/install/https)
- All configuration fields: [Configuration reference](/en/install/config)
- More install methods: [Choose an install method](/en/install/)
