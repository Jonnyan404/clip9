---
layout: home
title: clip9 Docs
titleTemplate: false
description: "Installation, configuration and troubleshooting docs for clip9, a self-hosted cross-device clipboard."
hero:
  name: clip9
  text: Self-hosted cross-device clipboard
  tagline: Send text, images and files instantly between phones, computers and routers. A single static Rust binary — your data stays on your own machine.
  actions:
    - theme: brand
      text: Choose an install method
      link: /en/install/
    - theme: alt
      text: GitHub
      link: https://github.com/Jonnyan404/clip9
features:
  - title: Copy and it syncs
    details: Real-time bidirectional WebSocket push; history is paged over HTTP, and the desktop app can sync the system clipboard silently.
  - title: Runs almost anywhere
    details: Docker, native fnOS package, OpenWrt + LuCI, Android as a server, Cloudflare Workers, standalone binaries or build from source.
  - title: Lightweight
    details: One static Rust binary plus redb. It runs on a router with 16 MB flash, and a backup is just the data directory.
  - title: Many ways to view
    details: Timeline, glance, sticky notes, board, action bench, convert and timeline views, with built-in Markdown, JSON, pinyin and more.
  - title: Sharing and automation
    details: Share links with limits and optional passwords; scheduled automation posts processed text into rooms via cron.
  - title: Your data stays yours
    details: No third-party cloud or account system. All messages and uploaded files live on your machine. MIT licensed.
---

<script setup>
import { withBase } from 'vitepress'
</script>

## Running in three minutes

```bash
docker run -d --name clip9 \
  --init \
  -p 9501:9501 \
  -v /path/to/data:/app/server-node/data \
  ghcr.io/jonnyan404/clip9:latest
```

Open `http://<server-address>:9501` in a browser when it is up. Do not drop `--init`. See [Choose an install method](/en/install/) for every other platform.

## What it looks like

<div class="shot-grid">
  <figure>
    <img :src="withBase('/shots/web.png')" alt="clip9 web app">
    <figcaption>Web</figcaption>
  </figure>
  <figure>
    <img :src="withBase('/shots/desktop.png')" alt="clip9 desktop app">
    <figcaption>Desktop</figcaption>
  </figure>
  <figure>
    <img :src="withBase('/shots/mobile.png')" alt="clip9 on mobile">
    <figcaption>Mobile</figcaption>
  </figure>
</div>

## How to read these docs

- First install: start at [Choose an install method](/en/install/) and pick the shortest path for your device.
- Already running: see [HTTPS & reverse proxy](/en/install/https) and [Configuration reference](/en/install/config).
- Moving from the Go version: read [Migrate from Go](/en/install/migrate).
- Hit an error: check [Troubleshooting](/en/install/troubleshoot).
- Building a client or script: read the [API spec](https://jonnyan404.github.io/clip9/spec.html).
