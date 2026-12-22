---
title: 从 Go 版迁移
description: "用 migrate 子命令把 Go 版 cloud-clipboard-go 的 history.json 与 uploads 搬进 clip9，支持试运行与幂等重跑。"
---

# 从 Go 版迁移

> Go 版（`cloud-clipboard-go`）已停止维护。这份指南给已经在跑 Go 版的人搬数据用，搬完就是单向的，不再有「两边同时维护」。

一条子命令把 Go 数据目录里的 `history.json` 与 `uploads/` 搬进 clip9 的 redb 数据库并拷贝文件。**原始数据一个字节都不动**（回退的唯一依据），**重复跑不会重复导入**。

## 先停服务，再试运行

迁移必须在**服务停着**的时候跑：redb 是独占锁，服务开着时跑会被锁挡住。这也是它做成子命令、而不是「首次启动自动导入」的原因。

```bash
clip9-cli migrate -from /旧的数据目录 -dry-run   # 只读、只报告，不写任何东西
clip9-cli migrate -from /旧的数据目录            # 确认无误再真跑
```

> 如果你的服务端二进制叫 `clip9-server`，把命令里的 `clip9-cli` 换成它即可，子命令相同。`-data` 可指定目标数据目录（默认 `./data`）；`-config` 只读取其中的 `dbPath` / `storageDir`，不会生成配置文件。

## 迁移了什么

| Go 数据 | 迁到 clip9 |
| --- | --- |
| `history.json` 的 `receive` | 消息表 |
| `history.json` 的 `file` | 文件登记表 |
| `uploads/<uuid>` | 原样拷贝到新数据目录的 `uploads/` |

**不迁** `share-log.json`（短期分享记录）与 `tasks.json`（属于配置而非数据）。

- **幂等**：已存在的 id 会跳过；重复运行不会重复插入。重插会让房间消息计数 +1（`/rooms` 上能直接看出来）。
- **源目录只读**：工具不会删除或修改 Go 的数据目录；确认迁移成功之后要不要删旧目录由你自己决定。

## Docker 部署的迁移

Docker 里数据目录与 Go 版是同一个挂载卷，不用改卷；但容器入口脚本不接受 `migrate` 参数，要覆盖 entrypoint：

```bash
docker stop clip9
docker run --rm --entrypoint /app/server-node/clip9-cli \
  -v /你的/data:/app/server-node/data \
  ghcr.io/jonnyan404/clip9:latest \
  migrate -from /app/server-node/data -dry-run

# 确认报告没问题后去掉 -dry-run 再跑一次
docker start clip9
```

## 配置文件的坑

Go 版的 `config.json` 带 `#` 注释，而 clip9 用**严格 JSON** 解析：不能有注释和尾逗号。解析失败会直接退出——这是刻意的，Go 版会打一行日志然后用默认值继续跑，等于一个拼错的配置让服务不带密码地起来。

把旧 `config.json` 拿来用之前先去掉注释；或者直接用环境变量（Docker）让入口脚本生成一份新的。

## 迁移后检查

1. 启动服务：`docker start clip9` 或 `clip9-cli -port 9501`。
2. 打开界面，确认历史消息和文件都在；也可用接口快速看一眼：

   ```bash
   curl "http://127.0.0.1:9501/content?room=default"
   ```

3. 房间密码 / 全局密码是否按预期生效（见 [配置参考](/install/config#auth-and-rooms)）。确认无误后再决定是否删除旧数据目录。
