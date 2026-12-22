---
title: Migrate from Go
description: "Use the migrate subcommand to move cloud-clipboard-go history.json and uploads into clip9, with dry-run and idempotent reruns."
---

# Migrate from Go

> The Go version (`cloud-clipboard-go`) is no longer maintained. This guide is for people already running it and moving their data over. The move is one-way; there is no keeping both in sync afterwards.

One subcommand moves `history.json` and `uploads/` from the Go data directory into clip9's redb database and copies the files. **The source data is never modified**, byte for byte (it is your fallback), and **rerunning does not import duplicates**.

## Stop the service, then do a dry run

Migration must run while the **service is stopped**: redb takes an exclusive lock and the running service blocks it. That is also why migration is a subcommand rather than an automatic import on first start.

```bash
clip9-cli migrate -from /old/data -dry-run   # read-only, report only, writes nothing
clip9-cli migrate -from /old/data            # run for real once the report looks right
```

> If your server binary is named `clip9-server`, use that instead of `clip9-cli`; the subcommand is the same. `-data` selects the target data directory (default `./data`). `-config` only reads `dbPath` / `storageDir` from a config file and never generates one.

## What gets migrated

| Go data | Where it goes in clip9 |
| --- | --- |
| `history.json` entries in `receive` | Messages table |
| `history.json` entries in `file` | File registry |
| `uploads/<uuid>` | Copied unchanged into the new data directory's `uploads/` |

**Not migrated**: `share-log.json` (short-lived share records) and `tasks.json` (configuration, not data).

- **Idempotent**: existing ids are skipped; rerunning does not insert duplicates. Any duplicate insert would bump the room message count (visible on `/rooms`).
- **Source stays read-only**: the tool never edits or deletes the Go data directory. Deleting the old directory after a successful migration is up to you.

## Migrating a Docker deployment

In Docker, the data directory is the same mounted volume as the Go version; no volume changes are needed. But the container entrypoint does not accept `migrate`, so override the entrypoint:

```bash
docker stop clip9
docker run --rm --entrypoint /app/server-node/clip9-cli \
  -v /your/data:/app/server-node/data \
  ghcr.io/jonnyan404/clip9:latest \
  migrate -from /app/server-node/data -dry-run

# Remove -dry-run and run again once the report looks right
docker start clip9
```

## The config file gotcha

The Go version's `config.json` may contain `#` comments, but clip9 parses **strict JSON** — no comments or trailing commas. Parse errors exit immediately, deliberately: Go would log one line and keep running with defaults, which means a typo could start the service without a password.

Strip comments before reusing an old `config.json`, or let the Docker entrypoint generate a fresh one from environment variables.

## Check after migrating

1. Start the service: `docker start clip9` or `clip9-cli -port 9501`.
2. Open the UI and confirm history and files are present. A quick API check:

   ```bash
   curl "http://127.0.0.1:9501/content?room=default"
   ```

3. Verify global and room passwords behave as expected (see [Auth and rooms](/en/install/config#auth-and-rooms)). Delete the old data directory only after everything checks out.
