---
title: 其他方式
description: "桌面客户端、手机快捷指令与从源码构建。独立二进制、Homebrew、Android 开服、Cloudflare Workers 与前后端分离部署已各自成页。"
---

# 其他方式

独立二进制、Homebrew、Android 手机当服务端、Cloudflare Workers 与前后端分离部署已经各自成页；这里保留桌面客户端、手机快捷指令和从源码构建。

## 桌面客户端 {#desktop-client}

桌面端（Tauri 壳）**自带服务端**，适合只想在电脑上用的场景：从 [Releases](https://github.com/Jonnyan404/clip9/releases) 下载对应系统的安装包（macOS `.dmg`、Windows `.msi` / `.exe`、Linux `.deb` / `.AppImage`），装完直接打开就是界面，不需要另起 Docker 或二进制。

Windows / macOS / Linux 的产物遵循 `clip9-desktop-v<版本>-<平台>-<架构>.<扩展名>` 命名。桌面端内置的服务端默认跑在本机 **9502** 端口（避开你自己部署的 9501 实例），窗口内的网页视图连 `http://127.0.0.1:9502`；它可以同步系统剪贴板。要让手机等其他设备访问，建议另找一台常开的机器用 [Docker](/install/docker) 或 [独立二进制](/install/binary) 部署服务端，而不是依赖桌面端。

macOS / Linux 也可以用 Homebrew cask 安装桌面端，见 [Homebrew](/install/homebrew)。

## 手机快捷指令 {#shortcuts}

- **Android**：仓库里的 [`shortcuts/android/shortcuts.zip`](https://github.com/Jonnyan404/clip9/blob/main/shortcuts/android/shortcuts.zip) 用 HTTP Shortcuts 导入；包含「发送文件」「展示文件」等捷径。这两条已内置 **5 分钟超时**；如果仍然超时，按弹窗提示在 HTTP Shortcuts 里点开对应捷径 → 编辑 → 高级设置 → 超时时间，调到 10 分钟或更长。
- **Apple（iOS / macOS）**：仓库 [`shortcuts/apple/`](https://github.com/Jonnyan404/clip9/tree/main/shortcuts/apple) 下提供 `Clip9-Send-Text.shortcut`、`Clip9-Send-File.shortcut`、`Clip9-Receive.shortcut`、`Clip9-Receive-By-ID.shortcut`。下载后双击导入「快捷指令」App，按提示填服务器地址、房间名、密码与设备名，然后手动各运行一次授权网络与通知权限。

服务端可以是你自己部署的实例，也可以配合 [Android 手机当服务端](/install/android) 使用。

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
