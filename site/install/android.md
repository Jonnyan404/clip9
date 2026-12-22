---
title: Android 手机当服务端
description: "在 Android 手机上安装 clip9 APK 并一键启动服务端，同一局域网设备访问手机 IP 的 9501 端口。"
---

# Android 手机当服务端

不需要电脑或 NAS，一台闲置 Android 手机就能当 clip9 服务端。

## 安装与启动

1. 从 [Releases](https://github.com/Jonnyan404/clip9/releases) 下载 `clip9-android-v<版本>.apk`（合并包，包含三种 ABI；也可按设备选择单 ABI 的 `clip9-android-v<版本>-<abi>.apk`）。
2. 安装并打开应用，设置端口（默认 `9501`）和访问密码。
3. 点「启动服务」。

同一局域网里的设备访问 `http://<手机IP>:9501` 即可。

## 注意

- 手机需要和其他设备在同一个局域网，且系统允许应用在后台运行；长时间使用建议插电，部分机型的省电策略会限制锁屏后的网络与服务。
- 手机 IP 变化后，其他设备的访问地址要跟着改；建议在路由器里给手机固定 IP。
- **要装成 PWA 仍需要 HTTPS**（局域网 HTTP 可正常使用但无法添加到主屏幕）；可在手机前加反向代理，或改用 Docker / NAS 部署再配 HTTPS，见 [HTTPS 与反向代理](/install/https)。

## 验证

```bash
curl -fsS http://<手机IP>:9501/healthz   # 应返回 ok
```

浏览器打开 `http://<手机IP>:9501` 应能看到界面。打不开时检查两台设备是否同一 Wi-Fi、手机是否处于锁屏休眠、端口是否被其他应用占用；更多见 [常见问题与排错](/install/troubleshoot)。

## 下一步

- 配合手机快捷指令一键发送/接收：[手机快捷指令](/install/other#shortcuts)
- 公网访问与 HTTPS：[HTTPS 与反向代理](/install/https)
- 其它部署方式：[选择安装方式](/install/)
