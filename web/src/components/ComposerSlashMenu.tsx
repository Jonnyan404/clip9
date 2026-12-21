import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { MdiIcon } from '@/components/ui/MdiIcon';

export interface SlashTemplate {
    key: string;
    icon: string;
    text?: string;
    actionId?: string;
    /** 插入后光标相对插入起点的偏移。不写 = 插入文本的末尾（见 `slash-template.js`）。 */
    caret?: number;
}

/**
 * 「/」模板菜单 —— 从 web-vue3/src/components/ComposerSlashMenu.vue 移植。
 *
 * ⚠️ 有两个落点（行内输入框上方 + 全屏输入窗）—— 全屏正是「写长文」的场景，模板恰恰在那时最有用。
 * 组件本身不管开关和插入，只负责渲染 + 抛 `onPick`（「往哪个 textarea 的哪个位置插」只有调用方知道）。
 */
export function ComposerSlashMenu({
    items,
    onPick,
}: {
    items: SlashTemplate[];
    onPick: (item: SlashTemplate) => void;
}) {
    const { t } = useTranslation();
    // ⚠️ 触摸屏上点胶囊：`touchstart` 之后浏览器还会补一发合成 `mousedown`，
    // 不去重的话模板会被插进去两次。去重窗口取 400ms。
    const lastPickRef = useRef(0);
    const rootRef = useRef<HTMLDivElement | null>(null);

    // ⚠️★ React 的 `onTouchStart` 在根节点是 **passive** 的，里面的 `preventDefault()`
    // 在手机上不生效 —— 点胶囊会先让输入框失焦、键盘收起，插入后的光标就被打回末尾。
    // 这里挂一个**非 passive** 的原生监听只负责拦默认动作（`pick` 仍由 React 处理器做）。
    useEffect(() => {
        const root = rootRef.current;
        if (!root || typeof root.addEventListener !== 'function') return;
        const stopFocusLoss = (event: TouchEvent) => {
            if ((event.target as Element | null)?.closest?.('button')) {
                event.preventDefault();
            }
        };
        root.addEventListener('touchstart', stopFocusLoss, { passive: false });
        return () => root.removeEventListener('touchstart', stopFocusLoss);
    }, []);

    const pick = (item: SlashTemplate) => {
        const now = Date.now();
        if (now - lastPickRef.current < 400) {
            return;
        }
        lastPickRef.current = now;
        onPick(item);
    };

    return (
        <div ref={rootRef} style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '2px 4px 6px' }}>
            {items.map((item) => (
                <button
                    key={item.key}
                    type="button"
                    // ⚠️ `prevent` 不能少：不拦的话点胶囊会先让输入框失焦（手机上键盘收起、光标丢失），
                    // 插入的位置就错了。
                    onMouseDown={(e) => { e.preventDefault(); pick(item); }}
                    onTouchStart={(e) => { e.preventDefault(); pick(item); }}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        border: '1px solid color-mix(in srgb, currentColor 30%, transparent)',
                        background: 'transparent',
                        color: 'inherit',
                        borderRadius: 999,
                        padding: '3px 10px',
                        fontSize: 12,
                        lineHeight: 1.4,
                        cursor: 'pointer',
                    }}
                >
                    <MdiIcon name={item.icon} size={18} />
                    {t(item.key)}
                </button>
            ))}
        </div>
    );
}
