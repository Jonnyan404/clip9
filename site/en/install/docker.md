---
title: Docker
description: "Run clip9 with Docker or Docker Compose, including data directory, image variants, non-root permissions and upgrades."
---

# Docker

Docker is the recommended install method for Linux, macOS and Windows servers as well as NAS systems with Docker. For every configuration field and environment variable, see the [configuration reference](/en/install/config).

## Run with docker run

```bash
docker run -d --name clip9 \
  --init \
  -p 9501:9501 \
  -v /path/to/data:/app/server-node/data \
  -e AUTH_PASSWORD=change-me \
  ghcr.io/jonnyan404/clip9:latest
```

| Flag | Purpose |
| --- | --- |
| `--init` | **Required.** The server does not handle SIGTERM. With it, `docker stop` usually exits in under a second; without it, Docker waits the full 10-second timeout and sends SIGKILL. |
| `-p 9501:9501` | Map the default port to the host; update it if you change `LISTEN_PORT`. |
| `-v /path/to/data:/app/server-node/data` | Data directory: `clip9.redb` (history and metadata) and `uploads/` (uploaded files). |
| `-e AUTH_PASSWORD=...` | Global access password. If unset, authentication is off — always set one before exposing the service. |

> On **first start**, the container entrypoint turns environment variables into `/app/server-node/config.json`. An existing file is left untouched. To change configuration, edit the environment variables in `docker run` / Compose and recreate the container, rather than editing the file inside the container (see "Data and permissions" below).

## Docker Compose

```yaml
services:
  clip9:
    container_name: clip9
    restart: always
    init: true
    ports:
      - "9501:9501"
    environment:
      AUTH_PASSWORD: ${AUTH_PASSWORD:-}
      ROOM_AUTH_JSON: '${ROOM_AUTH_JSON:-{}}'
      PREFIX: ${PREFIX:-}
      MESSAGE_NUM: ${MESSAGE_NUM:-}
      TEXT_LIMIT: ${TEXT_LIMIT:-}
      FILE_EXPIRE: ${FILE_EXPIRE:-}
      FILE_LIMIT: ${FILE_LIMIT:-}
    volumes:
      - /path/to/data:/app/server-node/data
    image: ghcr.io/jonnyan404/clip9:latest
```

```bash
docker compose up -d
```

- The repository's [`docker-compose.yml`](https://github.com/Jonnyan404/clip9/blob/main/docker-compose.yml) includes a `healthcheck` and the complete environment list.
- Environment variable names match the Go version. See the [configuration reference](/en/install/config) for all variables, defaults and their config file fields.
- If `ghcr.io` is slow or unreachable, replace `image` with `jonnyan404/clip9:latest` (the same image on Docker Hub).

## Image variants {#image-variants}

| Tag | Contents | When to use |
| --- | --- | --- |
| `latest` / `vX.Y.Z` | Server with embedded frontend | Default. The container serves the UI at `http://<address>:9501` |
| `noui` / `vX.Y.Z-noui` | No frontend (`/` explains this); everything else is the same | Split deployment: host the UI on a CDN or static host, keep this container as the API |

`latest` moves on stable releases only; prereleases are published as `vX.Y.Z` tags only. A `noui` deployment must set `ALLOW_ORIGINS` to the frontend origin. See [Other methods: split deployment](/en/install/other#frontend-backend-split).

## Data and permissions {#data-and-permissions}

- The data directory is `/app/server-node/data` and holds `clip9.redb` and `uploads/`. Back it up by copying the whole directory.
- The container runs as root by default, so files created on a NAS shared folder are owned by `root:root`. To run as a normal user:

  ```yaml
  user: "1000:1000"
  ```

  and `chown` the host data directory to that user. When running as non-root, the entrypoint writes the generated config into the data directory instead (since `/app/server-node` is not writable).
- On a NAS, keep the data directory inside a shared folder — not on the system disk or inside Docker's own data directory — for example `/vol1/1000/docker/clip9/data`. See [NAS & fnOS](/en/install/nas) for more.

## Verify and upgrade

```bash
curl -fsS http://127.0.0.1:9501/healthz    # should return ok
docker logs --tail 50 clip9
```

Upgrade:

```bash
docker pull ghcr.io/jonnyan404/clip9:latest
docker stop clip9 && docker rm clip9
# Recreate with the same command / compose file; the data volume is unchanged
docker compose up -d
```

Back up the data directory before upgrading. Moving from the Go version: [Migrate from Go](/en/install/migrate). For HTTPS or sub-path reverse proxying: [HTTPS & reverse proxy](/en/install/https).
