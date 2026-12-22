---
title: Configuration reference
description: "clip9 config.json fields, CLI flags and Docker environment variables, plus data directory and backups."
---

# Configuration reference

The server reads a JSON config file (`config.json` by default; generated with defaults if missing). Command-line flags and Docker environment variables can override fields. **The config file must be strict JSON**: no comments, no trailing commas. A parse failure exits immediately — deliberately, so a typo cannot start the service without a password.

## Where config comes from

| How you run it | Source of config |
| --- | --- |
| Standalone binary / desktop app / native fnOS package | `config.json` (override path with `-config` or `CLIP9_CONFIG`); fields below |
| Docker / Compose | On first start, the entrypoint generates `/app/server-node/config.json` from environment variables (an existing file is not touched); variable names match the Go version |
| OpenWrt | Basic UCI options in `/etc/config/clip9` (editable in LuCI); advanced options in `/etc/clip9/config.json` |

- Standalone binary precedence: flags > environment variables (`CLIP9_` plus uppercased flag name, e.g. `CLIP9_PORT`) > config file. String flags override only when non-empty; numeric flags only when greater than 0. See `--help` for all flags.
- Docker: environment variables are written into the config by the entrypoint; recreate the container after changes. When running as non-root, the config is written into the data directory as `config.json`.
- `dbPath` and `storageDir` resolve relative to the data directory (`./data` for the standalone binary, `/app/server-node/data` in Docker).

Default configuration:

```json
{
  "server": {
    "host": ["0.0.0.0"],
    "port": 9501,
    "prefix": "",
    "history": 50,
    "dbPath": "clip9.redb",
    "storageDir": "uploads",
    "auth": false,
    "roomAuth": {},
    "cert": "",
    "key": "",
    "roomList": false,
    "roomCleanup": 3600,
    "allowOrigins": []
  },
  "text": { "limit": 4096 },
  "file": { "expire": 3600, "chunk": 1048576, "limit": 268435456 },
  "automation": {
    "enabled": true,
    "tickSeconds": 30,
    "graceSeconds": 600,
    "defaultTZ": "Asia/Shanghai"
  }
}
```

## `server`

| Field | Default | Description | CLI / Docker env |
| --- | --- | --- | --- |
| `host` | `["0.0.0.0"]` | Listen address array; add IPv6 such as `"::"` if needed | `-host` / `LISTEN_IP`, `LISTEN_IP6` |
| `port` | `9501` | Listen port | `-port` / `LISTEN_PORT` |
| `prefix` | `""` | URL sub-path prefix such as `/clip9`; do not rewrite paths in the proxy | `-prefix` / `PREFIX` |
| `history` | `50` | Messages kept per room | `-history` / `MESSAGE_NUM` |
| `dbPath` | `"clip9.redb"` | redb database file, relative to the data directory | `-dbpath` |
| `storageDir` | `"uploads"` | Uploaded files directory, relative to the data directory | `-storage` |
| `auth` | `false` | Global password: `false` disables auth, a string sets the password | `-auth` / `AUTH_PASSWORD` |
| `roomAuth` | `{}` | Per-room password and retention policy; see [Auth and rooms](#auth-and-rooms) | / `ROOM_AUTH_JSON` |
| `cert` / `key` | `""` | TLS certificate and key paths | `-cert` / `-key`; in Docker use `MANUAL_CERT_PATH` / `MANUAL_KEY_PATH` or `MKCERT_DOMAIN_OR_IP` |
| `roomList` | `false` | Whether to expose the room list | / `ROOM_LIST` |
| `roomCleanup` | `3600` | Empty-room cleanup interval (seconds); only runs when `roomList` is enabled, `<= 0` disables it | — |
| `allowOrigins` | `[]` | Allowed frontend origins for cross-origin access; required for split deployments | `-allow-origin` (appends, repeatable) / `ALLOW_ORIGINS` (comma-separated) |

## Auth and rooms {#auth-and-rooms}

Use `server.auth` for the global password (`AUTH_PASSWORD` in Docker). When rooms need their own passwords or a room should be open, configure `roomAuth`. Keys are room names (an empty room name normalizes to `default`). Each room value accepts four forms:

```json
{
  "server": {
    "auth": "global-pass",
    "roomAuth": {
      "finance": "finance-pass",
      "work": "",
      "public": { "open": true },
      "tuned": { "password": "room-pass", "fileExpire": 3600, "automation": "single" }
    }
  }
}
```

| Form | Meaning |
| --- | --- |
| `"finance": "finance-pass"` | This room uses its own password |
| `"work": ""` | Empty string means **use the global `auth`** |
| `"public": { "open": true }` | Open room: no password required, even when a global password is set |
| Object `{"password": "...", "fileExpire": 3600, "automation": "single"}` | Per-room overrides for password / file expiry seconds / automation policy |

- `fileExpire`: overrides global `file.expire`; `0` means never expire; omit to use the global value.
- `automation`: `none` / `single` / `room`; when omitted it follows the room's auth level (rooms with a password use `room`, open rooms use `none`).
- In Docker this is `ROOM_AUTH_JSON`: pass the raw JSON object without extra escaping.

## `text` and `file`

| Field | Default | Description | CLI / Docker env |
| --- | --- | --- | --- |
| `text.limit` | `4096` | Max text message length (bytes) | `-text_limit` / `TEXT_LIMIT` |
| `file.expire` | `3600` | File expiry in seconds (one hour by default) | `-file_expire` / `FILE_EXPIRE` |
| `file.chunk` | `1048576` | Chunk size for chunked uploads (1 MiB); rarely needs changing | — |
| `file.limit` | `268435456` (256 MiB) | Max size per file; ⚠️ the Docker entrypoint defaults to **104857600 (100 MiB)**, the standalone binary to 256 MiB | `-file_limit` / `FILE_LIMIT` |

> `file.limit` bounds a single file; `file.expire` removes files after expiry. Docker and the binary do not enforce a total-storage cap — for public deployments combine the proxy body limit with something like the Cloudflare version's `FILE_TOTAL_LIMIT`.

## `automation`

Scheduled automation (posting processed text into rooms via cron):

| Field | Default | Description | Docker env |
| --- | --- | --- | --- |
| `automation.enabled` | `true` | Master switch | `AUTOMATION_ENABLED` |
| `automation.tickSeconds` | `30` | Scheduler tick in seconds | — |
| `automation.graceSeconds` | `600` | Grace window for missed triggers (seconds) | — |
| `automation.defaultTZ` | `"Asia/Shanghai"` | Default timezone | `DEFAULT_TZ` |

## Docker environment variable cheat sheet

`LISTEN_IP`, `LISTEN_IP6`, `LISTEN_PORT`, `PREFIX`, `AUTH_PASSWORD`, `ROOM_AUTH_JSON`, `ROOM_LIST`, `ALLOW_ORIGINS`, `MESSAGE_NUM`, `TEXT_LIMIT`, `FILE_EXPIRE`, `FILE_LIMIT`, `AUTOMATION_ENABLED`, `DEFAULT_TZ`, `MANUAL_KEY_PATH`, `MANUAL_CERT_PATH`, `MKCERT_DOMAIN_OR_IP`. Names match the Go version, so switching from Go usually only requires changing the image.

## Data, backup and upgrade

- All persistent data lives in the data directory: `clip9.redb` (history and metadata) + `uploads/` (files) + generated certificates / `config.json` depending on permissions and how you run it.
- Backup: stop the service and copy the whole data directory, or just copy it live. Always back up before upgrading.
- Docker upgrades: pull the new image and recreate the container with the same volume and environment. On fnOS / OpenWrt, download and install the new package (data is kept).
- Moving from the Go version: [Migrate from Go](/en/install/migrate). After editing config, restart: `docker restart clip9`, `/etc/init.d/clip9 restart`, or restart the app in fnOS App Center.
