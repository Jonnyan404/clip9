---
title: 独立二进制
description: "下载 clip9-cli 独立二进制直接运行：常用参数、环境变量、配置文件与验证。"
---

# 独立二进制

适用于 Linux / macOS / Windows，不需要 Docker，也不需要包管理器。从 [Releases](https://github.com/Jonnyan404/clip9/releases) 下载对应平台的 `clip9-cli` 压缩包，解压后直接运行：

```bash
./clip9-cli -port 9501 -auth mypassword123
```

## 常用参数

`-host`、`-port`、`-auth`、`-config`、`-data`、`-static`、`-allow-origin`、`-prefix`、`-history`、`-text_limit`、`-file_expire`、`-file_limit`、`-cert`、`-key`、`-dbpath`、`-storage`；完整说明跑 `./clip9-cli --help`。

- 每个参数也可以用环境变量：`CLIP9_` + 参数名大写（例如 `CLIP9_PORT`、`CLIP9_CONFIG`）；命令行优先。
- 配置文件默认是当前目录的 `config.json`，不存在时自动生成一份默认配置；字段与默认值见 [配置参考](/install/config)。
- 需要不带内嵌界面的版本时用 `clip9-cli-noui`，见 [前后端分离部署](/install/split)。

## 验证

```bash
curl -fsS http://127.0.0.1:9501/healthz   # 应返回 ok
```

浏览器打开 `http://<服务器地址>:9501` 应能看到界面。打不开或启动报错，看 [常见问题与排错](/install/troubleshoot)。

## 下一步

- 公网访问与子路径：[HTTPS 与反向代理](/install/https)
- 调历史上限、文件大小与房间密码：[配置参考](/install/config)
- 搬 Go 版数据：[从 Go 版迁移](/install/migrate)
