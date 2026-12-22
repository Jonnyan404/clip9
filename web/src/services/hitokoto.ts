/**
 * 免费一言接口（Hitokoto）—— **临时**接入，由全局底部 `QuoteBar` 首屏空闲/手动刷新时拉一句。
 *
 * ⚠️★ 全部请求都发生在这里，将来换源或删掉只动这个文件 + `MuyuButton`。
 * ⚠️ 仅在首屏空闲或用户点「换一句」时调用，不轮询，不写 localStorage，不缓存到 Service Worker；
 * 网络不可达、超时、非 200 或结构不对都返回 `null`，由调用方静默处理（不弹错误）。
 * ⚠️ `credentials: 'omit'` + `referrerPolicy: 'no-referrer'`：不把自托管站点的地址/凭据带给第三方。
 * ⚠️ 免费公共接口经不起连点：调用方需节流（`QuoteBar` 用 loadingRef 拦住并发刷新）。
 */

export interface HitokotoQuote {
    text: string;
    /** 作者《出处》/《出处》/作者；都可能缺。 */
    source: string;
}

const HITOKOTO_ENDPOINT = 'https://v1.hitokoto.cn/';

/**
 * 请求参数：句子类型 **d / f / h / j**（文学 / 来自网络 / 影视 / 网易云），
 * 长度收在底部条宽度内（Jonny 2026-12-23 指定 dfhj）。
 */
const QUERY: Array<[string, string]> = [
    ['encode', 'json'],
    ['charset', 'utf-8'],
    ['c', 'd'],
    ['c', 'f'],
    ['c', 'h'],
    ['c', 'j'],
    ['min_length', '5'],
    ['max_length', '48'],
];

/**
 * 拉一句随机一言。成功返回 `{text, source}`；
 * 任何失败（网络/CORS/超时/abort/坏数据）返回 `null`，**不抛错**。
 */
export async function fetchHitokoto(signal?: AbortSignal): Promise<HitokotoQuote | null> {
    const url = new URL(HITOKOTO_ENDPOINT);
    for (const [key, value] of QUERY) {
        url.searchParams.append(key, value);
    }
    // ⚠️★ API 在 Cloudflare 后面按 URL 缓存（实测 `cf-cache-status: EXPIRED`）：
    // 不加唯一参数时连续点木鱼会反复拿到同一句；`cache: 'no-store'` 再挡一层浏览器缓存。
    url.searchParams.set('_', `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
    try {
        const response = await fetch(url.toString(), {
            signal,
            method: 'GET',
            cache: 'no-store',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            headers: { Accept: 'application/json' },
        });
        if (!response.ok) {
            return null;
        }
        const data = (await response.json()) as {
            hitokoto?: unknown;
            from?: unknown;
            from_who?: unknown;
        };
        const text = typeof data?.hitokoto === 'string' ? data.hitokoto.trim() : '';
        if (!text) {
            return null;
        }
        const who = typeof data.from_who === 'string' ? data.from_who.trim() : '';
        const from = typeof data.from === 'string' ? data.from.trim() : '';
        let source = '';
        if (who && from) {
            source = `${who}《${from}》`;
        } else if (from) {
            source = `《${from}》`;
        } else if (who) {
            source = who;
        }
        return { text, source };
    } catch {
        return null;
    }
}
