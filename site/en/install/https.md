---
title: HTTPS & reverse proxy
description: "Put clip9 behind HTTPS: nginx / Caddy, WebSocket headers, upload body limits, sub-path PREFIX, mkcert self-signed TLS and the PWA requirement."
---

# HTTPS & reverse proxy

## Why HTTPS

- **Installing as a PWA / offline shell**: browsers only register service workers in a secure context (HTTPS or localhost). `http://<ip>:9501` works, but cannot be installed as a standalone app via "Add to Home Screen".
- **Public access**: do not expose an unauthenticated plaintext HTTP service to the public internet. A reverse proxy with a certificate adds a layer on top of the server's access password.

Two approaches: **reverse proxy with a real certificate (recommended)**, or let the server terminate TLS itself (self-signed mkcert, or manually provided cert/key).

## nginx reverse proxy {#nginx-reverse-proxy}

A ready-to-copy config that handles the three easiest things to miss: WebSocket upgrade headers, upload body limit, and long-lived connection timeout.

```nginx
# In http { } (not inside server { }) — picks the Connection header for WebSocket
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 443 ssl http2;
    server_name clip.example.com;

    ssl_certificate     /etc/letsencrypt/live/clip.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/clip.example.com/privkey.pem;

    # nginx allows only 1 MB request bodies by default; one screenshot triggers 413.
    # Raise this above the server's file.limit.
    client_max_body_size 512m;

    location / {
        proxy_pass http://127.0.0.1:9501;   # no trailing slash, no sub-path here
        proxy_http_version 1.1;

        # These two lines are what make WebSocket work. Without them the UI loads
        # and can send, but receives nothing from other devices.
        proxy_set_header Upgrade    $http_upgrade;
        proxy_set_header Connection $connection_upgrade;

        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # /push is a long-lived connection. nginx's default 60s read timeout drops it,
        # causing a reconnect every minute that looks like an unstable network.
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }
}
```

## Caddy reverse proxy {#caddy-reverse-proxy}

```text
clip.example.com {
    encode zstd gzip

    # Caddy forwards the WebSocket Upgrade header and keeps long-lived connections
    # alive without extra configuration
    reverse_proxy 127.0.0.1:9501

    # Upload limit (stops someone filling the disk; adjust as needed)
    request_body {
        max_size 512MB
    }
}
```

## Serving under a sub-path (`https://example.com/clip9/`)

The server understands its own prefix: start with `PREFIX=/clip9` (Docker environment variable), `-prefix /clip9` (standalone binary) or `server.prefix` in the config file. **Do not rewrite the path in the proxy:**

```nginx
location /clip9/ {
    proxy_pass http://127.0.0.1:9501;   # adding `/` or `/clip9/` here breaks the path
}
```

With Caddy, a plain `reverse_proxy 127.0.0.1:9501` is enough; do not strip the prefix with `handle_path`.

## TLS terminated by the server

### Built-in mkcert self-signed TLS (LAN / NAS)

```yaml
environment:
  MKCERT_DOMAIN_OR_IP: clip.example.com    # multiple domains or IPs separated by spaces
  CAROOT: /app/server-node/data/mkcert     # optional: keep the root CA in the data directory
```

- Certificates and key are generated as `cert.pem` and `key.pem` in the data directory.
- Inside the container the root CA defaults to `/root/.local/share/mkcert/rootCA.pem`. Copy it out and install it as a trusted root CA on every device that connects, otherwise browsers reject it.
- With `CAROOT` set, the root CA lives at `/app/server-node/data/mkcert/rootCA.pem` and survives container recreation.
- Self-signed certificates are only for devices you control; use a reverse proxy with a public CA for public users.

### Manual certificate paths

- Docker environment variables: `MANUAL_KEY_PATH` and `MANUAL_CERT_PATH` (both must be set and the files must exist).
- Standalone binary / config file: `-cert` / `-key` or `server.cert` / `server.key`.

Priority: manual paths > mkcert > TLS disabled. All certificate paths must be visible to the server (in Docker, mount the certificate files into the container).

## Verify

```bash
curl -I https://clip.example.com                 # HTTP/2 200 (or a login page)
curl -fsS https://clip.example.com/healthz       # ok
```

Open `https://clip.example.com` in a browser; the UI should load and can now be installed as a PWA. If it loads but you cannot receive messages from others, or it disconnects about once a minute, check the nginx WebSocket headers and `proxy_read_timeout` first. See [Troubleshooting](/en/install/troubleshoot).
