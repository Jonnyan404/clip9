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

// ── 木鱼敲击反馈：Web Audio 合成的「笃」声 + 移动端短震动 ──────────────────
// ⚠️ 不引音频文件：File 只要几行 Web Audio 就能合成「木槌敲木头」的短促打击声，
// 不增加包体/资源请求，也不用担心某些自托管子路径下 `public/` 资源 404。
// ⚠️ AudioContext 必须**点击时懒创建**（浏览器自动播放策略要求用户手势）；
// 创建/播放失败、`navigator.vibrate` 不存在（iOS Safari）都静默忽略，不能影响气泡与动画。
let muyuAudio: AudioContext | null = null;
let muyuNoise: AudioBuffer | null = null;
let muyuVariant = 0;

function getMuyuAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') {
        return null;
    }
    try {
        if (!muyuAudio || muyuAudio.state === 'closed') {
            const Ctor =
                window.AudioContext ??
                (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!Ctor) {
                return null;
            }
            muyuAudio = new Ctor();
            muyuNoise = null;
        }
        if (muyuAudio.state === 'suspended') {
            void muyuAudio.resume().catch(() => {});
        }
        return muyuAudio;
    } catch {
        return null;
    }
}

/** 0.06s 快速衰减的白噪声，给打击声一个「木头被敲中」的瞬态。 */
function makeKnockNoise(ctx: AudioContext): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.06));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
        const decay = Math.pow(1 - i / length, 3);
        data[i] = (Math.random() * 2 - 1) * decay;
    }
    return buffer;
}

/** 敲一下木鱼：带通噪声（木槌瞬态）+ 短促下滑的正弦（空腔共鸣）。 */
function playMuyuKnock(variant: number): void {
    const ctx = getMuyuAudioContext();
    if (!ctx) {
        return;
    }
    try {
        const now = ctx.currentTime;
        const detune = 1 + ((variant % 3) - 1) * 0.035;
        if (!muyuNoise) {
            muyuNoise = makeKnockNoise(ctx);
        }

        // 木槌点击：噪声经带通（约 1 kHz）后指数衰减
        const noise = ctx.createBufferSource();
        noise.buffer = muyuNoise;
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.setValueAtTime(1050 * detune, now);
        band.Q.setValueAtTime(1.1, now);
        const noiseGain = ctx.createGain();
        noiseGain.gain.setValueAtTime(0.0001, now);
        noiseGain.gain.exponentialRampToValueAtTime(0.32, now + 0.006);
        noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
        noise.connect(band).connect(noiseGain).connect(ctx.destination);
        noise.start(now);
        noise.stop(now + 0.1);

        // 木鱼空腔：短促下滑的正弦（约 2x → 1x，100ms 内收尾）
        const body = ctx.createOscillator();
        const bodyGain = ctx.createGain();
        body.type = 'sine';
        const base = 220 * detune;
        body.frequency.setValueAtTime(base * 2.1, now);
        body.frequency.exponentialRampToValueAtTime(base, now + 0.08);
        bodyGain.gain.setValueAtTime(0.0001, now);
        bodyGain.gain.exponentialRampToValueAtTime(0.22, now + 0.006);
        bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        body.connect(bodyGain).connect(ctx.destination);
        body.start(now);
        body.stop(now + 0.18);
    } catch {
        // 某些浏览器/设备拒绝音频时静默降级；敲击动画和一言照常。
    }
}

/** 支持 `navigator.vibrate` 的移动浏览器（主要是 Android Chrome）敲一下短震。 */
function vibrateMuyu(): void {
    try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(12);
        }
    } catch {
        // 被权限策略禁用时忽略
    }
}

/**
 * 标准模式输入区页脚的「敲木鱼」按钮。
 *
 * 原来的金色闪动赞赏图标（`mdi-currency-cny`）已撤掉，赞赏入口只剩「设置 → 关于」；
 * 这里换成木鱼：点击触发敲击动画 + 光圈 + 浮起的「功德 +1」+ 合成的木鱼敲击音效
 * 与移动端短震动，同时按需拉一句免费一言。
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
        // 音效与震动每次都响（不受一言接口的 1 秒冷却影响）；不可用/被禁用时静默。
        playMuyuKnock(++muyuVariant);
        vibrateMuyu();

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
