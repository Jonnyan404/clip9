---
title: 配置参考
description: "clip9 的 config.json 字段、命令行参数与 Docker 环境变量对照，以及数据目录与备份。"
---

# 配置参考

服务端读一份 JSON 配置（默认 `config.json`，不存在时会自动生成一份默认的），命令行参数与 Docker 环境变量可以覆盖其中字段。**配置文件必须是严格 JSON**：不能有注释或尾逗号，解析失败会直接退出（刻意如此，避免一个拼错的配置让服务在无密码状态下启动）。

## 配置从哪来

| 运行方式 | 配置来源 |
| --- | --- |
| 独立二进制 / 桌面端 / fnOS 原生包 | `config.json`（`-config` 或 `CLIP9_CONFIG` 可指定路径）；字段见下面 |
| Docker / Compose | 入口脚本在首次启动时把环境变量生成为 `/app/server-node/config.json`（已存在则不改）；变量名与 Go 版一致 |
| OpenWrt | UCI 基础项在 `/etc/config/clip9`（LuCI 可改），高级项在 `/etc/clip9/config.json` |

- 独立二进制：参数 > 环境变量（`CLIP9_` + 参数名大写，如 `CLIP9_PORT`）> 配置文件。字符串参数非空才覆盖，数字参数大于 0 才覆盖。完整参数见 `--help`。
- Docker：环境变量由入口脚本写进配置；调整后重建容器生效。非 root 运行时配置会写到数据目录的 `config.json`。
- 路径 `dbPath` / `storageDir` 相对数据目录解析（独立二进制默认 `./data`，Docker 是 `/app/server-node/data`）。

默认配置：

```json
{
  "server": {
    "host": ["0.0.0.0"],
    "port": 9501,
    "prefix": "",
    "history": 50,
    "dbPath": "clip9.redb",
    "storageDir": "uploads",
    "auth": false,
    "roomAuth": {},
    "cert": "",
    "key": "",
    "roomList": false,
    "roomCleanup": 3600,
    "allowOrigins": []
  },
  "text": { "limit": 4096 },
  "file": { "expire": 3600, "chunk": 1048576, "limit": 268435456 },
  "automation": {
    "enabled": true,
    "tickSeconds": 30,
    "graceSeconds": 600,
    "defaultTZ": "Asia/Shanghai"
  }
}
```

## `server`

| 字段 | 默认 | 说明 | CLI / Docker 环境变量 |
| --- | --- | --- | --- |
| `host` | `["0.0.0.0"]` | 监听地址数组；可加 IPv6 如 `"::"` | `-host` / `LISTEN_IP`、`LISTEN_IP6` |
| `port` | `9501` | 监听端口 | `-port` / `LISTEN_PORT` |
| `prefix` | `""` | URL 子路径前缀，如 `/clip9`；反代不要改写路径 | `-prefix` / `PREFIX` |
| `history` | `50` | 每个房间保留的历史条数 | `-history` / `MESSAGE_NUM` |
| `dbPath` | `"clip9.redb"` | redb 数据库文件，相对数据目录 | `-dbpath` |
| `storageDir` | `"uploads"` | 上传文件目录，相对数据目录 | `-storage` |
| `auth` | `false` | 全局访问密码：`false` 不鉴权，字符串为密码 | `-auth` / `AUTH_PASSWORD` |
| `roomAuth` | `{}` | 房间级密码与留存策略，见 [认证与房间](#auth-and-rooms) | / `ROOM_AUTH_JSON` |
| `cert` / `key` | `""` | TLS 证书与私钥路径 | `-cert` / `-key`，Docker 用 `MANUAL_CERT_PATH` / `MANUAL_KEY_PATH` 或 `MKCERT_DOMAIN_OR_IP` |
| `roomList` | `false` | 是否公开房间列表 | / `ROOM_LIST` |
| `roomCleanup` | `3600` | 空房间清理间隔（秒）；只在 `roomList` 开启时运行，`<= 0` 不清理 | — |
| `allowOrigins` | `[]` | 允许跨源访问的前端来源列表；前后端分离部署时必填 | `-allow-origin`（追加，可多次）/ `ALLOW_ORIGINS`（逗号分隔） |

## 认证与房间 {#auth-and-rooms}

全局密码用 `server.auth`（Docker 的 `AUTH_PASSWORD`）。需要不同房间用不同密码、或让某个房间开放时，配 `roomAuth`；键是房间名（空房间名归一化为 `default`）。每个房间的值支持四种写法：

```json
{
  "server": {
    "auth": "global-pass",
    "roomAuth": {
      "finance": "finance-pass",
      "work": "",
      "public": { "open": true },
      "tuned": { "password": "room-pass", "fileExpire": 3600, "automation": "single" }
    }
  }
}
```

| 写法 | 含义 |
| --- | --- |
| `"finance": "finance-pass"` | 该房间使用独立密码 |
| `"work": ""` | 空串表示**沿用全局 `auth`** |
| `"public": { "open": true }` | 开放房间：不要求密码（即使设了全局密码） |
| 对象形式 `{"password": "...", "fileExpire": 3600, "automation": "single"}` | 密码 / 文件过期秒数 / 定时任务策略的逐项覆盖 |

- `fileExpire`：覆盖全局 `file.expire`；`0` 表示永不过期；不写则用全局值。
- `automation`：`none` / `single` / `room`；留空时跟随房间鉴权档位（有密码的房间为 `room`，公开房间为 `none`）。
- Docker 里对应 `ROOM_AUTH_JSON`，填原始 JSON 对象（不要多加转义）。

## `text` 与 `file`

| 字段 | 默认 | 说明 | CLI / Docker 环境变量 |
| --- | --- | --- | --- |
| `text.limit` | `4096` | 单条文本长度上限（字节） | `-text_limit` / `TEXT_LIMIT` |
| `file.expire` | `3600` | 上传文件过期秒数（默认 1 小时） | `-file_expire` / `FILE_EXPIRE` |
| `file.chunk` | `1048576` | 分片上传每片字节数（1 MiB），一般不用改 | — |
| `file.limit` | `268435456`（256 MiB） | 单文件大小上限；⚠️ Docker 入口脚本默认是 **104857600（100 MiB）**，独立二进制默认 256 MiB | `-file_limit` / `FILE_LIMIT` |

> `file.limit` 只约束单个文件；`file.expire` 到期后文件会被清理。需要总容量控制时，Docker / 二进制没有总量上限配置，公开部署请结合反向代理的体积限制或 Cloudflare 版本的 `FILE_TOTAL_LIMIT`。

## `automation`

定时自动化（cron 投递文本到房间）相关：

| 字段 | 默认 | 说明 | Docker 环境变量 |
| --- | --- | --- | --- |
| `automation.enabled` | `true` | 自动化总开关 | `AUTOMATION_ENABLED` |
| `automation.tickSeconds` | `30` | 调度检查间隔（秒） | — |
| `automation.graceSeconds` | `600` | 错过触发时间的宽限窗口（秒） | — |
| `automation.defaultTZ` | `"Asia/Shanghai"` | 默认时区 | `DEFAULT_TZ` |

## Docker 环境变量速查

`LISTEN_IP`、`LISTEN_IP6`、`LISTEN_PORT`、`PREFIX`、`AUTH_PASSWORD`、`ROOM_AUTH_JSON`、`ROOM_LIST`、`ALLOW_ORIGINS`、`MESSAGE_NUM`、`TEXT_LIMIT`、`FILE_EXPIRE`、`FILE_LIMIT`、`AUTOMATION_ENABLED`、`DEFAULT_TZ`、`MANUAL_KEY_PATH`、`MANUAL_CERT_PATH`、`MKCERT_DOMAIN_OR_IP`。变量名与 Go 版一致，从 Go 版切过来通常只需改镜像。

## 数据、备份与升级

- 所有持久数据都在数据目录：`clip9.redb`（历史与元数据）+ `uploads/`（文件）+ 生成的证书 / `config.json`（视权限与运行方式而定）。
- 备份：停服或直接拷走整个数据目录；升级前先备份。
- 升级 Docker：拉新镜像后用同样的挂载与环境变量重建容器；fnOS / OpenWrt 是下载新包重装（数据保留）。
- 从 Go 版搬数据见 [从 Go 版迁移](/install/migrate)；改完配置记得重启服务：`docker restart clip9`、`/etc/init.d/clip9 restart` 或在应用中心重启。
