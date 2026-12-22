---
title: Troubleshooting
description: "Fix common clip9 issues: port 9501 unreachable, upload 413, WebSocket receiving nothing, PWA white screen, reverse proxy and sub-path problems, shortcut timeouts."
---

# Troubleshooting

Start with three basic checks:

```bash
curl -fsS http://127.0.0.1:9501/healthz    # should return ok while the server is alive
docker logs --tail 50 clip9                 # logs for Docker deployments
```

## `http://<address>:9501` does not open

- Make sure the service is running: `/healthz` returns `ok` and the container is healthy.
- Check the port and bind address: default is `9501`; Docker needs `-p 9501:9501`; if you changed `LISTEN_PORT` / `-port`, use the new port in the URL.
- Port already in use: pick another port or stop the conflicting process.
- From another device: check firewall / security groups for port 9501 and make sure `LISTEN_IP` is not bound to `127.0.0.1` only.
- 502 through a reverse proxy: the upstream should be `http://127.0.0.1:9501`, and `proxy_pass` must not end with `/` or a sub-path.

## Uploads fail with 413 / `Payload Too Large` / `file_too_large`

- **Reverse proxy**: nginx allows only 1 MB request bodies by default, and Caddy has its own default limit. Raise `client_max_body_size` / `request_body max_size` above `file.limit`; see [HTTPS & reverse proxy](/en/install/https).
- **Server limit**: `file.limit` is the per-file cap. Docker defaults to 100 MiB, the standalone binary to 256 MiB; change `FILE_LIMIT` / `-file_limit` / `file.limit`.
- **Whole-file shortcut uploads**: servers from before 2026-12-19 still had a 16 MiB request cap on `POST /upload`, so a 21 MB file was rejected by the framework with a 413. Upgrade the server to a version with the fix; whole-file uploads are then checked against `file.limit` (256 MiB by default) with no shortcut changes needed.
- **Cloudflare Workers**: limits come from Worker environment variables (`FILE_LIMIT`, `FILE_TOTAL_LIMIT`, etc.) and differ from self-hosted servers. See `cloudflare/README.md`.

## UI loads and can send, but receives nothing from other devices

This is the classic missing WebSocket configuration in the reverse proxy (and it fails silently):

- nginx needs `proxy_http_version 1.1`, the `Upgrade` and `Connection` headers, and the `map $http_upgrade $connection_upgrade` block; see the [nginx example](/en/install/https#nginx-reverse-proxy).
- Disconnects every ~60 seconds followed by automatic reconnects: nginx's default 60s read timeout drops the `/push` long-lived connection. Raise `proxy_read_timeout` / `proxy_send_timeout` to `1h`.
- Direct connections (no proxy) are also affected: confirm phone and server are on the same network, in the same room, with matching room passwords.

## Cannot install as a PWA / white screen / old UI after update

- **Cannot install as a PWA**: launching from the home screen as a standalone app requires HTTPS (a secure context). `http://<ip>:9501` works for regular use but cannot register a service worker. Set up HTTPS and retry.
- **White screen or stale UI**: force reload, then clear the site's cache and service worker (DevTools → Application → Service Workers → Unregister, then clear Cache Storage). After deploying an update, if it is still white, confirm server and frontend versions match; in split deployments upgrade both together.
- **Deep links return 404** (`/s/<token>`, `/board`): static hosts need SPA fallback (all paths → `index.html`).

## Sub-path deployment (`https://example.com/clip9/`)

- Start the server with `PREFIX=/clip9` (Docker), `-prefix /clip9`, or `server.prefix`.
- **Do not rewrite the path in the proxy**: use `proxy_pass http://127.0.0.1:9501;` with no trailing slash and no Caddy `handle_path` prefix stripping.
- Open `https://example.com/clip9/`. If it 404s, verify `PREFIX` actually took effect (startup log / config) and that the proxy `location` matches `/clip9/`.

## Split deployment blocked by CORS

- The backend must whitelist the frontend origin: Docker `ALLOW_ORIGINS=https://clip.example.com` (comma-separate multiple origins), or `server.allowOrigins`, or `-allow-origin`.
- Include only scheme + host + port, **no path** (`https://clip.example.com`, not a URL with a path). Malformed entries log a warning at startup and are ignored.
- When the whitelist is missing, the server logs no error at all — this is the easiest step to miss. Also check that the frontend `config.js` `__CLIP9_API_BASE__` points at the right backend.

## Android shortcuts fail with `timeout` / `Socket closed`

- This is the HTTP Shortcuts client timing out and closing the socket, not the server rejecting the request. The current shortcut package ships a **5-minute** timeout for "Send file" and "Display file".
- Still timing out? Follow the dialog in HTTP Shortcuts: open the shortcut → **Edit → Advanced settings → Timeout**, set 10 minutes or more. Keep the phone in the foreground and avoid screen lock or network switches during the transfer.
- Users who imported the old package keep the old timeout: delete and re-import `shortcuts/android/shortcuts.zip`, or change the timeout manually.
- Also confirm the server is upgraded: older servers capped whole-file upload at 16 MiB, which returns 413 instead of a timeout.

## Config changes do not apply / service fails to start

- **Strict JSON**: `config.json` cannot contain comments or trailing commas; a parse error exits immediately. Strip `#` comments first when migrating a Go config.
- **Docker environment variables**: they only generate the config on the container's first start. After editing compose, **recreate the container** (`docker compose up -d --force-recreate`); a plain restart does not rewrite an existing config. When running as non-root, the config lives at `config.json` in the data directory.
- **Flag precedence**: standalone binary is flags > environment variables > config file; strings override only when non-empty and numbers only when greater than 0. A non-numeric value for a numeric flag exits with an error.
- **`docker stop` is slow**: you forgot `--init` (or `init: true` in compose), so Docker waits the full 10-second timeout before killing it.

## Migration from Go

- `migrate` must run while the service is stopped: redb is exclusively locked and a running service blocks it.
- `-dry-run` is read-only and writes nothing; run for real after checking the report. Rerunning is idempotent and will not insert duplicates.
- Migration never modifies or deletes the Go data directory; remove the old directory only after confirming history and files in the new service.

## OpenWrt and fnOS gotchas

- **OpenWrt architecture mismatch**: `Packages ... incompatible with the architectures configured` means the artifact does not match the device. Check with `cat /etc/apk/arch` (25.12+) or `opkg print-architecture`; there are no mips / mipsel builds.
- **LuCI menu missing**: run `/etc/init.d/uhttpd restart` after installing the UI package.
- **Noui variant blocked by the browser**: set the frontend origin under LuCI advanced settings → allowed origins (no path), or configure `server.allowOrigins`.
- **OpenWrt uninstall**: `opkg remove clip9 luci-app-clip9` (or `apk del ...`) only removes package files; data and config in `/etc/clip9/` remain.
- **fnOS port changes**: `server.port` in `config.json` has no effect on the `.fpk`; change the port in App Center only.
- **fnOS file ownership**: the service runs as the `clip9` user. If files show up as `root:root`, check whether you are on Docker instead of the native package; see [Data and permissions](/en/install/docker#data-and-permissions).

## Need more information?

- Check parameters and defaults in the [configuration reference](/en/install/config).
- Service logs: `docker logs -f clip9` in Docker; the LuCI **Logs** page or `logread` on OpenWrt; terminal output for the standalone binary.
- When reporting an issue include: install method and version (release tag or `--help` output), `curl /healthz` result, relevant log lines, and any browser console errors.
