---
title: Docker 部署
description: "用 Docker 或 Docker Compose 运行 clip9：数据目录、镜像变体、非 root 运行与升级。"
---

# Docker 部署

Docker 是推荐的安装方式，适用于 Linux / macOS / Windows 服务器，以及带 Docker 的 NAS。完整配置字段与环境变量见 [配置参考](/install/config)。

## 直接运行

```bash
docker run -d --name clip9 \
  --init \
  -p 9501:9501 \
  -v /path/to/data:/app/server-node/data \
  -e AUTH_PASSWORD=change-me \
  ghcr.io/jonnyan404/clip9:latest
```

| 参数 | 作用 |
| --- | --- |
| `--init` | **必须**。服务端没有处理 SIGTERM，加了之后 `docker stop` 通常 1 秒内退出；不加要等 10 秒超时后被强杀。 |
| `-p 9501:9501` | 把服务端默认端口映射到宿主机；改了 `LISTEN_PORT` 时这里跟着改。 |
| `-v /path/to/data:/app/server-node/data` | 数据目录：`clip9.redb`（历史与元数据）和 `uploads/`（上传的文件）。 |
| `-e AUTH_PASSWORD=...` | 全局访问密码；不设就是不鉴权，公网暴露前务必设置。 |

> 容器入口脚本在**第一次启动**时把环境变量生成 `/app/server-node/config.json`；文件已存在就不会改。所以调整配置请改 `docker run` / Compose 里的环境变量并重建容器，而不是改完容器里的文件期待下次重建还在（见下方「数据与权限」）。

## Docker Compose

```yaml
services:
  clip9:
    container_name: clip9
    restart: always
    init: true
    ports:
      - "9501:9501"
    environment:
      AUTH_PASSWORD: ${AUTH_PASSWORD:-}
      ROOM_AUTH_JSON: '${ROOM_AUTH_JSON:-{}}'
      PREFIX: ${PREFIX:-}
      MESSAGE_NUM: ${MESSAGE_NUM:-}
      TEXT_LIMIT: ${TEXT_LIMIT:-}
      FILE_EXPIRE: ${FILE_EXPIRE:-}
      FILE_LIMIT: ${FILE_LIMIT:-}
    volumes:
      - /path/to/data:/app/server-node/data
    image: ghcr.io/jonnyan404/clip9:latest
```

```bash
docker compose up -d
```

- 仓库根目录的 [`docker-compose.yml`](https://github.com/Jonnyan404/clip9/blob/main/docker-compose.yml) 带 `healthcheck` 和完整环境变量列表，可以直接拿去改。
- 环境变量名与 Go 版一致；全部变量、默认值与配置文件字段的对应关系见 [配置参考](/install/config)。
- 拉不动 `ghcr.io`：把 `image` 换成 `jonnyan404/clip9:latest`（Docker Hub 同一份镜像）。

## 镜像变体 {#image-variants}

| 标签 | 里面是什么 | 什么时候用 |
| --- | --- | --- |
| `latest` / `vX.Y.Z` | 内嵌前端的服务端 | 默认。容器自己提供界面，打开 `http://<地址>:9501` 即可 |
| `noui` / `vX.Y.Z-noui` | 不带前端（`/` 是一页说明），其余相同 | 前后端分离：界面放 CDN / 静态托管，容器只当 API |

`latest` 只在正式发布时更新，预发布只有 `vX.Y.Z` 标签。`noui` 部署必须给 `ALLOW_ORIGINS` 填前端来源，见 [其他方式：前后端分离](/install/other#frontend-backend-split)。

## 数据与权限 {#data-and-permissions}

- 数据目录默认 `/app/server-node/data`，里面是 `clip9.redb` 和 `uploads/`；备份时整个目录拷走即可。
- 容器默认以 root 运行，NAS 共享文件夹里的文件会变成 `root:root`。想用普通用户权限写文件：

  ```yaml
  user: "1000:1000"
  ```

  并把宿主机数据目录 `chown` 给该用户。非 root 运行时入口脚本会改把配置写到数据目录（`/app/server-node` 不可写）。
- 数据目录放在 NAS 的共享文件夹里，不要放系统盘或 Docker 自己的数据目录，例如 `/vol1/1000/docker/clip9/data`。更多 NAS 注意事项见 [NAS 与 fnOS](/install/nas)。

## 验证与升级

```bash
curl -fsS http://127.0.0.1:9501/healthz    # 应返回 ok
docker logs --tail 50 clip9
```

升级：

```bash
docker pull ghcr.io/jonnyan404/clip9:latest
docker stop clip9 && docker rm clip9
# 用原来的命令 / compose 文件重新创建，数据卷保持不变
docker compose up -d
```

升级前先备份数据目录。从 Go 版搬数据见 [从 Go 版迁移](/install/migrate)；需要 HTTPS 或子路径反代见 [HTTPS 与反向代理](/install/https)。
