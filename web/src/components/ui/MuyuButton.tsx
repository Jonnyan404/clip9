import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Box, ClickAwayListener, IconButton, Paper, Popper, Tooltip, Typography } from '@mui/material';
import { fetchHitokoto, type HitokotoQuote } from '@/services/hitokoto';
import { WoodenFishIcon } from './WoodenFishIcon';

/** 免费公共接口的冷却：敲击特效可以连点，但外部请求最多每 1 秒一次。 */
const QUOTE_COOLDOWN_MS = 1000;
/** 单次请求兜底超时；超时就当不可达（不显示）。 */
const QUOTE_TIMEOUT_MS = 3500;
/** 一句展示多久后自动收起。 */
const QUOTE_VISIBLE_MS = 8000;

/**
 * 标准模式输入区页脚的「敲木鱼」按钮。
 *
 * 原来的金色闪动赞赏图标（`mdi-currency-cny`）已撤掉，赞赏入口只剩「设置 → 关于」；
 * 这里换成木鱼：点击触发敲击动画 + 光圈 + 浮起的「功德 +1」，同时按需拉一句免费一言。
 *
 * ⚠️★ 网络不可达 / 超时 / 接口结构不对时**只保留敲击特效，不显示任何错误或占位** ——
 * 一言是彩蛋，不能干扰发送与输入（与用户约定的「不可达就不显示」一致）。
 * ⚠️ 一言请求只在**点击时**发生（不在挂载/定时器里发），带 1 秒节流、3.5 秒超时，
 * 新请求会 abort 旧请求，且只有最后一次请求的结果能落到界面上。
 * ⚠️ 文案气泡用 `Popper` 挂到 `body`，避免被输入区的 flex/grid 容器裁剪；
 * z-index 1250 故意低于 Dialog(1300)，弹设置等对话框时不会盖在上面。
 */
export function MuyuButton() {
    const { t } = useTranslation();
    const [hits, setHits] = useState(0);
    const [quote, setQuote] = useState<HitokotoQuote | null>(null);
    const [popoverOpen, setPopoverOpen] = useState(false);
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const seqRef = useRef(0);
    const lastFetchRef = useRef(0);
    const hideTimerRef = useRef<number | null>(null);

    useEffect(() => () => {
        abortRef.current?.abort();
        if (hideTimerRef.current) {
            window.clearTimeout(hideTimerRef.current);
        }
    }, []);

    // Esc 收起气泡，焦点回到木鱼按钮。
    useEffect(() => {
        if (!popoverOpen) {
            return;
        }
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setPopoverOpen(false);
                buttonRef.current?.focus();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [popoverOpen]);

    const scheduleHide = useCallback(() => {
        if (hideTimerRef.current) {
            window.clearTimeout(hideTimerRef.current);
        }
        hideTimerRef.current = window.setTimeout(() => setPopoverOpen(false), QUOTE_VISIBLE_MS);
    }, []);

    const hit = () => {
        setHits((count) => count + 1);
        setAnchorEl(buttonRef.current);

        const now = Date.now();
        if (now - lastFetchRef.current < QUOTE_COOLDOWN_MS) {
            return;
        }
        lastFetchRef.current = now;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        const seq = ++seqRef.current;
        const timeout = window.setTimeout(() => controller.abort(), QUOTE_TIMEOUT_MS);

        void (async () => {
            try {
                const next = await fetchHitokoto(controller.signal);
                if (!next || seq !== seqRef.current) {
                    return;
                }
                setQuote(next);
                setPopoverOpen(true);
                scheduleHide();
            } finally {
                window.clearTimeout(timeout);
            }
        })();
    };

    const handleAway = (event: MouseEvent | TouchEvent) => {
        // 点木鱼自己不算「点外面」—— 否则连点想刷新一句时气泡刚关又被节流跳掉。
        if (rootRef.current?.contains(event.target as Node)) {
            return;
        }
        setPopoverOpen(false);
    };

    return (
        <>
            <Box ref={rootRef} className="muyu-button">
                {hits > 0 && (
                    <Box key={hits} className="muyu-fx" aria-hidden="true">
                        <span className="muyu-fx__ring" />
                        <span className="muyu-fx__merit">{t('muyuMerit')}</span>
                    </Box>
                )}
                <Tooltip title={popoverOpen ? '' : t('muyu')}>
                    <IconButton
                        ref={buttonRef}
                        size="small"
                        aria-label={t('muyu')}
                        aria-haspopup="dialog"
                        aria-expanded={popoverOpen}
                        onClick={hit}
                    >
                        <WoodenFishIcon key={hits} size={20} className={`muyu-icon${hits > 0 ? ' is-hit' : ''}`} />
                    </IconButton>
                </Tooltip>
            </Box>
            <Popper
                open={popoverOpen && Boolean(quote) && Boolean(anchorEl)}
                anchorEl={anchorEl}
                placement="top"
                modifiers={[
                    { name: 'offset', options: { offset: [0, 8] } },
                    { name: 'preventOverflow', options: { padding: 12 } },
                ]}
                sx={{ zIndex: 1250 }}
            >
                <ClickAwayListener onClickAway={handleAway}>
                    <Paper className="muyu-quote" elevation={6} role="status" aria-live="polite" aria-atomic="true">
                        <Typography variant="body2" className="muyu-quote__text">{quote?.text}</Typography>
                        {quote?.source && (
                            <Typography variant="caption" className="muyu-quote__source">— {quote.source}</Typography>
                        )}
                    </Paper>
                </ClickAwayListener>
            </Popper>
        </>
    );
}
