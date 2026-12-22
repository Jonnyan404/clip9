---
title: NAS & fnOS
description: "Install clip9 on fnOS, Synology, UGREEN, Zspace and other NAS systems using the native fnOS package or Docker."
---

# NAS & fnOS

Most NAS systems ship with Docker (fnOS has its Docker app, Synology has Container Manager, and UGREEN/Zspace have their own app stores), so you can follow [Docker](/en/install/docker). fnOS also has a native package that does not need Docker.

## Native fnOS package (`.fpk`)

| File | Target hardware |
| --- | --- |
| `clip9-fnos-v<version>-x86.fpk` | x86_64 fnOS (most machines) |
| `clip9-fnos-v<version>-arm.fpk` | ARM fnOS (rk3588 / Kunpeng / Phytium and similar) |

### Install

1. Download the `.fpk` for your architecture from [Releases](https://github.com/Jonnyan404/clip9/releases).
2. In fnOS, open **App Center** → **Manual install** (top right) → choose the `.fpk`.
3. A **clip9** icon appears on the desktop; click it to open the UI (`http://<NAS>:9501`). A shared folder named **clip9** appears in File Manager — that is the data directory.

### Data and configuration

```text
<app data directory>/
├── config.json     generated on first start; edit and restart the app
├── clip9.redb      history (text / metadata)
└── uploads/        uploaded files
```

- Because the data lives in a shared folder, fnOS's built-in backup tasks include it, and you can browse uploaded files over SMB.
- `config.json` uses the same fields as the [configuration reference](/en/install/config). Restart the app in App Center after editing.
- The port is not read from `server.port` in `config.json`: the service start script passes the port declared by the app, so change the port only in **App Center**.
- The service runs as the `clip9` user (the package declares `run-as: package`), and files in the shared folder belong to it, so normal SMB accounts can delete them.
- App Center does not auto-update. To upgrade, download the new package and install it again; the data directory is preserved.
- Back up the data directory before uninstalling. Whether uninstall removes the data directory depends on the platform and is not guaranteed.

See [`fnos/README.md`](https://github.com/Jonnyan404/clip9/blob/main/fnos/README.md) in the repository for more details.

## Docker on a NAS

Follow [Docker](/en/install/docker), with a few NAS-specific notes:

- **Put the data directory in a shared folder**, not on the system disk or inside Docker's own data directory (such as `/vol1/@docker`). Only then will uploaded files show up in File Manager and be picked up by the NAS backup tasks. For example:

  ```yaml
  volumes:
    - /vol1/1000/docker/clip9/data:/app/server-node/data
  ```

- **Slow `ghcr.io`**: switch the image to `jonnyan404/clip9:latest` (the same image on Docker Hub).
- **File ownership**: the container runs as root by default, so files in the shared folder are `root:root`. To run as a normal user, add `user: "1000:1000"` to compose and `chown` the data directory accordingly; the generated config then lands in the data directory as `config.json`.
- **HTTPS is required for PWA install**: browsers only register service workers in a secure context. `http://<NAS-IP>:9501` works, but cannot be installed as an app. Two options:
  1. Reverse proxy with a real certificate (recommended); see [HTTPS & reverse proxy](/en/install/https).
  2. Built-in mkcert self-signed certificates: set `MKCERT_DOMAIN_OR_IP`, then install the generated root CA (`rootCA.pem`) on your phone as trusted. Add `CAROOT=/app/server-node/data/mkcert` to keep the CA inside the data directory.
- **Reverse proxy**: must pass the WebSocket `Upgrade` for `/push` and raise the upload body limit. For a sub-path, use `PREFIX=/clip9` instead of rewriting paths in the proxy. Ready-to-copy configs are in [HTTPS & reverse proxy](/en/install/https).

## Verify

```bash
curl -fsS http://<nas-address>:9501/healthz    # should return ok
```

Open `http://<nas-address>:9501` in a browser; you should see the UI. If not, see [Troubleshooting](/en/install/troubleshoot).
