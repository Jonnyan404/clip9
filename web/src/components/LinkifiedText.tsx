import { Fragment, type MouseEvent, type ReactNode } from 'react';

/**
 * 纯文本预览里的「裸链接」变可点击外链。
 *
 * ⚠️★ 只认**明确带协议**的 `http(s)://`（不猜 `foo.com` / `a.b/c`：代码、文件名、日志里到处都是，
 *    误伤比便利多）。
 * ⚠️ 安全属性与 `lib/markdown.js` 里那条 hook 完全一致：`target="_blank"` +
 *    `rel="noopener noreferrer nofollow"` + `title` 显示完整地址。
 * ⚠️ 点击要 `stopPropagation`：卡片 / 便签 / 速览预览的外层有展开/切任务的点击行为，
 *    不拦的话点个链接会顺手把卡片也点开了。
 * ⚠️ 只换 URL 片段，**其余原样输出**（不把纯文本变成 markdown，换行/缩进/空白都不动）。
 */
// ⚠️ 中文标点也算边界：`见 https://a.com/x，后面` —— 不排除的话「，后面」会被吞进链接里。
const URL_RE = /https?:\/\/[^\s<>"'`，。；：！？、（）【】「」『』《》]+/gi;

/** 剥掉结尾的标点 / 右括号（`https://a.com/x).`、`见 https://a.com，`）；成对的括号（`Foo_(bar)`）留着。 */
function splitTrailing(raw: string): { url: string; tail: string } {
    let end = raw.length;
    while (end > 0) {
        const ch = raw[end - 1];
        if ('.,;:!?\'"，。；：！？、）】」』'.includes(ch)) {
            end -= 1;
            continue;
        }
        if (ch === ')') {
            const body = raw.slice(0, end);
            const opens = (body.match(/\(/g) || []).length;
            const closes = (body.match(/\)/g) || []).length;
            if (opens >= closes) break;
            end -= 1;
            continue;
        }
        break;
    }
    return { url: raw.slice(0, end), tail: raw.slice(end) };
}

export function LinkifiedText({ text }: { text: string }) {
    const out: ReactNode[] = [];
    const re = new RegExp(URL_RE.source, 'gi');
    let last = 0;
    let key = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
        const { url, tail } = splitTrailing(m[0]);
        if (url.length <= 'https://'.length) continue;
        if (m.index > last) out.push(<Fragment key={`t${key++}`}>{text.slice(last, m.index)}</Fragment>);
        out.push(
            <a
                key={`a${key++}`}
                href={url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                title={url}
                onClick={(e: MouseEvent) => e.stopPropagation()}
            >
                {url}
            </a>,
        );
        if (tail) out.push(<Fragment key={`p${key++}`}>{tail}</Fragment>);
        last = m.index + m[0].length;
    }
    if (last < text.length) out.push(<Fragment key={`e${key++}`}>{text.slice(last)}</Fragment>);
    return <>{out}</>;
}
