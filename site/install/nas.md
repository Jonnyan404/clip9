---
title: NAS 与 fnOS
description: "在飞牛 fnOS、群晖、绿联、极空间等 NAS 上安装 clip9：fnOS 原生 fpk，或 Docker 方式与注意事项。"
---

# NAS 与 fnOS

主流 NAS 都带 Docker（飞牛 fnOS 的「Docker」应用、群晖的 Container Manager、绿联与极空间的应用商店），可以直接按 [Docker 部署](/install/docker) 装。飞牛 fnOS 还额外提供一份不用 Docker 的原生应用包。

## 飞牛 fnOS 原生包（`.fpk`）

| 文件 | 适用机器 |
| --- | --- |
| `clip9-fnos-v<版本>-x86.fpk` | x86_64 的飞牛（绝大多数机器） |
| `clip9-fnos-v<版本>-arm.fpk` | ARM 的飞牛（rk3588 / 鲲鹏 / 飞腾等） |

### 安装

1. 从 [Releases](https://github.com/Jonnyan404/clip9/releases) 下载对应架构的 `.fpk`。
2. 打开 fnOS「应用中心」→ 右上角 **手动安装** → 选择 `.fpk`。
3. 装完桌面上会多一个 **clip9** 图标，点开就是界面（`http://<NAS>:9501`）；「文件管理」里会多一个叫 **clip9** 的共享文件夹，那就是它的数据目录。

### 数据与配置

```text
<应用数据目录>/
├── config.json     首次启动时由服务端生成，按需修改后重启应用
├── clip9.redb      历史（文本 / 元数据）
└── uploads/        文件本体
```

- 数据在共享文件夹里，fnOS 自带的备份任务可以带走它，SMB 也能直接翻上传的文件。
- `config.json` 的字段与 [配置参考](/install/config) 一致，改完在应用中心里**重启**应用。
- 端口不由 `config.json` 的 `server.port` 决定：服务由启动脚本按应用声明传端口，要换端口请只在**应用中心**改。
- 服务以 `clip9` 用户运行（包声明了 `run-as: package`），共享文件夹里的文件也归它，SMB 普通账号可以正常删除。
- 应用中心不会自动跟版本：升级就是下载新包再装一次，数据目录保留。
- 卸载前先备份数据目录；卸载是否会连数据目录一起删取决于平台行为，这里不做保证。

更多细节见仓库里的 [`fnos/README.md`](https://github.com/Jonnyan404/clip9/blob/main/fnos/README.md)。

## 在 NAS 上用 Docker

按 [Docker 部署](/install/docker) 操作，并注意下面几件事：

- **数据目录放共享文件夹**，不要放系统盘，也不要放 Docker 自己的数据目录（如 `/vol1/@docker`）。放共享文件夹才能在「文件管理」里看到上传的文件，也才能被 NAS 自带的备份任务覆盖。示例：

  ```yaml
  volumes:
    - /vol1/1000/docker/clip9/data:/app/server-node/data
  ```

- **拉不动 `ghcr.io`**：把镜像换成 `jonnyan404/clip9:latest`（Docker Hub 同一份镜像）。
- **文件属主**：容器默认以 root 跑，共享文件夹里的文件是 `root:root`。想以普通用户跑就给 compose 加 `user: "1000:1000"` 并把数据目录 `chown` 给它；此时生成的配置会落在数据目录里的 `config.json`。
- **要装成 PWA 就必须有 HTTPS**：浏览器只在安全上下文里注册 Service Worker，`http://<NAS-IP>:9501` 可以正常用，但装不了。两条路：
  1. 反向代理 + 真证书（推荐），见 [HTTPS 与反向代理](/install/https)。
  2. 用内置 mkcert 自签：设置 `MKCERT_DOMAIN_OR_IP`，并把生成的根证书 `rootCA.pem` 安装到手机上信任；想让它跟着数据目录走，再加 `CAROOT=/app/server-node/data/mkcert`。
- **反向代理**：必须放行 `/push` 的 WebSocket `Upgrade`，并放宽上传体积上限；需要挂在子路径时用 `PREFIX=/clip9`，不要用反代改写路径。可直接抄的配置见 [HTTPS 与反向代理](/install/https)。

## 验证

```bash
curl -fsS http://<NAS地址>:9501/healthz    # 应返回 ok
```

浏览器打开 `http://<NAS地址>:9501` 应能看到界面。打不开时看 [常见问题与排错](/install/troubleshoot)。
