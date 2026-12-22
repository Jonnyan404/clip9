---
title: OpenWrt 路由器
description: "在 OpenWrt 上安装 clip9 服务端与 LuCI 界面，选择正确的包格式与架构，并配置跨源来源。"
---

# OpenWrt 路由器

OpenWrt 上的 clip9 由 procd 托管、开机自启；另有一个可选的 LuCI 网页界面。装完后局域网内任何设备访问 `http://路由器IP:9501` 就能用。

## 选对包格式

| OpenWrt 版本 | 包格式 | 安装工具 |
| --- | --- | --- |
| **25.12 及以上** | `.apk` | `apk add` |
| **24.10 及以下** | `.ipk` | `opkg install` |

服务端和 LuCI 界面是**两个独立的包**，两个都装才有完整的网页管理入口：

| 产物 | 是什么 |
| --- | --- |
| `clip9-openwrt-v<版本>-<架构>.<ipk\|apk>` | 服务端（**内嵌前端**，默认装这个） |
| `clip9-noui-openwrt-v<版本>-<架构>.<ipk\|apk>` | 服务端但不带前端，只提供 API（flash 很小或前后端分离时用） |
| `clip9-luci-openwrt-v<版本>-all.ipk` | LuCI 界面（`.ipk` 格式） |
| `clip9-luci-openwrt-apk-v<版本>-noarch.apk` | LuCI 界面（`.apk` 格式） |

`clip9-openwrt-*` 与 `clip9-noui-openwrt-*` **互斥**（文件路径完全一样），换用前先卸掉另一个。noui 包声明了 `Provides: clip9`，LuCI 插件照常能装，并在总览页把「打开」置灰说明原因。

## 查架构并安装

先看你的设备架构，`<架构>` 必须和产物名一致，否则会报 `Packages for clip9 found, but incompatible with the architectures configured`：

```bash
cat /etc/apk/arch          # OpenWrt 25.12+（apk）
opkg print-architecture    # OpenWrt 24.10 及以下（ipk）
```

常见架构：`x86_64`（64 位 x86 软路由）；32 位 ARM 路由（`arm_cortex-a5` / `a7` / `a8` / `a9` / `a15_neon-vfpv4` 等）；64 位 ARM 路由（`aarch64_generic` / `aarch64_cortex-a53` / `a72` / `a76`）。**没有 mips / mipsel**。

把包传到路由器再装（以 `.ipk` 为例，把 `<版本>`、`<架构>` 替换成实际值）：

```bash
scp clip9-openwrt-v<版本>-<架构>.ipk root@192.168.1.1:/tmp/
scp clip9-luci-openwrt-v<版本>-all.ipk root@192.168.1.1:/tmp/
ssh root@192.168.1.1
opkg install /tmp/clip9-openwrt-v<版本>-<架构>.ipk /tmp/clip9-luci-openwrt-v<版本>-all.ipk
```

25.12+ 的 `.apk` 同理：

```bash
apk add --allow-untrusted /tmp/clip9-openwrt-apk-v<版本>-<架构>.apk
apk add --allow-untrusted /tmp/clip9-luci-openwrt-apk-v<版本>-noarch.apk
```

> 文件名里不带 `server`，但装上去之后程序叫 `clip9-server`（`/usr/bin/clip9-server`），服务脚本是 `/etc/init.d/clip9`。

## 装完后在哪配置

浏览器打开 `http://路由器IP:9501`，或进 LuCI 的 **服务 → Clip9**。

| 内容 | 位置 |
| --- | --- |
| 开关 / 监听地址 / 端口 / 访问密码 | `/etc/config/clip9`（UCI），也可以在 LuCI 里改 |
| 历史与上传文件 | `/etc/clip9/data/`（redb 库 + `uploads/`） |
| 房间密码、过期时间等高级项 | `/etc/clip9/config.json`（不存在时服务端生成默认值，不用手写） |

```bash
/etc/init.d/clip9 restart    # 改完配置后重启
/etc/init.d/clip9 status
```

LuCI 里提供：总览（状态、监听参数、数据盘占用、上游版本检查、启停）、基本设置、高级设置（房间密码、文本/文件上限、跨源来源、专家模式编辑 `config.json`）、实时日志。

### noui 变体要配跨源

不带前端的那份部署，浏览器会跨源访问 API，必须在 LuCI **高级设置 → 跨源来源**里填前端所在的来源（每行一个，只写到端口为止，例如 `https://clip.example.com`）；等价于配置文件里的 `server.allowOrigins` 或命令行的 `-allow-origin`。不填的话浏览器会拦下所有接口，而服务端日志里不会报错。

## 卸载与注意

- 卸载：`opkg remove clip9 luci-app-clip9`（apk 是 `apk del clip9 luci-app-clip9`）。卸载只摘文件和停服务，`/etc/clip9/` 里的数据与配置会保留，要清干净得自己删目录。
- 装完界面包后菜单没出现：重启一次 `uhttpd`（`/etc/init.d/uhttpd restart`）。
- 历史重启后还在：数据在 `/etc/clip9/data`，而 `/etc` 在 overlay 上；这也是不放在 `/var/lib` 的原因（`/var` 通常指向 `/tmp`）。
- 这条手工打包链路不做 LuCI 翻译编译（`.lmo`），所以网页界面只有中文。

更完整的打包、架构与实现说明见仓库里的 [`openwrt/README.md`](https://github.com/Jonnyan404/clip9/blob/main/openwrt/README.md)。

## 验证

```bash
curl -fsS http://路由器IP:9501/healthz   # 应返回 ok
```

打不开时看 [常见问题与排错](/install/troubleshoot)。
