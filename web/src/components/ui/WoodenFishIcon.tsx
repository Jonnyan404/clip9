import type { CSSProperties } from 'react';

/**
 * 木鱼图标（MDI 字体里没有木鱼，手绘一个）。
 *
 * 造型：实心木鱼身（眼与鱼口用 evenodd 镂空，透出底色，不依赖具体背景色）+ 木槌。
 * 线稿在 20px 下容易看成一个笑脸圆球，所以主体用实心块，木槌的横头加粗到能一眼看出「敲」。
 * ⚠️ 用 `aria-hidden` + `focusable="false"`：装饰图形，可访问名称由外层 Button 的 `aria-label` 提供。
 */
export function WoodenFishIcon({
    size = 18,
    className,
    style,
}: {
    size?: number;
    className?: string;
    style?: CSSProperties;
}) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={className}
            style={style}
            aria-hidden="true"
            focusable="false"
        >
            {/* 木鱼身：实心，眼和鱼口用 evenodd 镂空 */}
            <path
                fill="currentColor"
                fillRule="evenodd"
                clipRule="evenodd"
                stroke="none"
                d="M10.8 7.2c3.8 0 6.8 2.6 6.8 6.5 0 4-3 6.9-6.8 6.9s-6.8-2.9-6.8-6.9c0-3.9 3-6.5 6.8-6.5ZM8.65 11.65a1.15 1.15 0 1 0 2.3 0a1.15 1.15 0 1 0-2.3 0ZM15.4 12.8l-5.7 2.7.55 1.15 5.75-2.7z"
            />
            {/* 木槌：斜柄 + 顶端加粗横头 */}
            <path d="M15.9 9l3.6-3.6" />
            <path d="M18.5 3.5l2.5 2.5" strokeWidth={2.8} />
        </svg>
    );
}
