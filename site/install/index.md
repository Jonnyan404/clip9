---
title: 选择安装方式
description: "根据你的设备选择 clip9 的安装方式，并用三步确认服务确实跑起来了。"
---

# 选择安装方式

clip9 装好后就是一个监听 **9501** 端口的服务：浏览器打开 `http://<服务器地址>:9501` 就是界面。先按你的设备选一条路：

| 你的情况 | 推荐方式 | 详细步骤 |
| --- | --- | --- |
| 有服务器或 NAS，能跑 Docker | **Docker（推荐）** | [Docker 部署](/install/docker) |
| 飞牛 fnOS，不想开 Docker | **fnOS 原生包（`.fpk`）** | [NAS 与 fnOS](/install/nas) |
| 有一台 OpenWrt 路由器 | 服务端包 + LuCI 界面 | [OpenWrt 路由器](/install/openwrt) |
| 想直接跑单个二进制（Linux / macOS / Windows） | 独立二进制 | [独立二进制](/install/binary) |
| macOS / Linux 想用包管理器 | Homebrew | [Homebrew](/install/homebrew) |
| 不想维护服务器，或要做公开演示 | Cloudflare Workers | [Cloudflare Workers](/install/workers) |
| 界面放 CDN、机器只跑 API | 前后端分离 | [前后端分离部署](/install/split) |
| 旧 Android 手机作为服务端 | Android 应用开服 | [Android 手机当服务端](/install/android) |
| 只要桌面客户端（自带服务端） | 桌面客户端 | [其他方式](/install/other#desktop-client) |
| 已经在用 Go 版，要搬数据 | 先装新版，再迁移 | [从 Go 版迁移](/install/migrate) |

## 三分钟最短路径：Docker

前提：已安装 Docker，`9501` 端口没有被占用，并准备一个可写的数据目录。

```bash
docker run -d --name clip9 \
  --init \
  -p 9501:9501 \
  -v /path/to/data:/app/server-node/data \
  ghcr.io/jonnyan404/clip9:latest
```

- `--init` **不要省**：服务端没有处理 SIGTERM，不加时 `docker stop` 要等满 10 秒超时才被强杀；加了通常不到 1 秒退出。
- `latest` 只在正式发布时更新；想固定版本或装预发布，把标签换成具体的 `vX.Y.Z`。
- 上传的文件和数据库都在挂载的 `/path/to/data` 里。
- 拉不动 `ghcr.io` 可以换 Docker Hub：`jonnyan404/clip9:latest`（同一个镜像）。

## 确认装好了

1. 浏览器打开 `http://<服务器地址>:9501`，能看到界面（设了访问密码会先要求登录）。
2. 在服务器本机执行 `curl -fsS http://127.0.0.1:9501/healthz`，应返回 `ok`。
3. Docker 用户可看 `docker logs clip9`；二进制或 OpenWrt 的日志位置见对应页面。

打不开或页面报错，先看 [常见问题与排错](/install/troubleshoot)。

## 装好之后

- **设访问密码**：给 `AUTH_PASSWORD`（Docker）或 `-auth`（独立二进制）填一个密码，别把没有密码的服务直接暴露到公网。房间级密码见 [配置参考](/install/config#auth-and-rooms)。
- **要装成 PWA**：需要 HTTPS。浏览器只在安全上下文里注册 Service Worker；用反向代理 + 真证书最稳，见 [HTTPS 与反向代理](/install/https)。
- **手机怎么用**：同一局域网内，手机浏览器打开同样的 `http://<服务器地址>:9501` 即可；想在手机桌面像 App 一样打开，先配好 HTTPS 再「添加到主屏幕」。
- **容量限制**：默认历史 50 条、文本 4096 字节、文件 1 小时过期；单文件上限 Docker 默认 100 MiB、独立二进制默认 256 MiB。都可在 [配置参考](/install/config) 里改。
