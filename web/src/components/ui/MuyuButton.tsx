import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Box, IconButton, Tooltip } from '@mui/material';
import { requestQuoteRefresh } from '@/lib/quoteBus';
import { WoodenFishIcon } from './WoodenFishIcon';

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
 * 原来的金色闪动赞赏图标（`mdi-currency-cny`）已撤掉，赞赏入口只剩「设置 → 关于」。
 * 点击触发敲击动画 + 光圈 + 浮起的「功德 +1」+ 合成木鱼音效与移动端短震动，
 * 并通过 `requestQuoteRefresh()` 让全局底部 `QuoteBar` 换一句（条上已无刷新按钮；
 * 其它模式靠刷新网页换句）。开关关着时 `QuoteBar` 会忽略这次刷新，不发请求。
 */
export function MuyuButton() {
    const { t } = useTranslation();
    const [hits, setHits] = useState(0);

    const hit = () => {
        setHits((count) => count + 1);
        playMuyuKnock(++muyuVariant);
        vibrateMuyu();
        requestQuoteRefresh();
    };

    return (
        <Box className="muyu-button">
            {hits > 0 && (
                <Box key={hits} className="muyu-fx" aria-hidden="true">
                    <span className="muyu-fx__ring" />
                    <span className="muyu-fx__merit">{t('muyuMerit')}</span>
                </Box>
            )}
            <Tooltip title={t('muyu')}>
                <IconButton size="small" aria-label={t('muyu')} onClick={hit}>
                    <WoodenFishIcon key={hits} size={20} className={`muyu-icon${hits > 0 ? ' is-hit' : ''}`} />
                </IconButton>
            </Tooltip>
        </Box>
    );
}
