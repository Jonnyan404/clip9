---
title: HTTPS 与反向代理
description: "给 clip9 配 HTTPS：nginx / Caddy 反代、WebSocket、上传体积上限、子路径 PREFIX、自签 mkcert 与 PWA 前提。"
---

# HTTPS 与反向代理

## 为什么需要 HTTPS

- **安装成 PWA / 离线壳**：浏览器只在安全上下文（HTTPS 或 localhost）里注册 Service Worker，`http://<IP>:9501` 能正常用，但无法「添加到主屏幕」成独立应用。
- **公网访问**：不要把无密码的明文 HTTP 服务直接暴露到公网；反代 + 证书也是给服务端加访问密码之外的另一层保护。

两种做法：**反向代理 + 真证书（推荐）**，或者让服务端自己起 TLS（自签 mkcert，或手动指定证书与私钥）。

## nginx 反向代理 {#nginx-reverse-proxy}

可直接抄的配置，处理好了三件最容易漏的事：WebSocket 升级头、上传体积上限、长连接超时。

```nginx
# 放在 http { } 里（不是 server 里）—— 给 WebSocket 挑 Connection 头用
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 443 ssl http2;
    server_name clip.example.com;

    ssl_certificate     /etc/letsencrypt/live/clip.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/clip.example.com/privkey.pem;

    # nginx 默认只放行 1 MB 的请求体，传一张截图就 413。调到比服务端 file.limit 更大。
    client_max_body_size 512m;

    location / {
        proxy_pass http://127.0.0.1:9501;   # 结尾不要带 `/`，也不要带子路径
        proxy_http_version 1.1;

        # 这两行是 WebSocket 能连上的关键。缺了的症状：界面能开、能发消息，但收不到别人发的。
        proxy_set_header Upgrade    $http_upgrade;
        proxy_set_header Connection $connection_upgrade;

        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # /push 是长连接，nginx 默认 60 秒读超时会掐断：表现为每隔一分钟断一次再重连。
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }
}
```

## Caddy 反向代理 {#caddy-reverse-proxy}

```text
clip.example.com {
    encode zstd gzip

    # WebSocket 的 Upgrade 头 Caddy 默认透传，长连接也不会被默认超时掐断
    reverse_proxy 127.0.0.1:9501

    # 上传上限（防止有人拿它传超大文件把盘塞满；按需要调）
    request_body {
        max_size 512MB
    }
}
```

## 挂在子路径（`https://example.com/clip9/`）

服务端自己认前缀：用 `PREFIX=/clip9`（Docker 环境变量）或 `-prefix /clip9`（独立二进制）/ 配置文件 `server.prefix` 启动。**反向代理不要改写路径**：

```nginx
location /clip9/ {
    proxy_pass http://127.0.0.1:9501;   # 这里加了 `/` 或 `/clip9/` 都会把路径改坏
}
```

Caddy 同理，`reverse_proxy 127.0.0.1:9501` 一行即可，不要用 `handle_path` 去剥前缀。

## 让服务端自己起 TLS

### 内置 mkcert 自签（适合局域网 / NAS）

```yaml
environment:
  MKCERT_DOMAIN_OR_IP: clip.example.com    # 多个域名或 IP 用空格分隔
  CAROOT: /app/server-node/data/mkcert     # 可选：把根 CA 也存进数据目录
```

- 证书与私钥生成在数据目录的 `cert.pem` / `key.pem`。
- 容器里根证书默认在 `/root/.local/share/mkcert/rootCA.pem`；要先把它拷出来并安装到所有要访问的设备的「受信任根证书」里，浏览器才会认。
- 设置了 `CAROOT` 后根证书在 `/app/server-node/data/mkcert/rootCA.pem`，重装容器不会丢。
- 自签证书只适合自己控制的设备；对公网用户请用反向代理 + 公共 CA 证书。

### 手动指定证书

- Docker 环境变量：`MANUAL_KEY_PATH` 与 `MANUAL_CERT_PATH`（两个都设且文件存在才生效）。
- 独立二进制 / 配置文件：`-cert` / `-key` 或 `server.cert` / `server.key`。

优先级：手动路径 > mkcert > 不启用 TLS。证书路径都必须在服务端可见（Docker 里记得把证书文件挂载进容器）。

## 验证

```bash
curl -I https://clip.example.com                 # 应返回 HTTP/2 200（或 401/登录页）
curl -fsS https://clip.example.com/healthz       # ok
```

浏览器打开 `https://clip.example.com` 应正常显示界面；此时可以「添加到主屏幕」安装成 PWA。能打开但收不到别人的消息、或每隔约一分钟断线，先检查 nginx 的 WebSocket 两行头与 `proxy_read_timeout`，详见 [常见问题与排错](/install/troubleshoot)。
