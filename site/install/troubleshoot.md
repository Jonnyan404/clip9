---
title: 常见问题与排错
description: "clip9 常见故障排查：9501 打不开、上传 413、WebSocket 收不到消息、PWA 白屏、反向代理与子路径、快捷指令 timeout。"
---

# 常见问题与排错

先做三个基本检查：

```bash
curl -fsS http://127.0.0.1:9501/healthz    # 服务端活着应返回 ok
docker logs --tail 50 clip9                 # Docker 部署看日志
```

## 浏览器打不开 `http://<地址>:9501`

- 确认服务在跑：`/healthz` 返回 `ok`、容器状态正常。
- 确认端口和监听地址：默认 `9501`；Docker 要 `-p 9501:9501`；`LISTEN_PORT` / `-port` 改了端口后访问地址也要改。
- 端口被占用：换一个端口，或停掉占用它的进程。
- 从别的设备访问：检查防火墙 / 安全组是否放行 9501，确认 `LISTEN_IP` 不是只监听 `127.0.0.1`。
- 通过反代访问报 502：反代目标应是 `http://127.0.0.1:9501`，且 `proxy_pass` 结尾不要带 `/` 或子路径。

## 上传报 413 / `Payload Too Large` / `file_too_large`

- **反向代理**：nginx 默认只放行 1 MB 请求体，Caddy 也有默认限制。把 `client_max_body_size` / `request_body max_size` 调到比 `file.limit` 更大，见 [HTTPS 与反向代理](/install/https)。
- **服务端限制**：`file.limit` 是单文件上限。Docker 默认 100 MiB，独立二进制默认 256 MiB，可改 `FILE_LIMIT` / `-file_limit` / `file.limit`。
- **快捷指令整份上传**：2026-12-19 之前的服务端对 `POST /upload` 还有 16 MiB 的单请求硬上限，21 MB 文件会被框架层直接拒成 413。升级服务端到包含该修复的版本后，整份上传按 `file.limit` 判断（默认 256 MiB），不需要改快捷指令。
- **Cloudflare Workers 部署**：上限由 Worker 的环境变量控制（`FILE_LIMIT`、`FILE_TOTAL_LIMIT` 等），与自建服务端不同，见 `cloudflare/README.md`。

## 界面能打开、能发消息，但收不到别人的消息

这是反向代理没放行 WebSocket 的典型症状（缺了也不报错）：

- nginx 需要 `proxy_http_version 1.1`、`Upgrade` 与 `Connection` 两行头，以及 `map $http_upgrade $connection_upgrade`，见 [nginx 示例](/install/https#nginx-reverse-proxy)。
- 每隔约 60 秒断一次、然后自动重连：nginx 默认读超时 60 秒会掐断 `/push` 长连接，把 `proxy_read_timeout` / `proxy_send_timeout` 调到 `1h`。
- 直连（不经反代）也收不到：确认手机和服务器在同一网络、访问的是同一个房间、房间密码一致。

## 装不了 PWA / 白屏 / 更新后还是旧界面

- **无法安装成 PWA**：「添加到主屏幕」成独立应用需要 HTTPS（安全上下文）；`http://<IP>:9501` 可以普通使用但注册不了 Service Worker。配好 HTTPS 再试。
- **白屏或旧界面**：先强制刷新 / 清除该站点的缓存与 Service Worker（浏览器开发者工具 → Application → Service Workers → Unregister，再清 Cache Storage）。部署更新后如果仍白屏，确认服务端与前端的版本匹配；前后端分离部署时两边要一起升级。
- **单页应用深链 404**（`/s/<token>`、`/board`）：静态托管需要配置 SPA 回退（所有路径 → `index.html`）。

## 子路径部署（`https://example.com/clip9/`）

- 服务端启动时设 `PREFIX=/clip9`（Docker）或 `-prefix /clip9` / `server.prefix`。
- **反向代理不要改写路径**：`proxy_pass http://127.0.0.1:9501;` 不带结尾 `/`，不要用 Caddy `handle_path` 去剥前缀。
- 访问 `https://example.com/clip9/`；如果 404 检查 `PREFIX` 是否真的生效（看启动日志/配置），以及反代 location 是否匹配 `/clip9/`。

## 前后端分离部署被 CORS 拦

- 后端必须把前端来源写进白名单：Docker `ALLOW_ORIGINS=https://clip.example.com`（逗号分隔多个），或 `server.allowOrigins`，或 `-allow-origin`。
- 来源只写到端口为止，**不要带路径**（如 `https://clip.example.com`，不是 `https://clip.example.com/` 带路径）。写错的条目会在启动日志里有一条 warn 并被忽略。
- 缺白名单时服务端日志里不会有报错，这是最容易漏的一步；同时检查前端 `config.js` 的 `__CLIP9_API_BASE__` 是否指向正确后端。

## Android 快捷指令报 `timeout` / `Socket closed`

- 这是 HTTP Shortcuts 客户端超时断开，不是服务端拒绝。当前快捷指令包里「发送文件」「展示文件」已内置 **5 分钟**超时。
- 仍然超时：按弹窗提示在 HTTP Shortcuts 里点开对应捷径 → **编辑 → 高级设置 → 超时时间**，调到 10 分钟或更长；传输时保持前台、别让手机锁屏或切换网络。
- 已经导入旧包的用户不会自动变更超时，需要删掉旧捷径重新导入 `shortcuts/android/shortcuts.zip`，或手动改超时。
- 同时确认已升级服务端（旧版对整份上传有 16 MiB 限制，会得到 413 而不是 timeout）。

## 配置不生效 / 服务起不来

- **严格 JSON**：`config.json` 不能有注释、尾逗号；解析失败会直接退出。Go 版迁移过来的配置尤其要先去掉 `#` 注释。
- **Docker 环境变量**：只在容器首次启动生成配置时生效；改了 compose 要**重建容器**（`docker compose up -d --force-recreate`），单纯 restart 不会重写已存在的配置。非 root 运行时配置写在数据目录的 `config.json`。
- **命令行覆盖**：独立二进制是“命令行 > 环境变量 > 配置文件”，字符串非空、数字大于 0 才覆盖；非数字参数值会直接报错退出。
- **`docker stop` 很慢**：忘了 `--init`（或 compose 的 `init: true`），要等 10 秒超时才退出。

## 从 Go 版迁移

- 必须在服务停止时运行 `migrate`：redb 独占锁，服务开着会被锁挡住。
- `-dry-run` 只读、只报告，一个字节都不写；确认后再去掉参数真正运行。重复跑是幂等的，不会重复插入。
- 迁移不会修改或删除 Go 的数据目录；确认新服务历史与文件都在之后再自行清理旧目录。

## OpenWrt 与 fnOS 的常见坑

- **OpenWrt 架构不匹配**：报 `Packages ... incompatible with the architectures configured`，用 `cat /etc/apk/arch`（25.12+）或 `opkg print-architecture` 查真实架构，再挑对应产物；没有 mips / mipsel。
- **LuCI 菜单没出现**：装完界面包后执行 `/etc/init.d/uhttpd restart`。
- **noui 变体接口全被浏览器拦**：在 LuCI 高级设置 → 跨源来源填前端来源（只到端口，不带路径），或配置 `server.allowOrigins`。
- **OpenWrt 卸载**：`opkg remove clip9 luci-app-clip9`（或 `apk del ...`）只删包，`/etc/clip9/` 里的数据与配置保留。
- **fnOS 改端口**：`config.json` 里的 `server.port` 对 fpk 不生效，端口只能在应用中心改。
- **fnOS 文件属主**：服务以 `clip9` 用户运行；如果文件变成 `root:root`，检查是否用了 Docker 版本而非原生包，Docker 见 [数据与权限](/install/docker#data-and-permissions)。

## 还需要更多信息？

- 看 [配置参考](/install/config) 核对参数与默认值。
- 查看服务日志：Docker 用 `docker logs -f clip9`；OpenWrt 用 LuCI 的「日志」页或 `logread`；独立二进制直接看终端输出。
- 反馈问题时附上：部署方式与版本（`clip9-cli --help` 或 Release 标签）、`curl /healthz` 结果、相关日志片段、浏览器控制台报错。
