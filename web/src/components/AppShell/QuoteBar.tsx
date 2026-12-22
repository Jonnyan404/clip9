import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import { fetchHitokoto, type HitokotoQuote } from '@/services/hitokoto';
import { MdiIcon } from '@/components/ui/MdiIcon';
import { WoodenFishIcon } from '@/components/ui/WoodenFishIcon';

/** 单次请求兜底超时；超时就当不可达（整条隐藏，不显示错误/占位）。 */
const QUOTE_TIMEOUT_MS = 3500;

/**
 * 全局底部「一言」细条 —— 挂在 `AppShell` 内容区之下，**所有模式共用同一条**。
 *
 * 设计约定（2026-12-23）：
 *   · 常显但不打扰：首屏稳定后空闲时拉一次；只在拿到句子时出现，网络不可达/超时/结构不对
 *     就整条不渲染（不占位、不报错）。点击刷新失败也会把旧句收掉，保持「不可达就不显示」。
 *   · 不放进任何模式的内容流、不拦操作；模式切换不会重新挂载（只随外壳挂一次）。
 *   · 不写 localStorage、不进 Service Worker、不轮询；只有手动点「换一句」才会再次请求。
 *   · 左侧木鱼只是装饰（不绑定敲击音效，音效属于标准模式那颗可点的木鱼）。
 */
export function QuoteBar() {
    const { t } = useTranslation();
    const [quote, setQuote] = useState<HitokotoQuote | null>(null);
    const [loading, setLoading] = useState(false);
    const abortRef = useRef<AbortController | null>(null);
    const seqRef = useRef(0);
    const loadingRef = useRef(false);

    const load = useCallback(async () => {
        if (loadingRef.current) {
            return;
        }
        loadingRef.current = true;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        const seq = ++seqRef.current;
        const timeout = window.setTimeout(() => controller.abort(), QUOTE_TIMEOUT_MS);
        setLoading(true);
        try {
            const next = await fetchHitokoto(controller.signal);
            if (seq !== seqRef.current) {
                return;
            }
            // `null` = 网络不可达 / 超时 / 坏数据 → 整条隐藏（保留旧句会违反「不可达就不显示」）。
            setQuote(next);
        } finally {
            window.clearTimeout(timeout);
            if (seq === seqRef.current) {
                loadingRef.current = false;
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        // 首屏稳定后再拉，别和首屏资源抢带宽；空闲回调不支持时退化为 250ms 延时。
        const idleWindow = window as Window & {
            requestIdleCallback?: (cb: () => void, options?: { timeout?: number }) => number;
            cancelIdleCallback?: (id: number) => void;
        };
        let idleId: number | undefined;
        let timer: number | undefined;
        if (typeof idleWindow.requestIdleCallback === 'function') {
            idleId = idleWindow.requestIdleCallback(() => void load(), { timeout: 1200 });
        } else {
            timer = window.setTimeout(() => void load(), 250);
        }
        return () => {
            if (idleId !== undefined) {
                idleWindow.cancelIdleCallback?.(idleId);
            }
            if (timer !== undefined) {
                window.clearTimeout(timer);
            }
            seqRef.current += 1;
            abortRef.current?.abort();
        };
    }, [load]);

    if (!quote) {
        return null;
    }

    const fullTitle = quote.source ? `${quote.text} — ${quote.source}` : quote.text;

    return (
        <Box component="footer" className="quote-bar" aria-label={t('quoteBarLabel')}>
            <Box className="quote-bar__inner">
                <WoodenFishIcon size={14} className="quote-bar__icon" />
                {/* 中间内容列：句子 + 出处一起居中，长句自动换行、不省略（见 CSS）。 */}
                <Box className="quote-bar__content">
                    <Typography variant="caption" component="span" className="quote-bar__text" title={fullTitle}>
                        {quote.text}
                    </Typography>
                    {quote.source && (
                        <Typography variant="caption" component="span" className="quote-bar__source" title={quote.source}>
                            — {quote.source}
                        </Typography>
                    )}
                </Box>
                <Box component="span" className="quote-bar__refresh-wrap">
                    <Tooltip title={t('quoteRefresh')}>
                        <IconButton
                            size="small"
                            aria-label={t('quoteRefresh')}
                            aria-busy={loading || undefined}
                            className={`quote-bar__refresh${loading ? ' is-loading' : ''}`}
                            onClick={() => {
                                if (!loadingRef.current) {
                                    void load();
                                }
                            }}
                        >
                            <MdiIcon name="mdi-refresh" size={14} />
                        </IconButton>
                    </Tooltip>
                </Box>
            </Box>
        </Box>
    );
}
