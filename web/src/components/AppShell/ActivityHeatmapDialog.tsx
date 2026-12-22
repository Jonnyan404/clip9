import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    Box, Button, CircularProgress, Dialog, DialogContent, DialogTitle, IconButton, Stack, Typography,
} from '@mui/material';
import { errorMessage, localDateKey } from '@/lib/util';
import { MdiIcon } from '@/components/ui/MdiIcon';
import {
    ActivityUnsupported, ActivityBadResponse, HEATMAP_DAYS, fetchDailyActivity, legendLabels, levelOf,
    type DailyActivityResponse,
} from '@/services/stats';
import { useWebSocketStore } from '@/stores/wsStore';

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * 把 `YYYY-MM` 拆成数字年月。
 * ⚠️ 全程用 UTC 做日历运算：`new Date("2026-12-01")` 按 UTC 解析，
 * 用本地 `getDate()` 在 UTC-x 时区会整体错一天（与旧热力图 `weekdayOf` 同一个坑）。
 */
function parseMonth(month: string) {
    const [y, m] = month.split('-').map(Number);
    return { y, m };
}

/** `YYYY-MM-DD` 前后挪若干天（UTC 运算，返回同格式日期）。 */
function shiftDate(date: string, deltaDays: number): string {
    const [y, m, d] = date.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/** 月历：周一开头，固定 6 行 × 7 列（切换月份时高度不跳）。 */
function buildMonth(month: string, locale: string) {
    const { y, m } = parseMonth(month);
    const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells: Array<{ date: string; day: number } | null> = Array.from({ length: 42 }, (_, index) => {
        const day = index - lead + 1;
        if (day < 1 || day > daysInMonth) {
            return null;
        }
        return { date: `${y}-${pad2(m)}-${pad2(day)}`, day };
    });
    const label = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', timeZone: 'UTC' })
        .format(new Date(Date.UTC(y, m - 1, 1)));
    return { cells, label };
}

/** 星期表头（周一 → 周日），跟随界面语言。 */
function weekdayLabels(locale: string): string[] {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
    // 2024-01-01 是周一。
    return Array.from({ length: 7 }, (_, index) => fmt.format(new Date(Date.UTC(2024, 0, 1 + index))));
}

/**
 * 四档 + 空档的填色。
 * ⚠️ 配色**跟着主题的 `primary` 走**（它可由「传统颜色」改）——
 * 写死绿色会出现「界面是红色系、图是绿色」的割裂。
 * 用 `color-mix` 把主色混进**纸色**（`background-paper`），深浅两个主题各自都得到
 * 一条正确的梯度；⚠️ 只调透明度不行 —— 深色下低透明会糊进背景。
 *
 * 月历格子里有**日期数字**（旧热力图只有色块），所以混色上限压到 60%：
 * 浅底 + 深色文字 / 深底 + 浅色文字两种组合下，正文对比度都仍 > 6:1
 * （实测 60% 时浅色 7.79:1、深色 6.35:1，按 `lib/contrast.js` 同一套公式）。
 */
const LEVEL_MIX = [0, 12, 26, 42, 60];
const NEUTRAL_CELL_BG = 'color-mix(in srgb, var(--mui-palette-text-primary) 8%, transparent)';

function levelBackground(level: number): string {
    return level === 0
        ? NEUTRAL_CELL_BG
        : `color-mix(in srgb, var(--mui-palette-primary-main) ${LEVEL_MIX[level]}%, var(--mui-palette-background-paper))`;
}

/**
 * 房间活跃度 —— 月历日期形式。
 *
 * 数据来自 `GET /stats/daily`，而 **`tz` 由这里给**（`localTimeZone()`）：
 * 服务端不知道看图的人在哪个时区，用 UTC 分桶会让东八区晚上的活跃落到第二天。
 * 保留顶部「共 N 条 / 最活跃 / 连续」的年统计与图例；日历按月展示，
 * 默认停在数据里最新的月份，可前后翻月，点某一天跳到时间流对应日期。
 */
export function ActivityHeatmapDialog({
    open,
    onClose,
    onJumpToDay,
}: {
    open: boolean;
    onClose: () => void;
    /** 点某一天 → 让时间流跳到那天。⚠️ 没有它这张日历就只是张装饰画。 */
    onJumpToDay?: (date: string) => void;
}) {
    const { t, i18n } = useTranslation();
    const room = useWebSocketStore((s) => s.room);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [data, setData] = useState<DailyActivityResponse | null>(null);
    const [month, setMonth] = useState('');
    const [focusDate, setFocusDate] = useState('');
    const gridRef = useRef<HTMLDivElement | null>(null);
    const focusAfterRender = useRef(false);

    const locale = i18n.resolvedLanguage || i18n.language || 'zh';

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            setData(await fetchDailyActivity({ room, days: HEATMAP_DAYS }));
        } catch (err) {
            // ⚠️★ 「后端还没有这个接口」要单独说：显示一句笼统的「读取失败」的话，
            // 用户会以为前端坏了，而**实际要做的去更新那个服务端**。
            // ⚠️★ 三类分开说（2026-10-07）：接口没有（去更新服务端）/ 回来的不是数据
            //（请求没打到服务端 —— dev 下 vite 的代理漏了 `/stats` 就是这个）/ 其它（网络、凭据）。
            setError(
                err instanceof ActivityUnsupported
                    ? t('activityUnsupported')
                    : err instanceof ActivityBadResponse
                        ? t('activityBadResponse')
                        : errorMessage(err) || t('activityLoadFailed'),
            );
            setData(null);
        } finally {
            setLoading(false);
        }
    }, [room, t]);

    useEffect(() => {
        if (open) {
            void load();
        }
    }, [open, load]);

    const activity = data?.activity ?? null;
    const days = activity?.days ?? [];
    const firstDate = days[0]?.date ?? '';
    const lastDate = days[days.length - 1]?.date ?? '';
    const minMonth = firstDate.slice(0, 7);
    const maxMonth = lastDate.slice(0, 7);

    const countByDate = useMemo(
        () => new Map(days.map((day) => [day.date, day.count])),
        [days],
    );

    // 数据到了就停在最新月份（今天所在的月）；重新加载（切房间/重开）也会回到最新月。
    useEffect(() => {
        if (days.length > 0) {
            setMonth(lastDate.slice(0, 7));
            setFocusDate(lastDate);
        }
    }, [days, lastDate]);

    const grid = useMemo(() => (month ? buildMonth(month, locale) : null), [month, locale]);
    const weekdays = useMemo(() => weekdayLabels(locale), [locale]);
    const legend = activity ? legendLabels(activity.levels) : [];
    const today = useMemo(() => localDateKey(), []);

    // 键盘移动跨月后，把焦点送到新月份里对应的格子上。
    useEffect(() => {
        if (!focusAfterRender.current) {
            return;
        }
        focusAfterRender.current = false;
        gridRef.current?.querySelector<HTMLElement>(`[data-date="${focusDate}"]`)?.focus();
    }, [focusDate, month]);

    const jumpTo = (date: string) => {
        onJumpToDay?.(date);
        onClose();
    };

    const stepMonth = (direction: number) => {
        if (!month) {
            return;
        }
        const { y, m } = parseMonth(month);
        const dt = new Date(Date.UTC(y, m - 1 + direction, 1));
        const target = `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}`;
        if (target < minMonth || target > maxMonth) {
            return;
        }
        // 让 roving tabindex 落在这个月里一个**真实在数据范围**的日期上。
        const dim = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
        const monthStart = `${target}-01`;
        const monthEnd = `${target}-${pad2(dim)}`;
        const nextFocus = monthStart < firstDate ? firstDate : monthEnd > lastDate ? lastDate : monthStart;
        setMonth(target);
        setFocusDate(nextFocus);
    };

    const backToLatest = () => {
        setMonth(maxMonth);
        setFocusDate(lastDate);
    };

    const moveFocus = (target: string) => {
        if (!target || target < firstDate || target > lastDate) {
            return;
        }
        setFocusDate(target);
        const targetMonth = target.slice(0, 7);
        if (targetMonth !== month) {
            setMonth(targetMonth);
        }
        focusAfterRender.current = true;
    };

    /** 键盘：方向键按日/周移动焦点（±1 天 / ±7 天），回车或空格跳到当天。 */
    const onKeyDown = (event: React.KeyboardEvent) => {
        if (!focusDate) {
            return;
        }
        const step = { ArrowUp: -7, ArrowDown: 7, ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (step !== undefined) {
            event.preventDefault();
            moveFocus(shiftDate(focusDate, step));
            return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if ((countByDate.get(focusDate) ?? 0) > 0) {
                jumpTo(focusDate);
            }
        }
    };

    return (
        <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pb: 0.5 }}>
                <Box component="span" sx={{ flex: 1, minWidth: 0 }}>{t('roomActivity')}</Box>
                <IconButton size="small" onClick={onClose} aria-label={t('close')}>
                    <MdiIcon name="mdi-close" size={18} />
                </IconButton>
            </DialogTitle>
            <DialogContent>
                {loading && (
                    <Stack alignItems="center" sx={{ py: 6 }}>
                        <CircularProgress size={26} />
                    </Stack>
                )}

                {!loading && error && (
                    <Typography variant="body2" color="error" sx={{ py: 3 }}>
                        {error}
                    </Typography>
                )}

                {!loading && !error && activity && (
                    <>
                        {/* 这几个数就是「这个房间用得怎么样」的答案。 */}
                        <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap', mb: 1.5, rowGap: 0.5 }}>
                            <Typography variant="body2" color="text.secondary">
                                {t('activityTotal', { count: activity.total })}
                            </Typography>
                            {activity.busiest && (
                                <Typography variant="body2" color="text.secondary">
                                    {t('activityBusiest', { date: activity.busiest.date, count: activity.busiest.count })}
                                </Typography>
                            )}
                            <Typography variant="body2" color="text.secondary">
                                {t('activityStreak', { current: activity.streak.current, longest: activity.streak.longest })}
                            </Typography>
                        </Stack>

                        {activity.total === 0 ? (
                            // ⚠️ 空房间**不画空日历** —— 一张全灰的月历看起来像加载失败。
                            <Typography variant="body2" color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                                {t('activityEmpty')}
                            </Typography>
                        ) : grid && (
                            <>
                                {data?.truncated && (
                                    // ⚠️ 撞了服务端的扫描上限就要说 —— 否则用户看到的是
                                    // 「数字比实际少」，而他没有任何办法知道。
                                    <Typography variant="caption" color="warning.main" sx={{ display: 'block', mb: 1 }}>
                                        {t('activityTruncated')}
                                    </Typography>
                                )}

                                <Box sx={{ maxWidth: 560, mx: 'auto', mt: 0.5 }}>
                                    {/* 月份切换 */}
                                    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
                                        <IconButton
                                            size="small"
                                            aria-label={t('activityPrevMonth')}
                                            disabled={month <= minMonth}
                                            onClick={() => stepMonth(-1)}
                                        >
                                            <MdiIcon name="mdi-chevron-left" size={20} />
                                        </IconButton>
                                        <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
                                            <Typography variant="subtitle1" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                                                {grid.label}
                                            </Typography>
                                            {month !== maxMonth && (
                                                <Button size="small" variant="text" onClick={backToLatest} sx={{ flexShrink: 0 }}>
                                                    {t('activityThisMonth')}
                                                </Button>
                                            )}
                                        </Stack>
                                        <IconButton
                                            size="small"
                                            aria-label={t('activityNextMonth')}
                                            disabled={month >= maxMonth}
                                            onClick={() => stepMonth(1)}
                                        >
                                            <MdiIcon name="mdi-chevron-right" size={20} />
                                        </IconButton>
                                    </Stack>

                                    {/* 星期表头（周一起） */}
                                    <Box
                                        aria-hidden
                                        sx={{
                                            display: 'grid',
                                            gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                                            gap: 0.75,
                                            mb: 0.75,
                                        }}
                                    >
                                        {weekdays.map((label, index) => (
                                            <Typography
                                                key={index}
                                                variant="caption"
                                                color="text.secondary"
                                                sx={{ textAlign: 'center', fontWeight: 500 }}
                                            >
                                                {label}
                                            </Typography>
                                        ))}
                                    </Box>

                                    {/* 月历网格。
                                        ⚠️ `role="grid"` 挂在这个网格上（不是外层容器）；
                                        每格带 `data-date` 供键盘跨月后把 DOM 焦点送回来。 */}
                                    <Box
                                        ref={gridRef}
                                        role="grid"
                                        tabIndex={-1}
                                        onKeyDown={onKeyDown}
                                        aria-label={t('roomActivity')}
                                        sx={{
                                            display: 'grid',
                                            gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                                            gap: 0.75,
                                            outline: 'none',
                                        }}
                                    >
                                        {grid.cells.map((cell, index) => {
                                            if (!cell) {
                                                return <Box key={`blank-${index}`} />;
                                            }
                                            const count = countByDate.get(cell.date);
                                            const inRange = count !== undefined;
                                            const clickable = inRange && (count ?? 0) > 0;
                                            const level = inRange ? levelOf(count ?? 0, activity.levels) : 0;
                                            const isToday = inRange && cell.date === today;
                                            const label = inRange
                                                ? t('activityCell', { date: cell.date, count: count ?? 0 })
                                                : cell.date;
                                            return (
                                                <Box
                                                    key={cell.date}
                                                    data-date={cell.date}
                                                    role="gridcell"
                                                    tabIndex={inRange && cell.date === focusDate ? 0 : -1}
                                                    aria-label={label}
                                                    title={inRange ? label : undefined}
                                                    onClick={clickable ? () => jumpTo(cell.date) : undefined}
                                                    onFocus={() => {
                                                        if (inRange) {
                                                            setFocusDate(cell.date);
                                                        }
                                                    }}
                                                    sx={{
                                                        position: 'relative',
                                                        display: 'flex',
                                                        flexDirection: 'column',
                                                        justifyContent: 'space-between',
                                                        minHeight: { xs: 42, sm: 56 },
                                                        borderRadius: '8px',
                                                        p: { xs: '3px 4px', sm: '5px 7px' },
                                                        // ⚠️ 不在数据范围内的日期（本月未来几天 / 早于统计起点）
                                                        // 保持透明并弱化日期数字：它们只是月历的占位，不是数据。
                                                        bgcolor: inRange ? levelBackground(level) : 'transparent',
                                                        color: inRange ? 'text.primary' : 'text.disabled',
                                                        cursor: clickable ? 'pointer' : 'default',
                                                        transition: 'box-shadow .12s ease, background-color .12s ease',
                                                        '&:hover': clickable
                                                            ? { boxShadow: 'inset 0 0 0 1px var(--mui-palette-primary-main)' }
                                                            : undefined,
                                                        '&:focus-visible': {
                                                            outline: '2px solid var(--mui-palette-primary-main)',
                                                            outlineOffset: '1px',
                                                        },
                                                        // 今天用一圈内描边标出来，翻到其它月也能找回「今天」。
                                                        ...(isToday
                                                            ? { boxShadow: 'inset 0 0 0 1.5px var(--mui-palette-primary-main)' }
                                                            : {}),
                                                    }}
                                                >
                                                    <Box
                                                        component="span"
                                                        sx={{ fontSize: { xs: 11, sm: 13 }, fontWeight: 600, lineHeight: 1.1 }}
                                                    >
                                                        {cell.day}
                                                    </Box>
                                                    {clickable && (
                                                        <Box
                                                            component="span"
                                                            sx={{
                                                                alignSelf: 'flex-end',
                                                                fontSize: { xs: 9.5, sm: 11 },
                                                                lineHeight: 1,
                                                                opacity: 0.75,
                                                            }}
                                                        >
                                                            {count}
                                                        </Box>
                                                    )}
                                                </Box>
                                            );
                                        })}
                                    </Box>
                                </Box>

                                {/* 图例 ⚠️ 必须带**实际区间**：分档是相对这个房间的，
                                    所以不同房间的同一个颜色不代表同一个条数。 */}
                                <Stack
                                    direction="row"
                                    alignItems="center"
                                    spacing={0.75}
                                    sx={{ mt: 1.5, flexWrap: 'wrap', rowGap: 0.5 }}
                                >
                                    <Typography variant="caption" color="text.secondary">
                                        {t('activityLess')}
                                    </Typography>
                                    {[0, 1, 2, 3, 4].map((level) => (
                                        <Box
                                            key={level}
                                            sx={{
                                                width: 12,
                                                height: 12,
                                                borderRadius: '3px',
                                                bgcolor: levelBackground(level),
                                            }}
                                        />
                                    ))}
                                    <Typography variant="caption" color="text.secondary">
                                        {t('activityMore')}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" sx={{ ml: 1.5 }}>
                                        {legend.join(' · ')}
                                    </Typography>
                                </Stack>
                            </>
                        )}

                        {/* ⚠️ 把**实际用的**时区说出来：认不出来的名字会回落成 UTC
                            （`requestedTz` 是空串也一样 —— 那说明浏览器没给出时区），
                            不说的话用户会以为图是按他的时区画的，从而怀疑数据。 */}
                        {data && data.tz !== data.requestedTz && (
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                                {t('activityTzFallback', { tz: data.tz })}
                            </Typography>
                        )}
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
