---
title: Split frontend/backend deployment
description: "Host the UI on a CDN or static host and run only the API: clip9-cli-noui backend, clip9-web frontend, allowOrigins CORS whitelist and SPA fallback."
---

# Split frontend/backend deployment

Host the UI on a CDN or any static host while a machine runs only the API. Both halves have their own release artifacts.

## Backend

Use `clip9-cli-noui-<version>-<arch>.tar.gz` (no embedded frontend; `/` only shows a note). On start, whitelist the frontend origin:

```bash
./clip9-cli-noui -port 9501 -auth mypassword123 -allow-origin https://clip.example.com
```

- Equivalent to the `server.allowOrigins` array (repeatable), or Docker's comma-separated `ALLOW_ORIGINS`. The Docker image tags are `noui` / `vX.Y.Z-noui`; see [Docker: image variants](/en/install/docker#image-variants).
- **Do not skip the whitelist**: every browser API call is cross-origin, and without it CORS blocks them with nothing in the server log.
- Include only scheme + host + port, no path. Malformed entries log a warning at startup and are ignored.

## Frontend

Download `clip9-web-<version>.tar.gz`; it is a static site. Point it at the backend in the root `config.js`:

```js
window.__CLIP9_API_BASE__ = 'https://api.example.com/';   // empty = same origin as the page
```

You can also set it under Settings → Server → Backend address (stored locally, overrides `config.js`, multiple backends can be saved and switched). That entry is hidden in the desktop client's webview.

## Differences from same-origin deployments

- **Share links** point at the frontend domain (`<frontend>/s/<token>`) and the share page is rendered by the frontend. Social OG preview cards only work in same-origin deployments.
- **Static hosting needs SPA fallback** (all paths → `index.html`; Netlify `_redirects` or Nginx `try_files` work). Otherwise deep links such as `/s/<token>` and `/board` return 404.
- The backend `-prefix` and the frontend sub-path are independent.

## Verify

```bash
curl -fsS https://api.example.com/healthz   # should return ok
```

Opening the frontend URL should let you sign in and send/receive messages. If it cannot connect or messages do not sync, see the CORS section in [Troubleshooting](/en/install/troubleshoot).

## Next steps

- Add TLS and a reverse proxy to the backend: [HTTPS & reverse proxy](/en/install/https)
- Configuration fields and CORS: [Configuration reference](/en/install/config)
- Other install methods: [Choose an install method](/en/install/)
