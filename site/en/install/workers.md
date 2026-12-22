---
title: Cloudflare Workers
description: "Deploy clip9 serverlessly with Workers + D1 + R2: GitHub Actions auto deploy, local deploy script and quota protection for public instances."
---

# Cloudflare Workers

A serverless deployment built on Workers + D1 + R2 — no server of your own to maintain:

| Component | Responsibility |
| --- | --- |
| Workers | API and WebSocket (Durable Objects) |
| D1 | Message history and file metadata |
| R2 | File contents |
| Workers Static Assets | Static frontend |

## Deploy

- **GitHub Actions auto deploy**: configure `CF_API_TOKEN`, `CF_ACCOUNT_ID`, `AUTH_PASSWORD`, `ROOM_AUTH_JSON` and other secrets under Settings → Secrets. Pushes to `main` touching frontend or Worker paths deploy automatically; you can also run the `Deploy Cloudflare Worker` workflow manually.
- **Local deploy**: requires Node.js ≥ 22.12 and Wrangler (`npm install -g wrangler && wrangler login`), then:

  ```bash
  cd cloudflare
  bash deploy.sh
  ```

## After deploying

Open the Worker URL once deployment completes. Configuration is controlled by Worker environment variables, unlike the self-hosted `config.json`. For the full secret list, D1 / R2 setup steps and custom domain notes, see [`cloudflare/README.md`](https://github.com/Jonnyan404/clip9/blob/main/cloudflare/README.md).

## Public instances

On a public deployment anyone can upload, and the per-file limit (`FILE_LIMIT`) does not cap total storage. Set `FILE_TOTAL_LIMIT`, `FILE_EXPIRE` and `FILE_CLEANUP` together, and add R2 lifecycle rules and usage alerts in the Cloudflare dashboard to avoid runaway billing. See [`cloudflare/README.md`](https://github.com/Jonnyan404/clip9/blob/main/cloudflare/README.md) for the demo configuration and each value.

## Next steps

- Other deployment methods: [Choose an install method](/en/install/)
- Self-hosted server: [Docker](/en/install/docker)
- Client errors: [Troubleshooting](/en/install/troubleshoot)
