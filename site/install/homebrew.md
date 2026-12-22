---
title: Homebrew
description: "在 macOS / Linux 上用 Homebrew 安装 clip9 服务端或桌面客户端，以及升级与 Gatekeeper 说明。"
---

# Homebrew

macOS / Linux 可以用 Homebrew 装两份不同的东西：

```bash
# 服务端（命令行 + 内嵌界面），装出来的命令是 clip9-cli
brew install Jonnyan404/tap/clip9

# 桌面客户端（有窗口，自带服务端）
brew install --cask Jonnyan404/tap/clip9
```

- 服务端装完运行 `clip9-cli -port 9501 -auth mypassword123`。
- 升级：`brew upgrade clip9`（服务端）/ `brew upgrade --cask clip9`（桌面端）。公式与 cask 同名，装桌面端**必须带 `--cask`**。
- 桌面端 `.app` 没有签名：第一次打开会被 Gatekeeper 拦，右键 →「打开」，或到「系统设置 → 隐私与安全性」里点「仍要打开」。桌面端说明见 [其他方式：桌面客户端](/install/other#desktop-client)。
- 公式与 cask 由发布流程自动推到 [homebrew-tap](https://github.com/Jonnyan404/homebrew-tap)，先 `brew update` 再升级才会看到新版本。

## 验证

```bash
curl -fsS http://127.0.0.1:9501/healthz   # 应返回 ok
```

浏览器打开 `http://127.0.0.1:9501` 应能看到界面。

## 下一步

- 公网访问与子路径：[HTTPS 与反向代理](/install/https)
- 全部配置字段：[配置参考](/install/config)
- 更多安装方式：[选择安装方式](/install/)
