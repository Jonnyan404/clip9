---
title: Cloudflare Workers
description: "用 Workers + D1 + R2 的无服务器方式部署 clip9：GitHub Actions 自动部署、本地脚本部署与公开实例配额保护。"
---

# Cloudflare Workers

基于 Workers + D1 + R2 的无服务器部署，不需要自己维护服务器：

| 组件 | 负责什么 |
| --- | --- |
| Workers | API 与 WebSocket（Durable Objects） |
| D1 | 历史消息与文件元数据 |
| R2 | 文件本体 |
| Workers Static Assets | 静态前端 |

## 部署

- **GitHub Actions 自动部署**：在仓库 Settings → Secrets 配置 `CF_API_TOKEN`、`CF_ACCOUNT_ID`、`AUTH_PASSWORD`、`ROOM_AUTH_JSON` 等；推送 `main` 命中前端或 Worker 路径即自动部署，也可以手动运行 `Deploy Cloudflare Worker` 工作流。
- **本地部署**：需要 Node.js ≥ 22.12 与 Wrangler（`npm install -g wrangler && wrangler login`），然后：

  ```bash
  cd cloudflare
  bash deploy.sh
  ```

## 部署后

部署完成打开 Worker 地址即可使用界面。配置通过 Worker 的环境变量控制，与自建服务端的 `config.json` 不同；完整 Secret 列表、D1 / R2 开通步骤、自定义域名说明见仓库里的 [`cloudflare/README.md`](https://github.com/Jonnyan404/clip9/blob/main/cloudflare/README.md)。

## 公开实例必看

公开部署任何人都能上传，而单文件上限（`FILE_LIMIT`）管不住总量。公开实例应同时设置 `FILE_TOTAL_LIMIT`、`FILE_EXPIRE`、`FILE_CLEANUP`，并建议在 Cloudflare 控制台加 R2 生命周期规则和用量提醒，避免账单失控。演示站配置与各项取值说明见 [`cloudflare/README.md`](https://github.com/Jonnyan404/clip9/blob/main/cloudflare/README.md)。

## 下一步

- 其它部署方式：[选择安装方式](/install/)
- 需要自建服务端：[Docker 部署](/install/docker)
- 客户端报错排查：[常见问题与排错](/install/troubleshoot)
