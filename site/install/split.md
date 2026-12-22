---
title: 前后端分离部署
description: "界面放 CDN 或静态托管、机器只跑 API：clip9-cli-noui 后端、clip9-web 前端、allowOrigins 跨源白名单与 SPA 回退。"
---

# 前后端分离部署

界面放 CDN 或任意静态托管，机器只跑 API。前后端各有一份发布产物。

## 后端

用 `clip9-cli-noui-<版本>-<架构>.tar.gz`（不带内嵌前端，`/` 只有一页说明），启动时把前端来源写进白名单：

```bash
./clip9-cli-noui -port 9501 -auth mypassword123 -allow-origin https://clip.example.com
```

- 等价于 `server.allowOrigins` 数组（可写多条），或 Docker 的 `ALLOW_ORIGINS`（逗号分隔）；Docker 对应镜像标签是 `noui` / `vX.Y.Z-noui`，见 [Docker 部署：镜像变体](/install/docker#image-variants)。
- **白名单不能省**：浏览器每条接口都是跨源的，缺了会被 CORS 拦下，而服务端日志里什么都不会有。
- 来源只写到端口为止，不带路径；写错的条目会在启动日志里有一条 warn 并被忽略。

## 前端

下载 `clip9-web-<版本>.tar.gz`，解包后是一份纯静态站点。把根目录 `config.js` 改成后端地址：

```js
window.__CLIP9_API_BASE__ = 'https://api.example.com/';   // 留空 = 与页面同源
```

也可以在界面「设置 → 服务器 → 后端地址」里填（存本机，优先于 `config.js`，可保存多个后端来回切换）；该入口在桌面客户端的网页视图里不显示。

## 与同源部署的差异

- **分享链接**会指向前端域名（`<前端>/s/<token>`），分享页由前端渲染；社交平台的 OG 预览卡片只在同源部署时才有。
- **静态托管要开 SPA 回退**（所有路径 → `index.html`，Netlify `_redirects` / Nginx `try_files` 等都行），否则 `/s/<token>`、`/board` 这类深链直接 404。
- 后端的 `-prefix` 与前端的子目录互不影响，各自配置。

## 验证

```bash
curl -fsS https://api.example.com/healthz   # 应返回 ok
```

浏览器打开前端地址应能正常登录并收发消息；连不上或消息不同步时看 [常见问题与排错](/install/troubleshoot) 的「前后端分离部署被 CORS 拦」一节。

## 下一步

- 给后端加证书与反向代理：[HTTPS 与反向代理](/install/https)
- 配置字段与 CORS 说明：[配置参考](/install/config)
- 还有其它装法：[选择安装方式](/install/)
