import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { flushSync } from 'react-dom';
import {
    Box, Button, Chip, Dialog, DialogContent, DialogTitle, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Popover, Slider, Stack, TextField, Tooltip, Typography, useMediaQuery,
} from '@mui/material';
import { useColorScheme } from '@mui/material/styles';
import { FULLSCREEN_OPACITY_MAX, FULLSCREEN_OPACITY_MIN, selectUseDark, useAppStore } from '@/stores/appStore';
import { useWebSocketStore } from '@/stores/wsStore';
import { toast } from '@/stores/toastStore';
import { useDisplaySettings } from '@/hooks/useDisplaySettings';
import { errorMessage, mergeSelectedFiles, pinComposerCaret, prettyFileSize } from '@/lib/util';
import { postText } from '@/services/send';
import { postFile } from '@/services/upload';
import { SLASH_TEMPLATES, resolveSlashText, slashMenuShouldOpen, slashMenuShouldStay, slashPendingAt, stripTrailingSlash } from '@/lib/slash-template.js';
import { runActionById } from '@/lib/actions/index.js';
import { ComposerSlashMenu, type SlashTemplate } from '@/components/ComposerSlashMenu';
import { TraditionalColorDialog } from '@/components/AppShell/TraditionalColorDialog';
import { ShortcutsDialog } from '@/components/ShortcutsDialog';
import { MdiIcon } from '@/components/ui/MdiIcon';
import { MuyuButton } from '@/components/ui/MuyuButton';

export interface UnifiedComposerHandle {
    focus: (type?: string) => void;
    addFiles: (files: File[]) => void;
}

/** 输入框的皮肤：标准模式是 `default`（边框卡片），其余三个模式沿用各自的纸/面板皮肤。 */
export type ComposerVariant = 'default' | 'sticky' | 'timeline' | 'board';

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad|ipod/i.test(navigator.userAgent || '');
const isTouchOnly = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)').matches
    : false;

/**
 * 输入区（composer card）—— 标准模式与便签 / 时间线 / 看板**共用这一套**。
 *
 * 结构：一个边框卡片（`__field`）里两行 —— 上面文本行（➕ + 输入框 + 全屏），
 * 下面工具栏行（限额/设备/木鱼/调色板/快捷键/主题/更多 + 发送）。
 * 四个模式只靠 `variant` 换皮肤（CSS：`.unified-composer--sticky/--timeline/--board`）。
 * ⚠️ 非标准模式把文本与上传都关掉时**退化成搜索框**（标准模式由 DefaultMode 自己处理搜索/隐藏）。
 *
 * ⚠️★ 发送那条 POST 的**唯一**定义在 `services/send.ts`（分享桥走的是同一个函数）。
 * ⚠️★ 有文件时**必须**拦下浏览器默认粘贴行为，否则会把文件名当文本插进输入框。
 */
export const UnifiedComposer = forwardRef<UnifiedComposerHandle, { variant?: ComposerVariant }>(function UnifiedComposer({ variant = 'default' }, ref) {
    const { t } = useTranslation();
    const display = useDisplaySettings();
    const send = useAppStore((s) => s.send);
    const config = useAppStore((s) => s.config);
    const searchQuery = useAppStore((s) => s.searchQuery);
    const fullscreenSendClose = useAppStore((s) => s.fullscreenSendClose);
    const fullscreenOpacity = useAppStore((s) => s.fullscreenOpacity);
    const connected = useWebSocketStore((s) => s.websocket !== null);
    // 当前实际明暗（`time` / `prefer` 切换时 useColorScheme 会跟着更新，图标才与界面一致）。
    const { mode } = useColorScheme();
    const isDark = mode === 'dark';
    const themeToggleLabel = isDark ? t('switchToLight') : t('switchToDark');

    const [dragover, setDragover] = useState(false);
    const [progress, setProgress] = useState(false);
    const [uploadedSizes, setUploadedSizes] = useState<number[]>([]);
    const [slashMenu, setSlashMenu] = useState(false);
    const [textFullscreen, setTextFullscreen] = useState(false);
    const [deviceDialog, setDeviceDialog] = useState(false);
    const [colorDialog, setColorDialog] = useState(false);
    const [shortcutsDialog, setShortcutsDialog] = useState(false);
    const [limitsAnchor, setLimitsAnchor] = useState<HTMLElement | null>(null);
    const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);

    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const selectFileRef = useRef<HTMLInputElement | null>(null);
    const slashElRef = useRef<HTMLTextAreaElement | null>(null);

    // 窄屏用短文案（Vue 版同一处：`mobile ? 'addFilesShort' : 'addFiles'`）。
    const mobile = useMediaQuery('(max-width:600px)');
    const canSend = Boolean(display.composerText || display.composerUpload);
    const fileSize = send.files.reduce((acc, cur) => acc + cur.size, 0);
    const uploadedSize = uploadedSizes.reduce((acc, cur) => acc + cur, 0);
    const uploadProgress = fileSize ? Math.min(uploadedSize / fileSize, 1) : 0;
    const sendDisabled = !connected || progress || (!send.text && !send.files.length) || send.text.length > config.text.limit;
    const pasteKey = isMac ? '⌘+V' : 'Ctrl+V';
    const sendShortcutLabel = t('sendShortcutTip', { keys: isMac ? '⌘+Enter' : 'Ctrl+Enter' });
    // 便签墙是「新建便签…」，其余是 `/` 模板提示；触屏不显示快捷键尾巴（没有键盘）。
    const placeholderKey = variant === 'sticky' ? 'stickyNewNote' : 'composerSlashHint';
    const textareaPlaceholder = isTouchOnly ? t(placeholderKey) : `${t(placeholderKey)} ${sendShortcutLabel}`;
    const sendLabel = variant === 'sticky' ? t('stickyStick') : t('send');
    // 文本区行数：标准 1–4 行；便签 3 行起；时间线 2 行起；看板 5 行起（要写任务清单/表格）。
    const minRows = variant === 'board' ? 5 : variant === 'sticky' ? 3 : variant === 'timeline' ? 2 : 1;
    const maxRows = variant === 'board' ? 12 : variant === 'sticky' || variant === 'timeline' ? 8 : 4;

    const handleSelectFiles = useCallback((files: File[]) => {
        if (!files.length) return;
        if (files.some((file) => !file.size)) {
            toast(t('cannotSendEmptyFile'));
            return;
        }
        if (files.some((file) => file.size > config.file.limit)) {
            toast(t('fileSizeExceeded', { limit: prettyFileSize(config.file.limit) }));
            return;
        }
        // ⚠️★ **追加，不是替换**（理由见 `mergeSelectedFiles` 的注释）：
        // 手机上「分几次添加」是常态，替换语义会把前几次选的全丢掉。
        const current = useAppStore.getState().send.files;
        useAppStore.setState({ send: { ...useAppStore.getState().send, files: mergeSelectedFiles(current, files) } });
    }, [config.file.limit, t]);

    useImperativeHandle(ref, () => ({
        focus: (type?: string) => {
            if (type === 'file') {
                selectFileRef.current?.click();
                return;
            }
            textareaRef.current?.focus();
        },
        addFiles: (files: File[]) => handleSelectFiles(files),
    }), [handleSelectFiles]);

    // 全局粘贴：有文件时拦下默认行为（否则文件名会被当文本插进输入框）。
    useEffect(() => {
        const onPaste = (event: ClipboardEvent) => {
            if (!event.clipboardData) return;
            const items = Array.from(event.clipboardData.items || []);
            const files = items.filter((item) => item.kind === 'file').map((item) => item.getAsFile()).filter(Boolean) as File[];
            if (!files.length) {
                files.push(...Array.from(event.clipboardData.files || []));
            }
            if (files.length) {
                event.preventDefault();
                handleSelectFiles(files);
            }
        };
        document.addEventListener('paste', onPaste);
        return () => document.removeEventListener('paste', onPaste);
    }, [handleSelectFiles]);

    const onTextareaInput = (event: React.FormEvent<HTMLElement>) => {
        const target = event.target as HTMLTextAreaElement;
        if (!slashMenu) {
            if (!slashMenuShouldOpen(event.nativeEvent, send.text)) return;
            slashElRef.current = target;
            setSlashMenu(true);
            return;
        }
        if (!slashMenuShouldStay(event.nativeEvent, send.text)) {
            setSlashMenu(false);
        }
    };

    const insertSlashTemplate = async (item: SlashTemplate) => {
        const el = slashElRef.current || textareaRef.current;
        const text = send.text || '';
        // ⚠️ 光标位置要在 await **之前**读 —— 要插入的文本可能是动作算出来的（异步）。
        const pos = el && typeof el.selectionStart === 'number' ? el.selectionStart : text.length;
        const head = stripTrailingSlash(text.slice(0, pos));
        const tail = text.slice(pos);
        const insert = await resolveSlashText(item, runActionById);
        // ⚠️★ 必须**同步提交**再设光标：手机端 React 的提交时机可能晚于 rAF，旧的
        // rAF 写法会让光标先设到旧值上、随后被新值覆盖成末尾（桌面端碰巧顺序相反）。
        flushSync(() => {
            useAppStore.setState({ send: { ...useAppStore.getState().send, text: head + insert + tail } });
            setSlashMenu(false);
        });
        // ⚠️ 模板可以指定落点（`item.caret`）—— 代码模板的闭合符在末尾，
        // 光标停在那儿等于插完还得自己左移。没指定就是「插入内容之后」。
        const caret = head.length + (typeof item.caret === 'number' ? item.caret : insert.length);
        pinComposerCaret(el, caret);
    };

    const sendText = async () => {
        const text = useAppStore.getState().send.text;
        if (!text) return;
        await postText({ room: useWebSocketStore.getState().room, text });
        useAppStore.setState({ send: { ...useAppStore.getState().send, text: '' } });
    };

    const sendFiles = async () => {
        const files = useAppStore.getState().send.files;
        if (!files.length) return;
        const chunkSize = config.file.chunk;
        const room = useWebSocketStore.getState().room;
        setUploadedSizes(Array(files.length).fill(0));
        setProgress(true);
        await Promise.all(files.map((file, index) => postFile({
            file,
            room,
            chunkSize,
            onProgress: (bytes) => setUploadedSizes((prev) => prev.map((v, i) => (i === index ? bytes : v))),
        })));
        useAppStore.setState({ send: { ...useAppStore.getState().send, files: [] } });
    };

    const sendAll = async () => {
        try {
            if (useAppStore.getState().send.text) await sendText();
            if (useAppStore.getState().send.files.length) await sendFiles();
            toast(t('sendSuccess'));
            if (useAppStore.getState().fullscreenSendClose) setTextFullscreen(false);
            textareaRef.current?.focus();
        } catch (error) {
            const msg = errorMessage(error);
            toast(msg ? t('sendFailedMsg', { msg }) : t('sendFailed'));
        } finally {
            setProgress(false);
        }
    };

    const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
        if (event.key === 'Escape' && slashMenu) {
            setSlashMenu(false);
            event.stopPropagation();
            return;
        }
        if (event.key === '/') {
            if (slashPendingAt(event.target as HTMLTextAreaElement, send.text)) {
                slashElRef.current = event.target as HTMLTextAreaElement;
                setSlashMenu(true);
            }
        }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            if (!sendDisabled) void sendAll();
        }
    };

    const devices = useAppStore((s) => s.device);
    const deviceStats = useMemo(() => {
        const desktop = devices.filter((d) => d.type === 'desktop').length;
        const mobile = devices.filter((d) => d.type === 'smartphone' || d.type === 'mobile' || d.type === 'tablet').length;
        return { desktop, mobile, other: devices.length - desktop - mobile };
    }, [devices]);

    // 设备没自报名字时的兜底标题（服务端对未声明的名字会 omitempty 掉，所以这条路径真的会走到）。
    const deviceTypeLabel = (type?: string) => {
        if (type === 'desktop') return t('desktopDevice');
        if (type === 'smartphone' || type === 'mobile' || type === 'tablet') return t('mobileDevice');
        return t('otherDevice');
    };

    // 文本区与上传区都关掉：非标准模式把这块位置改成搜索框（不能发的时候，搜索才是主操作）；
    // 标准模式返回 null —— 搜索条由 DefaultMode 自己渲染（`timelineSearch` / 纯预览模式）。
    if (!display.composerText && !display.composerUpload) {
        if (variant === 'default') return null;
        return (
            <TextField
                fullWidth
                size="small"
                value={searchQuery}
                placeholder={t('searchPlaceholder')}
                onChange={(e) => useAppStore.getState().setSearchQuery(e.target.value)}
                slotProps={{ input: { startAdornment: null } }}
            />
        );
    }

    // 限额：**不再常驻在输入框上**。页脚图标行里放一枚「限额」图标（点开看完整说明），
    // 输入文字时在旁边显示**剩余可输入字符**（4096 - 已输入；< 200 警示、负数错误）。
    const limitsEnabled = display.composerText || display.composerUpload;
    const remaining = config.text.limit - send.text.length;
    const showRemaining = display.composerText && send.text.length > 0;
    const remainingColor = remaining < 0 ? 'error.main' : remaining < 200 ? 'warning.main' : 'text.secondary';

    // 主题切换（原来在页脚图标上，现在收进「更多」菜单）
    const toggleTheme = () => {
        // ⚠️ 看**当前实际明暗**（`time` / `prefer` 下 `dark` 本身不是 enable/disable）：
        // 只看 `dark === 'enable'` 会在跟随系统/定时模式里点一下没变化、得再点一下。
        const state = useAppStore.getState();
        useAppStore.setState({ dark: selectUseDark(state) ? 'disable' : 'enable' });
    };

    // 「⋯ 更多」菜单里的项：调色板 / 快捷指令 / 深浅模式（各自跟随个性化开关）。
    const moreItems: Array<{ key: string; icon: string; label: string; onClick: () => void }> = [];
    if (display.composerPalette) {
        moreItems.push({ key: 'palette', icon: 'mdi-palette-swatch', label: t('traditionalColors'), onClick: () => setColorDialog(true) });
    }
    if (display.composerShortcuts) {
        moreItems.push({ key: 'shortcuts', icon: 'mdi-flash', label: t('shortcuts'), onClick: () => setShortcutsDialog(true) });
    }
    if (display.composerTheme) {
        moreItems.push({ key: 'theme', icon: isDark ? 'mdi-white-balance-sunny' : 'mdi-weather-night', label: themeToggleLabel, onClick: toggleTheme });
    }

    return (
        <>
            <Box
                className={`unified-composer unified-composer--${variant}`}
                onDragEnter={(e) => { e.preventDefault(); setDragover(true); }}
                onDragOver={(e) => { e.preventDefault(); setDragover(true); }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragover(false); }}
                onDrop={(e) => {
                    e.preventDefault();
                    setDragover(false);
                    const files = Array.from(e.dataTransfer?.files || []);
                    if (files.length) handleSelectFiles(files);
                }}
                sx={{
                    // ⚠️★ 融入背景：不再是一块白底 + 边框，直接坐在页面底上。
                    //    边框只在**拖拽进来**时出现（那是唯一需要「整块高亮」的时刻）。
                    //    输入框的边框画在**输入行**那一层（把 ➕ 一起包进去，见下）。
                    border: variant === 'default' ? 1 : 0,
                    borderColor: dragover ? 'primary.main' : 'transparent',
                    borderRadius: 4,
                    p: variant === 'default' ? { xs: 0.5, md: 1.5 } : 0,
                    display: 'flex',
                    flexDirection: 'column',
                    bgcolor: 'transparent',
                }}
            >
                {/* ⚠️ 输入区 = **一个容器**（composer card）：上面文本行（➕ + 输入框），下面工具栏行
                    （图标组靠左 + 发送靠右），全部在同一个边框里 —— 不再有框外那一行页脚。 */}
                <Box sx={{ order: 1 }}>
                    {slashMenu && <ComposerSlashMenu items={SLASH_TEMPLATES as SlashTemplate[]} onPick={(item) => void insertSlashTemplate(item)} />}
                    <Box
                        className="unified-composer__field"
                        sx={{
                            position: 'relative',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 0.5,
                            border: 1,
                            borderColor: 'divider',
                            borderRadius: 3,
                            px: 0.5,
                            py: 0.5,
                            // 容器查询：宽的时候六个图标全平铺；窄到放不下才把后三个收进「⋯」。
                            containerType: 'inline-size',
                            '&:focus-within': { borderColor: 'primary.main' },
                        }}
                    >
                        {display.composerText && (
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                {display.composerUpload && (
                                    <Tooltip title={t(mobile ? 'addFilesShort' : 'addFiles', { keys: pasteKey })}>
                                        <IconButton
                                            size="small"
                                            aria-label={t('addFilesShort')}
                                            className="unified-composer__attach"
                                            sx={{ flex: 'none' }}
                                            // ⚠️ 不抢焦点（与页脚按钮同理）
                                            onMouseDown={(e) => e.preventDefault()}
                                            onClick={() => selectFileRef.current?.click()}
                                        >
                                            <MdiIcon name="mdi-plus" size={20} />
                                        </IconButton>
                                    </Tooltip>
                                )}
                                {/* ⚠️★ 「全屏编辑」按钮的定位祖先只能是**输入框这一层**，不能是整个 Box。
                                    `/` 模板菜单（`ComposerSlashMenu`）是普通流式元素，插在输入行**上面** ——
                                    菜单一出现 Box 顶部就变成了菜单，`top: 4` 的按钮于是跑上去跟模板挤成一行
                                    （2026-10-30 用户报的「模板显示时按钮跟模板一行了」）。
                                    锚在这一层之后，菜单显不显示它都贴着输入框右上角。 */}
                                <Box sx={{ position: 'relative', flex: 1, minWidth: 0 }}>
                                    <Tooltip title={t('fullscreenEdit')}>
                                        {/* ⚠️ 按钮自己吃掉 mousedown 的默认行为（不抢输入框焦点） */}
                                        <IconButton
                                            size="small"
                                            aria-label={t('fullscreenEdit')}
                                            sx={{ position: 'absolute', top: 0, right: 0, zIndex: 1 }}
                                            onMouseDown={(e) => e.preventDefault()}
                                            onClick={() => setTextFullscreen(true)}
                                        >
                                            <MdiIcon name="mdi-fullscreen" size={18} />
                                        </IconButton>
                                    </Tooltip>
                                    <TextField
                                        inputRef={textareaRef}
                                        fullWidth
                                        multiline
                                        variant="standard"
                                        InputProps={{ disableUnderline: true }}
                                        minRows={minRows}
                                        maxRows={maxRows}
                                        // 右上角给全屏按钮让位，文字不要压到它下面
                                        sx={{ '& textarea': { pr: 4 } }}
                                        value={send.text}
                                        placeholder={textareaPlaceholder}
                                        onChange={(e) => useAppStore.setState({ send: { ...useAppStore.getState().send, text: e.target.value } })}
                                        onKeyDown={onKeyDown}
                                        onInput={onTextareaInput}
                                        onCompositionEnd={onTextareaInput}
                                    />
                                </Box>
                            </Box>
                        )}

                        {/* 工具栏行（框内）：图标组靠左，发送靠右 */}
                        <Box
                            className="unified-composer__footer"
                            // ⚠️ 这排按钮都**不抢输入框焦点**（不吃 mousedown 默认行为）
                            onMouseDown={(e) => e.preventDefault()}
                            sx={{ display: 'flex', alignItems: 'center', gap: { xs: 0.25, sm: 0.5 }, minHeight: 30 }}
                        >
                            {/* 只有上传、没有文字输入框时：➕ 就落在工具栏最左边 */}
                            {!display.composerText && display.composerUpload && (
                                <Tooltip title={t(mobile ? 'addFilesShort' : 'addFiles', { keys: pasteKey })}>
                                    <IconButton
                                        size="small"
                                        aria-label={t('addFilesShort')}
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={() => selectFileRef.current?.click()}
                                    >
                                        <MdiIcon name="mdi-plus" size={20} />
                                    </IconButton>
                                </Tooltip>
                            )}
                            <Stack className="unified-composer__footer-icons" direction="row" alignItems="center" spacing={{ xs: 0.25, sm: 0.5 }} sx={{ minWidth: 0 }}>
                                {/* 限额：点图标看完整说明（文本上限 / 文件上限），输入文字时在旁边显示剩余字符数。
                                    ⚠️ 放在这排图标的**第一个**（2026-12-26 用户要求）。 */}
                                {limitsEnabled && (
                                    <Tooltip title={t('composerLimitsTitle')}>
                                        <IconButton
                                            size="small"
                                            aria-label={showRemaining ? t('composerCharsLeft', { count: remaining }) : t('composerLimitsTitle')}
                                            onClick={(e) => setLimitsAnchor(e.currentTarget)}
                                            sx={{ gap: 0.25 }}
                                        >
                                            {/* ⚠️ 显示剩余数字时**不显示图标**：空闲是 ⓘ，输入时变成数字，点开都是同一个弹层。 */}
                                            {showRemaining ? (
                                                <Box component="span" sx={{ fontSize: 11, lineHeight: 1, fontVariantNumeric: 'tabular-nums', color: remainingColor }}>
                                                    {remaining}
                                                </Box>
                                            ) : (
                                                <MdiIcon name="mdi-information-outline" size={18} />
                                            )}
                                        </IconButton>
                                    </Tooltip>
                                )}
                                {display.composerDevice && (
                                    <Tooltip title={t('connectedTotal', { count: devices.length })}>
                                        {/* ⚠️ 窄屏只留图标：带数字的「1 / 0 / 0」宽 ~73px，手机上放不下。 */}
                                        {mobile ? (
                                            <IconButton size="small" aria-label={t('connectedTotal', { count: devices.length })} onClick={() => setDeviceDialog(true)}>
                                                <MdiIcon name="mdi-laptop" size={18} />
                                            </IconButton>
                                        ) : (
                                            <Button className="unified-composer__device" size="small" sx={{ color: 'text.secondary' }} startIcon={<MdiIcon name="mdi-laptop" size={16} />} onClick={() => setDeviceDialog(true)}>
                                                {deviceStats.desktop} / {deviceStats.mobile} / {deviceStats.other}
                                            </Button>
                                        )}
                                    </Tooltip>
                                )}
                                {/* ⚠️ 原「赞赏支持」金色闪动图标已换成木鱼（赞赏入口只剩「设置 → 关于」）：
                                    点击敲击 → 特效 + 按需拉一句免费一言；网络不可达时只留敲击特效。 */}
                                {display.composerMuyu && <MuyuButton />}
                                {/* 调色板 / 快捷指令 / 深浅模式：**放得下就平铺**，窄到放不下（容器 < 300px）才收进「⋯」。
                                    ⚠️ 两个方向同一组容器查询：optional 图标在窄时 display none，⋯ 按钮在宽时 display none。 */}
                                {display.composerPalette && (
                                    <Tooltip title={t('traditionalColors')}>
                                        <IconButton size="small" aria-label={t('traditionalColors')} onClick={() => setColorDialog(true)} sx={{ '@container (max-width: 300px)': { display: 'none' } }}>
                                            <MdiIcon name="mdi-palette-swatch" size={18} />
                                        </IconButton>
                                    </Tooltip>
                                )}
                                {display.composerShortcuts && (
                                    <Tooltip title={t('shortcuts')}>
                                        <IconButton size="small" aria-label={t('shortcuts')} onClick={() => setShortcutsDialog(true)} sx={{ '@container (max-width: 300px)': { display: 'none' } }}>
                                            <MdiIcon name="mdi-flash" size={18} />
                                        </IconButton>
                                    </Tooltip>
                                )}
                                {display.composerTheme && (
                                    <Tooltip title={themeToggleLabel}>
                                        <IconButton size="small" aria-label={themeToggleLabel} onClick={toggleTheme} sx={{ '@container (max-width: 300px)': { display: 'none' } }}>
                                            <MdiIcon name={isDark ? 'mdi-white-balance-sunny' : 'mdi-weather-night'} size={18} />
                                        </IconButton>
                                    </Tooltip>
                                )}
                                {moreItems.length > 0 && (
                                    <>
                                        <Tooltip title={t('more')}>
                                            <IconButton
                                                size="small"
                                                aria-label={t('more')}
                                                onClick={(e) => setMoreAnchor(e.currentTarget)}
                                                sx={{ display: 'none', '@container (max-width: 300px)': { display: 'inline-flex' } }}
                                            >
                                                <MdiIcon name="mdi-dots-horizontal" size={18} />
                                            </IconButton>
                                        </Tooltip>
                                        <Menu
                                            anchorEl={moreAnchor}
                                            open={Boolean(moreAnchor)}
                                            onClose={() => setMoreAnchor(null)}
                                            anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
                                            transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                                        >
                                            {moreItems.map((item) => (
                                                <MenuItem key={item.key} onClick={() => { setMoreAnchor(null); item.onClick(); }}>
                                                    <ListItemIcon><MdiIcon name={item.icon} size={18} /></ListItemIcon>
                                                    <ListItemText>{item.label}</ListItemText>
                                                </MenuItem>
                                            ))}
                                        </Menu>
                                    </>
                                )}
                            </Stack>
                            {/* ⚠️ `ml: auto` 把发送推到最右；`whiteSpace: nowrap` + `flex: none` 保证它不被压窄折行 */}
                            {canSend && (
                                <Button
                                    className="unified-composer__send"
                                    variant="contained"
                                    size="small"
                                    disabled={sendDisabled}
                                    onClick={sendAll}
                                    startIcon={<MdiIcon name="mdi-send" size={16} />}
                                    sx={{ whiteSpace: 'nowrap', flex: 'none', ml: 'auto' }}
                                >
                                    {sendLabel}
                                </Button>
                            )}
                        </Box>
                    </Box>
                </Box>

                {/* 已选文件（可删）。原来它挂在上传框下面；上传框删掉之后独立成一行。 */}
                {display.composerUpload && send.files.length > 0 && (
                    <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', pt: 1, order: 3 }}>
                        {send.files.map((file, index) => (
                            <Chip
                                key={`${file.name}-${file.size}-${index}`}
                                size="small"
                                variant="outlined"
                                label={`${file.name} · ${prettyFileSize(file.size)}`}
                                onDelete={() => useAppStore.setState({ send: { ...useAppStore.getState().send, files: send.files.filter((_, i) => i !== index) } })}
                            />
                        ))}
                    </Stack>
                )}

                {progress && (
                    <Box sx={{ pt: 1, order: 4 }}>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'right' }}>
                            {prettyFileSize(Math.min(uploadedSize, fileSize))} / {prettyFileSize(fileSize)} ({Math.round(uploadProgress * 100)}%)
                        </Typography>
                    </Box>
                )}

                <input
                    ref={selectFileRef}
                    type="file"
                    multiple
                    hidden
                    onChange={(e) => {
                        handleSelectFiles(Array.from(e.target.files || []));
                        e.target.value = '';
                    }}
                />
            </Box>

            {/* 全屏输入窗 */}
            {/* ⚠️ 透明度**只做在面板底色**上（文字/按钮不跟着淡），目的是「透过面板看见背后的内容」。
                ⚠️★ `backgroundImage: 'none'` 不能省：暗色主题下 MUI 的 Paper 会叠一层 elevation
                提亮渐变，不关掉的话改 `backgroundColor` 根本看不出来。
                ⚠️ 遮罩（backdrop）跟着同一个比例变淡 —— 只调面板的话，背后仍压着一层 50% 黑，
                「能看清背后」就落空了。 */}
            <Dialog
                open={textFullscreen}
                onClose={() => setTextFullscreen(false)}
                fullWidth
                maxWidth="md"
                slotProps={{
                    paper: {
                        sx: {
                            backgroundColor: `color-mix(in srgb, var(--mui-palette-background-paper) ${fullscreenOpacity}%, transparent)`,
                            backgroundImage: 'none',
                        },
                    },
                    backdrop: {
                        sx: { backgroundColor: `rgba(0, 0, 0, ${0.5 * (fullscreenOpacity / 100)})` },
                    },
                }}
            >
                {/* ⚠️★ 窄屏这一行塞不下 5 个东西（返回 / 标题 / 滑块 / 收起开关 / 发送）——
                    实测 360px 下标题被挤到只剩 **7px**（等于没有标题）。所以让它**换行**：
                    xs 下把滑块 `order` 排到最后并占满一整行，第一行就腾出来给标题了。
                    （`Tooltip` 不产生 DOM 节点，flex 子项仍是那个 `Box`，`order` 因此生效。） */}
                <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <IconButton size="small" onClick={() => setTextFullscreen(false)} aria-label={t('close')}><MdiIcon name="mdi-arrow-left" size={18} /></IconButton>
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t('enterTextToSend')}</span>
                    {/* 透明度滑块：只调面板**底色**（见上面 `slotProps.paper` 的说明）。 */}
                    <Tooltip title={t('fullscreenOpacity')}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: '0 0 auto', width: { xs: '100%', sm: 200 }, order: { xs: 1, sm: 0 } }}>
                            <MdiIcon name="mdi-opacity" size={18} />
                            <Slider
                                size="small"
                                value={fullscreenOpacity}
                                min={FULLSCREEN_OPACITY_MIN}
                                max={FULLSCREEN_OPACITY_MAX}
                                step={5}
                                aria-label={t('fullscreenOpacity')}
                                onChange={(_event, value) => useAppStore.getState().setFullscreenOpacity(value as number)}
                                sx={{ flex: 1 }}
                            />
                            <Typography variant="caption" color="text.secondary" sx={{ width: 34, textAlign: 'right' }}>
                                {fullscreenOpacity}%
                            </Typography>
                        </Box>
                    </Tooltip>
                    <Tooltip title={fullscreenSendClose ? t('fullscreenCloseAfterSendOn') : t('fullscreenCloseAfterSendOff')}>
                        <IconButton size="small" aria-label={t('enterTextToSend')} onClick={() => useAppStore.getState().toggleFullscreenSendClose()}>
                            <MdiIcon name={fullscreenSendClose ? 'mdi-chevron-down-circle' : 'mdi-window-restore'} size={18} />
                        </IconButton>
                    </Tooltip>
                    <Button variant="contained" size="small" disabled={sendDisabled} onClick={sendAll} startIcon={<MdiIcon name="mdi-send" size={16} />}>
                        {t('send')}
                    </Button>
                </DialogTitle>
                <DialogContent>
                    {slashMenu && <ComposerSlashMenu items={SLASH_TEMPLATES as SlashTemplate[]} onPick={(item) => void insertSlashTemplate(item)} />}
                    <TextField
                        fullWidth
                        multiline
                        minRows={12}
                        value={send.text}
                        placeholder={textareaPlaceholder}
                        onChange={(e) => useAppStore.setState({ send: { ...useAppStore.getState().send, text: e.target.value } })}
                        onKeyDown={onKeyDown}
                        onInput={onTextareaInput}
                    />
                </DialogContent>
            </Dialog>

            {/* 设备列表 */}
            <Dialog open={deviceDialog} onClose={() => setDeviceDialog(false)} maxWidth="sm" fullWidth>
                <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <span style={{ flex: 1, minWidth: 0 }}>{t('connectedDevices')}</span>
                    <IconButton size="small" onClick={() => setDeviceDialog(false)} aria-label={t('close')}>
                        <MdiIcon name="mdi-close" size={18} />
                    </IconButton>
                </DialogTitle>
                <DialogContent>
                    {devices.length === 0
                        ? <Typography variant="body2" color="text.secondary">{connected ? t('noDevicesConnected') : t('notConnectedToServer')}</Typography>
                        : (
                            <>
                                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                                    {t('devicesConnected', { count: devices.length, desktop: deviceStats.desktop, mobile: deviceStats.mobile })}
                                </Typography>
                                {devices.map((item) => (
                                    <Typography key={item.id} variant="body2">
                                        {item.name || deviceTypeLabel(item.type)} — {item.os} ({item.browser})
                                    </Typography>
                                ))}
                            </>
                        )}
                </DialogContent>
            </Dialog>

            {/* 限额说明弹层（点页脚那枚「限额」图标打开） */}
            <Popover
                open={Boolean(limitsAnchor)}
                anchorEl={limitsAnchor}
                onClose={() => setLimitsAnchor(null)}
                anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
                transformOrigin={{ vertical: 'bottom', horizontal: 'center' }}
            >
                <Box sx={{ px: 1.5, py: 1.25, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    <Typography variant="subtitle2" sx={{ fontSize: 13 }}>{t('composerLimitsTitle')}</Typography>
                    {display.composerText && (
                        <Typography variant="caption" color="text.secondary">
                            {t('composerTextLimit', { limit: config.text.limit })}
                        </Typography>
                    )}
                    {display.composerUpload && (
                        <Typography variant="caption" color="text.secondary">
                            {t('fileSizeLimit', { limit: prettyFileSize(config.file.limit) })}
                        </Typography>
                    )}
                </Box>
            </Popover>

            <TraditionalColorDialog open={colorDialog} onClose={() => setColorDialog(false)} />
            <ShortcutsDialog open={shortcutsDialog} onClose={() => setShortcutsDialog(false)} />
        </>
    );
});
