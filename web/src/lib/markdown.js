// markdown → 可以安全插进 DOM 的 HTML。
//
// 从 web-vue3/src/util.js 的 renderMarkdownHtml 段移植。分工说明：
//   · 纯文本工具（判型 / 格式化 / 转义）在 `lib/util.ts`；
//   · 这里只放**依赖 marked / DOMPurify** 的那一部分。
// ⚠️ 为什么单独一个文件：`lib/actions/impl.js`（.js）要 import 它，而 impl.js 是
//    「动作库的带依赖实现」—— 让 .js 与 .js 相互引用最省事，不牵扯 .ts 的解析。
//
// ⚠️★ 公式（`$…$` / `$$…$$`）**不在这里**，在 `markdown-math.js`。拆开是因为桌面端的
//    动作包不接公式，而 `import('katex')` 被 esbuild 当成副作用摇不掉 —— 合在一起时
//    katex 的 20 个字体和 CSS 会全进桌面包（实测 68 个产物 / 2.1 MB）。
//    这个文件保持**纯同步**：它同时是桌面包和「没公式的路径」的底座。
import { marked } from 'marked';
import DOMPurify from 'dompurify';

/**
 * **必须清洗**：内容可能是别人发过来的，`<img src=x onerror=...>` 这类注入是真实风险
 * —— 剪贴板本身就是个「别人能往你这里塞字符串」的通道。DOMPurify 默认配置会去掉
 * script、事件属性、javascript: 这类 URL。
 *
 * @param {object} [opts]
 * @param {boolean} [opts.interactiveTasks] 任务列表的复选框可点。默认 false（清洗后
 *        `disabled` 会被去掉但没人处理点击，看着能点其实没反应）—— 只有真的会接住
 *        点击的调用点才开。
 */
let allowCheckboxInteraction = false;
let hooksInstalled = false;

/** 只让 http/https/mailto 成为**外链**；其它协议（data:/file: 等；javascript: 已被 DOMPurify 拦）摘掉 href。 */
const EXTERNAL_LINK = /^(https?:|mailto:)/i;

/**
 * 外链：`target="_blank"` + `rel="noopener noreferrer nofollow"`，并给一个 `title` 显示完整地址。
 * ⚠️★ DOMPurify 默认会剥掉 `target` —— 所以必须在 `afterSanitizeAttributes` 里补，
 *    写进 marked 的 renderer 没用（清洗那一步就没了）。
 * ⚠️ 不加 target 的后果：点一下**把整个 SPA 导航走**（桌面端是整个 iframe），房间/滚动全丢。
 */
function hardenLinks(node) {
    if (node.tagName !== 'A') return;
    const href = (node.getAttribute('href') || '').trim();
    if (EXTERNAL_LINK.test(href)) {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer nofollow');
        if (!node.getAttribute('title')) node.setAttribute('title', href);
    } else {
        node.removeAttribute('href');
        node.removeAttribute('target');
        node.removeAttribute('rel');
    }
}

function ensureHooks() {
    if (hooksInstalled) return;
    DOMPurify.addHook('afterSanitizeAttributes', (node) => {
        hardenLinks(node);
        if (!allowCheckboxInteraction) return;
        if (node.tagName === 'INPUT' && node.getAttribute('type') === 'checkbox') {
            // marked 给任务列表的复选框加 `disabled`；要能点就得摘掉。
            // 只在交互开关打开时摘 —— 否则聊天气泡里的复选框也能点，而那里没人接住点击。
            node.removeAttribute('disabled');
        }
    });
    hooksInstalled = true;
}

export function renderMarkdownHtml(text, opts = {}) {
    ensureHooks();
    const html = marked.parse(String(text || ''), { breaks: true, gfm: true });
    allowCheckboxInteraction = Boolean(opts.interactiveTasks);
    try {
        return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
    } finally {
        allowCheckboxInteraction = false;
    }
}
