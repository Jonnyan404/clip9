---
title: Choose an install method
description: "Pick the best way to install clip9 for your device and confirm the service is running."
---

# Choose an install method

Once installed, clip9 is a service listening on port **9501**. Open `http://<server-address>:9501` in a browser to use the UI. Pick the path that matches your device:

| Your situation | Recommended method | Details |
| --- | --- | --- |
| You have a server or NAS that can run Docker | **Docker (recommended)** | [Docker](/en/install/docker) |
| fnOS NAS and you would rather not use Docker | **Native fnOS package (`.fpk`)** | [NAS & fnOS](/en/install/nas) |
| You have an OpenWrt router | Server package + LuCI UI | [OpenWrt router](/en/install/openwrt) |
| Just want a single binary (Linux / macOS / Windows) | Standalone binary | [Standalone binary](/en/install/binary) |
| Prefer a package manager on macOS / Linux | Homebrew | [Homebrew](/en/install/homebrew) |
| No server to maintain, or a public demo | Cloudflare Workers | [Cloudflare Workers](/en/install/workers) |
| UI on a CDN, machine runs only the API | Split deployment | [Split deployment](/en/install/split) |
| An old Android phone as the server | Android app | [Android phone as a server](/en/install/android) |
| Only need the desktop app (includes a server) | Desktop client | [Other methods](/en/install/other#desktop-client) |
| Already running the Go version and moving data | Install the new version first | [Migrate from Go](/en/install/migrate) |

## The three-minute path: Docker

Requirements: Docker installed, port `9501` free, and a writable data directory.

```bash
docker run -d --name clip9 \
  --init \
  -p 9501:9501 \
  -v /path/to/data:/app/server-node/data \
  ghcr.io/jonnyan404/clip9:latest
```

- **Do not omit `--init`**: the server does not handle SIGTERM. Without it, `docker stop` waits the full 10-second timeout before SIGKILL; with it, shutdown usually takes under a second.
- `latest` moves only on stable releases. Pin a version or use a prerelease by replacing the tag with `vX.Y.Z`.
- Uploaded files and the database live in the mounted `/path/to/data`.
- If `ghcr.io` is slow or unreachable, use Docker Hub: `jonnyan404/clip9:latest` (the same image).

## Confirm it works

1. Open `http://<server-address>:9501` in a browser. You should see the UI (or a login prompt if you set a password).
2. On the server, run `curl -fsS http://127.0.0.1:9501/healthz`. It should return `ok`.
3. With Docker, check `docker logs clip9`. For binaries and OpenWrt, see the page for that method.

If the page does not load, start with [Troubleshooting](/en/install/troubleshoot).

## After installing

- **Set an access password**: pass `AUTH_PASSWORD` (Docker) or `-auth` (standalone binary). Do not expose an instance without a password to the public internet. Room passwords are covered in the [configuration reference](/en/install/config#auth-and-rooms).
- **Want to install it as a PWA**: HTTPS is required because browsers only register service workers in secure contexts. A reverse proxy with a trusted certificate is the most reliable option; see [HTTPS & reverse proxy](/en/install/https).
- **Using it from a phone**: on the same LAN, open the same `http://<server-address>:9501` in the phone browser. To launch it from the home screen like an app, set up HTTPS first, then "Add to Home Screen".
- **Limits**: by default history keeps 50 messages, text is capped at 4096 bytes, files expire after one hour, and the per-file limit is 100 MiB in Docker and 256 MiB for the standalone binary. All are configurable in the [configuration reference](/en/install/config).
