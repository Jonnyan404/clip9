---
layout: home
title: clip9 文档
titleTemplate: false
description: "自托管跨设备剪贴板 clip9 的安装、配置与排错文档。"
hero:
  name: clip9
  text: 自托管的跨设备剪贴板
  tagline: 文本、图片、文件在手机、电脑、路由器之间实时互传。Rust 写的单个静态二进制，数据只留在你自己的机器上。
  actions:
    - theme: brand
      text: 选择安装方式
      link: /install/
    - theme: alt
      text: GitHub
      link: https://github.com/Jonnyan404/clip9
features:
  - title: 复制即同步
    details: WebSocket 双向实时推送；历史走 HTTP 分页拉取，桌面端还支持系统剪贴板静默同步。
  - title: 装在哪都行
    details: Docker、fnOS 原生包、OpenWrt + LuCI、Android 开服、Cloudflare Workers、独立二进制或源码构建。
  - title: 轻量
    details: Rust 单个静态二进制 + redb；16 MB flash 的路由器也能跑，备份只需要拷走数据目录。
  - title: 多种界面模式
    details: 时间流、速览、便签、看板、动作台、转换、时间轴；内置 Markdown、JSON、注音等动作库。
  - title: 分享与自动化
    details: 分享链接可限次数、可带密码；定时自动化按 cron 把处理好的文本投进房间。
  - title: 数据握在自己手里
    details: 没有第三方云和账号体系；所有内容与上传文件都在你的机器上，MIT 开源。
---

<script setup>
import { withBase } from 'vitepress'
</script>

## 三分钟跑起来

```bash
docker run -d --name clip9 \
  --init \
  -p 9501:9501 \
  -v /path/to/data:/app/server-node/data \
  ghcr.io/jonnyan404/clip9:latest
```

装好后浏览器打开 `http://<服务器地址>:9501` 就是界面。`--init` 别省；其他安装方式见 [选择安装方式](/install/)。

## 界面长什么样

<div class="shot-grid">
  <figure>
    <img :src="withBase('/shots/web.png')" alt="clip9 网页端">
    <figcaption>网页端</figcaption>
  </figure>
  <figure>
    <img :src="withBase('/shots/desktop.png')" alt="clip9 桌面端">
    <figcaption>桌面端</figcaption>
  </figure>
  <figure>
    <img :src="withBase('/shots/mobile.png')" alt="clip9 手机端">
    <figcaption>手机端</figcaption>
  </figure>
</div>

## 文档怎么读

- 第一次安装：从 [选择安装方式](/install/) 开始，按设备选一条最短路径。
- 已经跑起来了：看 [HTTPS 与反向代理](/install/https)、[配置参考](/install/config)。
- 从 Go 版搬数据：看 [从 Go 版迁移](/install/migrate)。
- 遇到报错：查 [常见问题与排错](/install/troubleshoot)。
- 要写客户端或脚本：读 [API 规格](https://jonnyan404.github.io/clip9/spec.html)。
