---
title: OpenWrt router
description: "Install clip9 and the LuCI UI on OpenWrt, choose the right package format and architecture, and configure CORS for the noui variant."
---

# OpenWrt router

On OpenWrt, clip9 runs as a procd-managed service that starts at boot, with an optional LuCI web UI. Once installed, any device on the LAN can open `http://<router-ip>:9501` and use it.

## Pick the right package format

| OpenWrt version | Package format | Installer |
| --- | --- | --- |
| **25.12 and newer** | `.apk` | `apk add` |
| **24.10 and older** | `.ipk` | `opkg install` |

The server and the LuCI UI are **two separate packages**. Install both to get the full web admin UI:

| Artifact | What it is |
| --- | --- |
| `clip9-openwrt-v<version>-<arch>.<ipk\|apk>` | Server with the **embedded frontend** (default) |
| `clip9-noui-openwrt-v<version>-<arch>.<ipk\|apk>` | Server without a frontend, API only (for tiny flash or split deployments) |
| `clip9-luci-openwrt-v<version>-all.ipk` | LuCI UI (`.ipk` format) |
| `clip9-luci-openwrt-apk-v<version>-noarch.apk` | LuCI UI (`.apk` format) |

`clip9-openwrt-*` and `clip9-noui-openwrt-*` are **mutually exclusive** (their files use the same paths); remove one before installing the other. The noui package declares `Provides: clip9`, so the LuCI plugin installs normally and disables its "Open" button with an explanation on the overview page.

## Check the architecture and install

Check your device architecture first. `<arch>` must match the artifact name, otherwise installation fails with `Packages for clip9 found, but incompatible with the architectures configured`:

```bash
cat /etc/apk/arch          # OpenWrt 25.12+ (apk)
opkg print-architecture    # OpenWrt 24.10 and older (ipk)
```

Common values: `x86_64` (64-bit x86 routers); 32-bit ARM routers (`arm_cortex-a5` / `a7` / `a8` / `a9` / `a15_neon-vfpv4`, etc.); 64-bit ARM routers (`aarch64_generic` / `aarch64_cortex-a53` / `a72` / `a76`). **mips / mipsel are not supported.**

Copy the packages to the router and install them (`.ipk` example; replace `<version>` and `<arch>`):

```bash
scp clip9-openwrt-v<version>-<arch>.ipk root@192.168.1.1:/tmp/
scp clip9-luci-openwrt-v<version>-all.ipk root@192.168.1.1:/tmp/
ssh root@192.168.1.1
opkg install /tmp/clip9-openwrt-v<version>-<arch>.ipk /tmp/clip9-luci-openwrt-v<version>-all.ipk
```

For `.apk` on 25.12+:

```bash
apk add --allow-untrusted /tmp/clip9-openwrt-apk-v<version>-<arch>.apk
apk add --allow-untrusted /tmp/clip9-luci-openwrt-apk-v<version>-noarch.apk
```

> The filenames do not contain `server`, but the installed binary is `clip9-server` (`/usr/bin/clip9-server`) and the service script is `/etc/init.d/clip9`.

## Where to configure it

Open `http://<router-ip>:9501`, or go to **Services → Clip9** in LuCI.

| What | Where |
| --- | --- |
| Enable / listen address / port / access password | `/etc/config/clip9` (UCI), also editable in LuCI |
| History and uploaded files | `/etc/clip9/data/` (redb database + `uploads/`) |
| Room passwords, expiry and advanced options | `/etc/clip9/config.json` (generated with defaults if missing) |

```bash
/etc/init.d/clip9 restart    # restart after changing config
/etc/init.d/clip9 status
```

LuCI provides: overview (status, listen parameters, data usage, upstream version check, start/stop), basic settings, advanced settings (room passwords, text/file limits, allowed origins, expert mode to edit `config.json`) and a live log.

### CORS for the noui variant

A deployment without the frontend accesses the API cross-origin. In LuCI, go to **Advanced settings → Allowed origins** and enter the frontend origin, one per line, with no path (for example `https://clip.example.com`). This is equivalent to `server.allowOrigins` in the config file or `-allow-origin` on the command line. Without it the browser blocks every API call while the server log shows no error.

## Uninstall and notes

- Uninstall: `opkg remove clip9 luci-app-clip9` (or `apk del clip9 luci-app-clip9`). This only stops the service and removes package files; `/etc/clip9/` (data and config) stays until you delete it yourself.
- If the LuCI menu does not appear after installing the UI package, restart `uhttpd` (`/etc/init.d/uhttpd restart`).
- History survives reboots because data lives in `/etc/clip9/data` and `/etc` is on the overlay. This is why it is not under `/var/lib` (`/var` usually points to `/tmp`).
- This hand-rolled packaging pipeline does not compile LuCI translations (`.lmo`), so the LuCI UI is Chinese-only.

See [`openwrt/README.md`](https://github.com/Jonnyan404/clip9/blob/main/openwrt/README.md) in the repository for packaging, architecture and implementation details.

## Verify

```bash
curl -fsS http://<router-ip>:9501/healthz   # should return ok
```

If it does not load, see [Troubleshooting](/en/install/troubleshoot).
