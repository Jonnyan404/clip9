<h1 align="center"> clip9 </h1>

<p align="center">
  <a href="https://github.com/Jonnyan404/clip9/releases/latest">
    <img src="https://img.shields.io/github/v/release/Jonnyan404/clip9?color=brightgreen&include_prereleases" alt="release">
  </a>
  <a href="https://github.com/Jonnyan404/clip9/releases">
    <img src="https://img.shields.io/github/downloads/Jonnyan404/clip9/total?color=brightgreen&include_prereleases" alt="downloads">
  </a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="license"></a>
  <img src="https://img.shields.io/badge/Rust-2024_edition-dea584.svg?logo=rust" alt="Rust">
  <img src="https://img.shields.io/badge/Android-Kotlin-3ddc84.svg?logo=android&logoColor=white" alt="Android">
</p>

<p align="center">
  <strong>自托管的跨设备剪贴板 —— 文本、图片、文件在手机、电脑、路由器之间实时互传。</strong><br>
  Rust 重写自 <a href="https://github.com/Jonnyan404/cloud-clipboard-go">cloud-clipboard-go</a>，数据完全握在自己手里。
</p>

<p align="center">
  <a href="https://jonnyan404.github.io/clip9/docs/"><strong>📖 完整文档（简体中文 · 站内全文搜索）</strong></a>
  &nbsp;·&nbsp;
  <a href="https://jonnyan404.github.io/clip9/docs/en/">English docs</a>
</p>

---

## 演示站

> 演示站会不定期清理，长期用请自行部署。

- 地址：https://clip9-demo.clip9.workers.dev
- 加密房间：`demo`　密码：`demo123`

## 群组

- QQ 群：1126256660

## 📸 界面截图

<details>
<summary><b>💻 桌面端</b></summary>

![桌面端](./docs/shots/desktop.png)

</details>

<details>
<summary><b>🌐 网页端</b></summary>

![网页端](./docs/shots/web.png)

</details>

<details>
<summary><b>📱 手机</b></summary>

![手机](./docs/shots/mobile.png)

</details>

---

## 🎯 亮点

| 特性 | 说明 |
|---|---|
| 🔒 **隐私安全** | 部署在自己的机器或服务器上，数据不经过任何第三方 |
| 📦 **部署灵活** | 一个静态二进制同时供应 Docker、裸机、OpenWrt、Android 与飞牛 NAS（`.fpk`）；另有 Cloudflare Serverless 一路 |
| 🌍 **跨平台** | 服务端覆盖 Linux / macOS / Windows / ARM 路由；客户端有桌面端、Android 与快捷指令 |
| ⚡ **实时同步** | WebSocket 双向广播，历史走 HTTP 分页拉取（只推实时、不推全量） |
| 🔐 **认证保护** | 全局密码、按房间独立密码、可续期的会话令牌、带密码的分享链接 |
| 🎨 **多种界面模式** | 时间流 / 时间线 / 速览 / 便签 / 看板等；`?mode=` 让同一个浏览器标签页锁定一种模式 |
| 🧩 **动作库** | 一条内容换个方式看：Markdown、JSON 美化、编解码、注音、日期计算、哈希…… 还能串成流水线 |
| ⏰ **定时自动化** | 按每天 / 每周 / 仅一次 / 5 字段 cron 把渲染好的文本投进房间，正文支持模板变量 |
| 🔗 **分享链接** | 单条内容的短期链接，可限次数、可带密码，分享页自动注入 OG 卡片 |
| 🪶 **轻量** | 内存与体积都很小，16 MB flash 的路由器也能跑 |

---

## 🚀 快速开始

> 服务端默认监听 **9501**。装好之后浏览器打开 `http://<服务器地址>:9501` 就是界面。

### Docker（推荐）

```bash
docker run -d --name clip9 \
  --init \
  -p 9501:9501 \
  -v /path/to/data:/app/server-node/data \
  ghcr.io/jonnyan404/clip9:latest
```

> ⚠️ **`--init` 不要省**：服务端没有处理 SIGTERM；不加时 `docker stop` 要等满 10 秒超时才被强杀，加了通常不到 1 秒退出。
> `latest` 只在正式发布时更新，预发布只推 `vX.Y.Z`；拉不动 `ghcr.io` 可换 Docker Hub 的 `jonnyan404/clip9:latest`（同一份镜像）。

### 完整文档

安装、配置、迁移与排错都收拢在文档站（中英双语、站内全文搜索）：

| 我要做什么 | 去哪看 |
|---|---|
| **按设备选择安装方式**（总入口） | [选择安装方式](https://jonnyan404.github.io/clip9/docs/install/) |
| Docker / Docker Compose / NAS 上用 Docker | [Docker 部署](https://jonnyan404.github.io/clip9/docs/install/docker.html) |
| 飞牛 fnOS 原生包（`.fpk`）与 NAS 注意事项 | [NAS 与 fnOS](https://jonnyan404.github.io/clip9/docs/install/nas.html) |
| OpenWrt 路由器（apk / ipk + LuCI） | [OpenWrt 路由器](https://jonnyan404.github.io/clip9/docs/install/openwrt.html) |
| 独立二进制（Linux / macOS / Windows） | [独立二进制](https://jonnyan404.github.io/clip9/docs/install/binary.html) |
| Homebrew（macOS / Linux，服务端或桌面端） | [Homebrew](https://jonnyan404.github.io/clip9/docs/install/homebrew.html) |
| Cloudflare Workers（Serverless 部署） | [Cloudflare Workers](https://jonnyan404.github.io/clip9/docs/install/workers.html) |
| 前后端分离部署（界面放 CDN，机器只跑 API） | [前后端分离部署](https://jonnyan404.github.io/clip9/docs/install/split.html) |
| Android 手机当服务端 | [Android 手机当服务端](https://jonnyan404.github.io/clip9/docs/install/android.html) |
| 桌面客户端 / 手机快捷指令 / 从源码构建 | [其他方式](https://jonnyan404.github.io/clip9/docs/install/other.html) |
| HTTPS、nginx / Caddy 反向代理、WebSocket、子路径 `PREFIX` | [HTTPS 与反向代理](https://jonnyan404.github.io/clip9/docs/install/https.html) |
| 全部配置字段、环境变量、备份与升级 | [配置参考](https://jonnyan404.github.io/clip9/docs/install/config.html) |
| 把 Go 版的 `history.json` / `uploads/` 搬过来 | [从 Go 版迁移](https://jonnyan404.github.io/clip9/docs/install/migrate.html) |
| 413、收不到消息、PWA 白屏、快捷指令 `timeout` 等 | [常见问题与排错](https://jonnyan404.github.io/clip9/docs/install/troubleshoot.html) |

> 文档源文件在 [`site/`](./site/)（VitePress：`npm install && npm run docs:dev` / `npm run docs:build`）；落地页与 API 规格在 [`docs/`](./docs/)。英文文档可从页面语言菜单或 [/docs/en/](https://jonnyan404.github.io/clip9/docs/en/) 进入。

---

## 🌐 API

- **规格**（Redoc，可切中英）：[jonnyan404.github.io/clip9/spec.html](https://jonnyan404.github.io/clip9/spec.html)
- **英文原文**：[`docs/openapi/clip9.openapi.yaml`](./docs/openapi/clip9.openapi.yaml)（OpenAPI 3.1，32 条路径）
- **中文规格**：[`docs/openapi/clip9.openapi.zh.yaml`](./docs/openapi/clip9.openapi.zh.yaml) —— **生成物**，
  由 [`zh.yaml`](./docs/openapi/zh.yaml) 译文表 + 英文原文拼出（散文已全部译完）；结构由生成保证，两份不会漂。

```bash
curl http://localhost:9501/content/latest          # 最新一条
curl "http://localhost:9501/content?room=work"     # 某个房间的历史
```

---

## 🗂️ 项目结构

<details>
<summary><b>展开</b></summary>

| 目录 | 是什么 |
|---|---|
| `rust/crates/server` | HTTP + WebSocket 服务端（前端产物编在里面） |
| `rust/crates/client` | 连接与同步逻辑（桌面端与 SPA 共用一份契约） |
| `rust/crates/core` | 纯逻辑：配置、动作库、统计、协议类型 |
| `rust/crates/store` | 存储（redb） |
| `rust/crates/desktop` | Tauri 桌面端 |
| `web/` | 网页界面（React + Vite） |
| `android/` | Android 外壳（Kotlin） |
| `cloudflare/` | Workers + D1 + R2 那一路 |
| `openwrt/` | 路由器打包与 LuCI 插件 |
| `shortcuts/` | Apple / Android 快捷指令 |
| `site/` | 文档站（VitePress，中英双语 + 全文搜索） |
| `docs/` | 落地页、API 规格（Redoc）与 OpenAPI 源文件 |

</details>

---

## 🤝 贡献

欢迎 Issue 与 PR。提交前请跑门禁（**零警告是硬要求**）：

```bash
cd rust
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
cargo test  --workspace
```

> ℹ️ 仓库里有一份内部的工程约定与设计稿（`dev-docs/`），它**刻意不入库** —— 里面混着工作过程记录。
> 所以代码注释里会看到 `见 dev-docs/…` 这类指针，对只拿到仓库的人来说那些指向的是不存在的东西，
> 这是**有意的取舍**。

---

## 📄 许可证与致谢

基于 [MIT License](./LICENSE) 开源。

前端与后端最初 fork 自 [TransparentLC/cloud-clipboard](https://github.com/TransparentLC/cloud-clipboard)
与 [yurenchen000/cloud-clipboard](https://github.com/yurenchen000/cloud-clipboard)，
以及它的 Go 前身 [Jonnyan404/cloud-clipboard-go](https://github.com/Jonnyan404/cloud-clipboard-go)。

---

## ☕ 支持项目

如果这个项目帮到了你，欢迎 ⭐ Star，或通过以下方式支持我们：

### 💰 赞赏捐助

你的支持是我们继续维护和改进项目的动力！

| 方式 | 二维码 |
|------|--------|
| **微信** | <img src="https://github.com/Jonnyan404/cloud-clipboard-go/blob/main/wechat.png" width="300" alt="微信赞赏码"> |

### 🌟 其他支持方式

- [【腾讯云】2核2G云服务器新老同享 99元/年，续费同价](https://cloud.tencent.com/act/cps/redirect?redirect=6150&cps_key=0b1dfaf9bb573dac05abef76202dc8cc&from=console)
- [【阿里云】2核2G云服务器新老同享 99元/年，续费同价](https://www.aliyun.com/daily-act/ecs/activity_selection?userCode=79h2wrag)
