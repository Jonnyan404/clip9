---
title: Standalone binary
description: "Download and run the clip9-cli standalone binary: common flags, environment variables, config file and verification."
---

# Standalone binary

Works on Linux, macOS and Windows without Docker or a package manager. Download the `clip9-cli` archive for your platform from [Releases](https://github.com/Jonnyan404/clip9/releases), unpack it and run:

```bash
./clip9-cli -port 9501 -auth mypassword123
```

## Common flags

`-host`, `-port`, `-auth`, `-config`, `-data`, `-static`, `-allow-origin`, `-prefix`, `-history`, `-text_limit`, `-file_expire`, `-file_limit`, `-cert`, `-key`, `-dbpath`, `-storage`. Run `./clip9-cli --help` for the full list.

- Every flag also reads an environment variable: `CLIP9_` plus the uppercased flag name (for example `CLIP9_PORT`, `CLIP9_CONFIG`). Command-line flags win.
- The config file defaults to `config.json` in the current directory and is generated with defaults if missing. Fields and defaults are in the [configuration reference](/en/install/config).
- For a build without the embedded frontend, use `clip9-cli-noui` — see [split deployment](/en/install/split).

## Verify

```bash
curl -fsS http://127.0.0.1:9501/healthz   # should return ok
```

Open `http://<server-address>:9501` in a browser and the UI should appear. If it does not start or load, see [Troubleshooting](/en/install/troubleshoot).

## Next steps

- Public access and sub-paths: [HTTPS & reverse proxy](/en/install/https)
- Tune history, file limits and room passwords: [Configuration reference](/en/install/config)
- Move Go version data: [Migrate from Go](/en/install/migrate)
