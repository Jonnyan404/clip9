/**
 * 嵌入态（桌面端把网页版塞进 iframe）的**宿主消息通道** —— 从 web-vue3/src/host-bridge.js 移植。
 *
 * # 协议
 * 宿主 → 页面：
 *   { type: 'clip9:room',  room: string }            → 切成这个房间（空串 = 公共房间）
 *   { type: 'clip9:theme', theme: 'dark' | 'light' } → 深浅色
 *   { type: 'clip9:ping' }                           → 探活
 * 页面 → 宿主：
 *   { type: 'clip9:hello', protocol: number, room: string }   （只在收到 ping 之后回一条）
 *   { type: 'clip9:openExternal', url: string }               （点了预览区里的外链，见下）
 *
 * ⚠️★ `protocol` 是**协议版本**，它是宿主判断「这个页面能不能被消息驱动」的**第二条**判据：
 * 第一条是 `index.html` 里那个 `<meta name="clip9-web">`。两处一起改，别只改一处。
 *
 * # 安全
 * ⚠️★ 只认 `event.source === window.parent`：别的窗口不该能指挥它。
 * ⚠️ 刻意**不校验** `event.origin`：宿主的父页面在每个平台上的 origin 都不一样。
 * ⚠️ 这条通道能做的只有「切房间 / 切主题」—— **别往协议里加会改数据的能力**。
 */
import { readLocationParam } from '@/lib/util';
import { useAppStore } from '@/stores/appStore';
import { useWebSocketStore } from '@/stores/wsStore';

/** 宿主协议版本。⚠️ 改消息形状时要**一起**改 `index.html` 那个 meta 的 content。 */
export const HOST_PROTOCOL = 2;

/**
 * 装上游消息通道。返回一个句柄（方便调试与测试；页面活到老，不需要卸）。
 * ⚠️ 非嵌入态返回 `null`（没装）—— 普通浏览器里这个页面没有父窗口。
 */
export function installHostBridge(): { protocol: number } | null {
    if (readLocationParam('embed') !== '1') {
        return null;
    }

    /** 往父窗口回话。⚠️ 目标 origin 用 `'*'`：父页面各平台 origin 不同，而这条消息里只有房间名与协议号。 */
    const post = (payload: unknown) => {
        if (window.parent === window) return;
        window.parent.postMessage(payload, '*');
    };

    window.addEventListener('message', (event) => {
        // ⚠️★ 只认父窗口。
        if (event.source !== window.parent) return;
        const data = event.data as { type?: string; room?: unknown; theme?: unknown } | null;
        if (!data || typeof data !== 'object') return;

        switch (data.type) {
            case 'clip9:room': {
                const room = typeof data.room === 'string' ? data.room : '';
                // ⚠️★ 走 SPA 自己的 `navigateToRoom`（与用户在侧栏点一下是**同一条路**）：
                // 它带鉴权判断 —— 受保护的房间会弹出这里自己的密码框。
                // ⚠️ **不要**改用 `switchRoom`：那个跳过鉴权。
                void useWebSocketStore.getState().navigateToRoom(room).catch(() => {});
                break;
            }
            case 'clip9:theme': {
                // ⚠️ 落点与 main.tsx 里读 `?theme=` 那次是**同一个字段**（`app.dark`）。
                if (data.theme === 'dark') {
                    useAppStore.setState({ dark: 'enable' });
                } else if (data.theme === 'light') {
                    useAppStore.setState({ dark: 'disable' });
                }
                break;
            }
            case 'clip9:ping': {
                post({ type: 'clip9:hello', protocol: HOST_PROTOCOL, room: useWebSocketStore.getState().room });
                break;
            }
            default:
                break;
        }
    });

    // 嵌入态（桌面端 iframe）里 WebView **打不开新标签页**：外链点击在**捕获阶段**拦下，
    // 交给宿主用系统浏览器打开（宿主只放行 http/https，见 desktop 的 `open_external_link`）。
    // ⚠️★ 必须用捕获：`MarkdownBody` 在冒泡阶段就 stopPropagation 了（不让卡片跟着展开），
    //    挂在 document 冒泡上的监听永远收不到这个点击。
    // ⚠️ 只接 http(s)：mailto 之类留给 WebView 自己处理（系统会调邮件客户端）。
    document.addEventListener('click', (event) => {
        const target = event.target as Element | null;
        const anchor = target && typeof target.closest === 'function' ? target.closest('a') : null;
        if (!anchor) return;
        const href = (anchor.getAttribute('href') || '').trim();
        if (!/^https?:/i.test(href)) return;
        event.preventDefault();
        post({ type: 'clip9:openExternal', url: href });
    }, true);

    return { protocol: HOST_PROTOCOL };
}
