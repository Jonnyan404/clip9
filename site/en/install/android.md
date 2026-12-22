---
title: Android phone as a server
description: "Install the clip9 APK on an Android phone and start the server with one tap; LAN devices visit port 9501 on the phone IP."
---

# Android phone as a server

No computer or NAS needed — a spare Android phone can run the clip9 server.

## Install and start

1. Download `clip9-android-v<version>.apk` from [Releases](https://github.com/Jonnyan404/clip9/releases) (one merged package with all three ABIs; single-ABI `clip9-android-v<version>-<abi>.apk` builds are also available).
2. Install and open the app, then set the port (default `9501`) and access password.
3. Tap **Start service**.

Other devices on the same LAN can now open `http://<phone-ip>:9501`.

## Notes

- The phone must be on the same LAN as the other devices, and the system must allow the app to run in the background. For long-running use, keep it charging; battery optimization on some phones limits networking and the service once the screen locks.
- If the phone's IP changes, the URL changes too. Consider a DHCP reservation for the phone on your router.
- **Installing as a PWA still requires HTTPS** — HTTP works on the LAN but cannot be added to the home screen. Put a reverse proxy in front, or run Docker/NAS and set up HTTPS; see [HTTPS & reverse proxy](/en/install/https).

## Verify

```bash
curl -fsS http://<phone-ip>:9501/healthz   # should return ok
```

Open `http://<phone-ip>:9501` in a browser and the UI should appear. If it does not, confirm both devices are on the same Wi-Fi, the phone is awake and not sleeping, and the port is not used by another app; see [Troubleshooting](/en/install/troubleshoot).

## Next steps

- Pair with phone shortcuts: [Phone shortcuts](/en/install/other#shortcuts)
- Public access and HTTPS: [HTTPS & reverse proxy](/en/install/https)
- Other deploy methods: [Choose an install method](/en/install/)
