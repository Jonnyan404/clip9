---
title: 其他方式
description: "独立二进制、Homebrew、桌面客户端、Android 开服、快捷指令、Cloudflare Workers、前后端分离与源码构建。"
---

# 其他方式

除了 [Docker](/install/docker) 和 [OpenWrt](/install/openwrt)，clip9 还提供这些安装方式。所有服务端方式装完都监听 `9501`、用同一个 `/healthz` 检查。

## 独立二进制 {#standalone-binary}

从 [Releases](https://github.com/Jonnyan404/clip9/releases) 下载对应平台的 `clip9-cli` 压缩包，解压后直接运行：

```bash
./clip9-cli -port 9501 -auth mypassword123
```

常用参数：`-host`、`-port`、`-auth`、`-config`、`-data`、`-static`、`-allow-origin`、`-prefix`、`-history`、`-text_limit`、`-file_expire`、`-file_limit`、`-cert`、`-key`、`-dbpath`、`-storage`；完整说明跑 `./clip9-cli --help`。

- 每个参数也可以用环境变量：`CLIP9_` + 参数名大写（例如 `CLIP9_PORT`、`CLIP9_CONFIG`）；命令行优先。
- 配置文件默认是当前目录的 `config.json`，不存在时自动生成一份默认配置；字段见 [配置参考](/install/config)。
- 需要不带前端的版本时用 `clip9-cli-noui`，见 [前后端分离部署](#frontend-backend-split)。

## Homebrew {#homebrew}

macOS / Linux 可以用 Homebrew 装两份不同的东西：

```bash
# 服务端（命令行 + 内嵌界面），装出来的命令是 clip9-cli
brew install Jonnyan404/tap/clip9

# 桌面客户端（有窗口，自带服务端）
brew install --cask Jonnyan404/tap/clip9
```

- 服务端装完运行 `clip9-cli -port 9501 -auth mypassword123`。
- 升级：`brew upgrade clip9`（服务端）/ `brew upgrade --cask clip9`（桌面端）。公式与 cask 同名，装桌面端**必须带 `--cask`**。
- 桌面端 `.app` 没有签名：第一次打开会被 Gatekeeper 拦，右键 →「打开」，或到「系统设置 → 隐私与安全性」里点「仍要打开」。
- 公式与 cask 由发布流程自动推到 [homebrew-tap](https://github.com/Jonnyan404/homebrew-tap)，先 `brew update` 再升级才会看到新版本。

## 桌面客户端 {#desktop-client}

桌面端（Tauri 壳）**自带服务端**，适合只想在电脑上用的场景：从 [Releases](https://github.com/Jonnyan404/clip9/releases) 下载对应系统的安装包（macOS `.dmg`、Windows `.msi` / `.exe`、Linux `.deb` / `.AppImage`），装完直接打开就是界面，不需要另起 Docker 或二进制。

Windows / macOS / Linux 的产物遵循 `clip9-desktop-v<版本>-<平台>-<架构>.<扩展名>` 命名。桌面端内置的服务端默认跑在本机 **9502** 端口（避开你自己部署的 9501 实例），窗口内的网页视图连 `http://127.0.0.1:9502`；它可以同步系统剪贴板。要让手机等其他设备访问，建议另找一台常开的机器用 Docker / 二进制部署服务端，而不是依赖桌面端。

## Android 手机当服务端 {#android-phone-as-a-server}

从 [Releases](https://github.com/Jonnyan404/clip9/releases) 下载 `clip9-android-v<版本>.apk`（一个合并包，包含三种 ABI）安装，打开后设端口 / 密码，点「启动服务」。同一局域网里的设备访问 `http://手机IP:9501` 即可。

## 手机快捷指令 {#shortcuts}

- **Android**：仓库里的 [`shortcuts/android/shortcuts.zip`](https://github.com/Jonnyan404/clip9/blob/main/shortcuts/android/shortcuts.zip) 用 HTTP Shortcuts 导入；包含「发送文件」「展示文件」等捷径。这两条已内置 **5 分钟超时**；如果仍然超时，按弹窗提示在 HTTP Shortcuts 里点开对应捷径 → 编辑 → 高级设置 → 超时时间，调到 10 分钟或更长。
- **Apple（iOS / macOS）**：仓库 [`shortcuts/apple/`](https://github.com/Jonnyan404/clip9/tree/main/shortcuts/apple) 下提供 `Clip9-Send-Text.shortcut`、`Clip9-Send-File.shortcut`、`Clip9-Receive.shortcut`、`Clip9-Receive-By-ID.shortcut`。下载后双击导入「快捷指令」App，按提示填服务器地址、房间名、密码与设备名，然后手动各运行一次授权网络与通知权限。

## Cloudflare Workers {#cloudflare-workers}

基于 Workers + D1 + R2 的无服务器部署：Workers 负责 API 与 WebSocket，D1 存历史与文件元数据，R2 存文件本体的，静态前端放 Workers Static Assets。

- **GitHub Actions 自动部署**：在仓库 Settings → Secrets 配置 `CF_API_TOKEN`、`CF_ACCOUNT_ID`、`AUTH_PASSWORD`、`ROOM_AUTH_JSON` 等，推送 `main` 命中前端或 Worker 路径即自动部署；也可手动运行 `Deploy Cloudflare Worker` 工作流。
- **本地部署**：需要 Node.js ≥ 22.12 与 Wrangler（`npm install -g wrangler && wrangler login`），然后：

  ```bash
  cd cloudflare
  bash deploy.sh
  ```

完整 Secret 列表、D1 / R2 开通、公开实例的配额保护（`FILE_LIMIT`、`FILE_TOTAL_LIMIT`、`FILE_EXPIRE`、`FILE_CLEANUP`）与演示站配置见仓库里的 [`cloudflare/README.md`](https://github.com/Jonnyan404/clip9/blob/main/cloudflare/README.md)。

## 前后端分离部署 {#frontend-backend-split}

界面放 CDN 或任意静态托管，机器只跑 API。前后端各有一份发布产物：

1. **后端**：用 `clip9-cli-noui-<版本>-<架构>.tar.gz`（不带内嵌前端，`/` 只有一页说明），启动时把前端来源写进白名单：

   ```bash
   ./clip9-cli-noui -port 9501 -auth mypassword123 -allow-origin https://clip.example.com
   ```

   等价于 `server.allowOrigins` 数组（或 Docker 的 `ALLOW_ORIGINS`，逗号分隔）。**不能省**：浏览器每条接口都是跨源的，缺了会被 CORS 拦下而服务端没有日志。

2. **前端**：下载 `clip9-web-<版本>.tar.gz`，解包后是一份纯静态站点。把根目录 `config.js` 改成后端地址：

   ```js
   window.__CLIP9_API_BASE__ = 'https://api.example.com/';   // 留空 = 与页面同源
   ```

   也可以在界面「设置 → 服务器 → 后端地址」里填（存本机，优先于 `config.js`，可保存多个后端来回切）；该入口在桌面客户端的网页视图里不显示。

注意与同源部署的两点差异：

- **分享链接**会指向前端域名（`<前端>/s/<token>`），分享页由前端渲染；社交平台的 OG 预览卡片只在同源部署时才有。
- **静态托管要开 SPA 回退**（所有路径 → `index.html`，Netlify `_redirects` / Nginx `try_files` 等都行），否则 `/s/<token>`、`/board` 这类深链直接 404。后端的 `-prefix` 与前端的子目录互不影响，各自配置。

## 从源码构建 {#build-from-source}

前置：Node.js ≥ 22、Rust stable。

```bash
cd web && npm install && npm run deploy    # 构建前端并同步进 rust/crates/server/static/
cd ../rust && cargo build --release -p clip9-server
```

- `cargo` 必须在 `rust/` 目录里跑，仓库根没有 `Cargo.toml`。
- 前端产物不在仓库里；只跑 `cargo build` 编出来的服务端**没有内嵌界面**，浏览器打开只会看到一页说明。要带界面就先执行上面的 `npm run deploy`。
- 本地开发不需要这一步：`cd web && npm run dev` 由 Vite 提供页面，服务端只当接口用。
- 产物在 `rust/target/release/clip9-server`；跑起来后同样用 `curl -fsS http://127.0.0.1:9501/healthz` 检查。

## 下一步

- 配好访问密码、HTTPS 与子路径：[HTTPS 与反向代理](/install/https)
- 调整历史上限、文件大小、房间密码：[配置参考](/install/config)
- 从 Go 版搬数据：[从 Go 版迁移](/install/migrate)
