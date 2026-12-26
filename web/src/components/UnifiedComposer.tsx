import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { flushSync } from 'react-dom';
import {
    Box, Button, Chip, Dialog, DialogContent, DialogTitle, IconButton, Slider, Stack, TextField, Tooltip, Typography, useMediaQuery,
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

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad|ipod/i.test(navigator.userAgent || '');

/**
 * 标准模式输入区 —— 从 web-vue3/src/components/UnifiedComposer.vue 移植。
 *
 * ⚠️★ 发送那条 POST 的**唯一**定义在 `services/send.ts`（分享桥走的是同一个函数）。
 * ⚠️★ 有文件时**必须**拦下浏览器默认粘贴行为，否则会把文件名当文本插进输入框。
 */
export const UnifiedComposer = forwardRef<UnifiedComposerHandle>(function UnifiedComposer(_props, ref) {
    const { t } = useTranslation();
    const display = useDisplaySettings();
    const send = useAppStore((s) => s.send);
    const config = useAppStore((s) => s.config);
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
    const textareaPlaceholder = `${t('composerSlashHint')} ${sendShortcutLabel}`;

    // ── 空态收起 ────────────────────────────────────────────────────────────
    // 没在输入、没文字、没文件、没在上传 → 整块收成**一条单行**（[➕] 输入框 [发送]），
    // 点一下输入框就展开成完整形态（限额行 / 已选文件 / 页脚图标）。
    // ⚠️★ 判据里**必须有 `focused`**：只看「有没有文字」的话，点了输入框还没打字时
    //    既看不到上限也看不到页脚图标，等于把「展开」这一步藏起来了。
    // ⚠️ 只在 `composerText` 开着时收起 —— 关掉文字输入、只留 ➕ 上传时收成一条只剩 ➕ 的
    //    窄条没有意义。
    const [focused, setFocused] = useState(false);
    const compact = display.composerText && !focused && !send.text && send.files.length === 0 && !progress && !slashMenu;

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

    return (
        <>
            <Box
                className={`unified-composer${compact ? ' is-compact' : ''}`}
                onClick={(e) => {
                    // 收起态整条都是「输入框的一部分」：点空白处也聚焦（点按钮不抢，交给按钮自己）。
                    if (!compact) return;
                    if ((e.target as HTMLElement).closest('button')) return;
                    textareaRef.current?.focus();
                }}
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
                    //    内部的 TextField 自带下划线/边框，所以输入区仍然看得出来在哪。
                    border: 1,
                    borderColor: dragover ? 'primary.main' : 'transparent',
                    borderRadius: 4,
                    // 收起态是**横排**（输入框 + 右侧按钮）且上下各留 4px 就够；展开态才是竖排。
                    p: compact ? 0.5 : { xs: 0.5, md: 1.5 },
                    display: 'flex',
                    flexDirection: compact ? 'row' : 'column',
                    alignItems: compact ? 'center' : 'stretch',
                    gap: compact ? 1 : 0,
                    bgcolor: 'transparent',
                }}
            >
                {display.composerText && (
                    <Box sx={{ order: 1, ...(compact ? { flex: 1, minWidth: 0 } : {}) }}>
                        {slashMenu && <ComposerSlashMenu items={SLASH_TEMPLATES as SlashTemplate[]} onPick={(item) => void insertSlashTemplate(item)} />}
                        {/* 输入行：➕ 在输入框**左边**（与时间流模式同一个排布）。
                            ⚠️ ➕ 在收起态也在 —— 它是**唯一**的上传入口（原来的虚线上传框已删）。 */}
                        <Box sx={{ display: 'flex', alignItems: compact ? 'center' : 'flex-start', gap: 1 }}>
                            {display.composerUpload && (
                                <Tooltip title={t(mobile ? 'addFilesShort' : 'addFiles', { keys: pasteKey })}>
                                    <IconButton
                                        size="small"
                                        aria-label={t('addFilesShort')}
                                        // 与输入框第一行对齐（展开态输入框有 16.5px 上内边距）
                                        sx={{ mt: compact ? 0 : 1.5, flex: 'none' }}
                                        // ⚠️ 不抢焦点：否则先 blur → 收起态把输入框重排 → click 可能落空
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
                                锚在这一层之后，菜单显不显示它都贴着输入框右上角。
                                ⚠️ 收起态**不渲染**它：56px 高的单行里它会压在占位文字上。 */}
                            <Box sx={{ position: 'relative', flex: 1, minWidth: 0 }}>
                                {!compact && (
                                    <Tooltip title={t('fullscreenEdit')}>
                                        {/* ⚠️ 按钮自己吃掉 mousedown 的默认行为（不抢输入框焦点）——
                                            否则点它先 blur → 收起态把这块卸载 → click 落空，全屏窗打不开。 */}
                                        <IconButton
                                            size="small"
                                            aria-label={t('fullscreenEdit')}
                                            sx={{ position: 'absolute', top: 4, right: 4, zIndex: 1 }}
                                            onMouseDown={(e) => e.preventDefault()}
                                            onClick={() => setTextFullscreen(true)}
                                        >
                                            <MdiIcon name="mdi-fullscreen" size={18} />
                                        </IconButton>
                                    </Tooltip>
                                )}
                                <TextField
                                    inputRef={textareaRef}
                                    fullWidth
                                    multiline
                                    minRows={1}
                                    maxRows={compact ? 1 : 4}
                                    value={send.text}
                                    placeholder={textareaPlaceholder}
                                    onChange={(e) => useAppStore.setState({ send: { ...useAppStore.getState().send, text: e.target.value } })}
                                    onKeyDown={onKeyDown}
                                    onInput={onTextareaInput}
                                    onCompositionEnd={onTextareaInput}
                                    onFocus={() => setFocused(true)}
                                    onBlur={() => setFocused(false)}
                                />
                            </Box>
                        </Box>
                    </Box>
                )}

                {/* 只有上传、没有文字输入框时：➕ 单独一行（没有输入框那行可以搭） */}
                {!display.composerText && display.composerUpload && (
                    <Box sx={{ order: 1 }}>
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
                    </Box>
                )}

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

                {/* ⚠️ 页脚是**三列 grid**（对应 Vue 的 `minmax(0,1fr) auto minmax(0,1fr)`）：
                    第 1 列放限额文字（左对齐）、图标组占第 2 列 → 视觉居中、发送按钮占第 3 列 → 右对齐。
                    ⚠️★ 第 3 列下限是 `max-content`（不是 0）：发送按钮被压窄时会把「发送」两字
                    折成两行（实测 64×54，页脚撑到 63px）。固定成内容宽之后按钮不再变形，
                    第 1 列拿剩下的空间，桌面端两列仍相等（图标依旧居中）。 */}
                {/* ⚠️★ 页脚必须显式 `order: 5`。上面那几块用了 `order` 1/2/3 排顺序，
                    而**没写 order 的元素默认是 0** —— 于是页脚会被排到它们**前面**（跑到输入区顶部）。
                    凡是同容器里有元素用了 order，其余元素都要显式给值。 */}
                <Box
                    className="unified-composer__footer"
                    // ⚠️ 页脚里所有按钮都**不抢输入框焦点**（不吃 mousedown 默认行为）：
                    //    点了按钮先 blur → 收起态把这排按钮卸载 → click 落空，等于点了没反应。
                    onMouseDown={(e) => e.preventDefault()}
                    sx={{
                        order: 5,
                        ...(compact
                            ? {
                                // 收起态：跟输入框同一行，只留发送按钮，没有分隔线也没有上边距。
                                display: 'flex',
                                alignItems: 'center',
                                gap: 0.5,
                                flexShrink: 0,
                            }
                            : {
                                display: 'grid',
                                gridTemplateColumns: 'minmax(0, 1fr) auto minmax(max-content, 1fr)',
                                alignItems: 'center',
                                gap: { xs: 1, sm: 1.5 },
                                pt: 1,
                                borderTop: 1,
                                borderColor: 'divider',
                                mt: 1,
                            }),
                    }}
                >
                    {/* 限额信息（原先是输入框下方单独一条 37px 的横线行，现并进图标这一行）。
                        ⚠️ 窄屏只留「文本 2/4096」—— 文件上限只在选文件时才有意义（超了会 toast），
                        而手机上一行放不下两段；宽度实在不够时省略号截断，不撑破布局。 */}
                    {!compact && display.composerText && display.composerUpload && (
                        <Box
                            className="unified-composer__limits"
                            sx={{ gridColumn: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12, lineHeight: 1.2, color: 'text.secondary' }}
                        >
                            {send.text.length > 0 && (
                                <>
                                    {t('composerTextLimit', { current: send.text.length, limit: config.text.limit })}
                                    <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}> · </Box>
                                </>
                            )}
                            <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                                {t('fileSizeLimit', { limit: prettyFileSize(config.file.limit) })}
                            </Box>
                        </Box>
                    )}
                    {/* 收起态只留发送按钮（➕ 已经挪到输入框左边那一行）。 */}
                    {!compact && (
                    <Stack className="unified-composer__footer-icons" direction="row" alignItems="center" justifyContent="center" spacing={{ xs: 0.25, sm: 0.5 }} sx={{ gridColumn: 2, minWidth: 0 }}>
                    {display.composerDevice && (
                        <Tooltip title={t('connectedTotal', { count: devices.length })}>
                            {/* ⚠️ 窄屏只留图标：带数字的「1 / 0 / 0」宽 ~73px，手机上放不下
                                （还要给限额文字和发送按钮让位）。点开仍是同一个设备列表弹窗。 */}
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
                    {display.composerPalette && (
                        <Tooltip title={t('traditionalColors')}>
                            <IconButton size="small" aria-label={t('traditionalColors')} onClick={() => setColorDialog(true)}>
                                <MdiIcon name="mdi-palette-swatch" size={18} />
                            </IconButton>
                        </Tooltip>
                    )}
                    {display.composerShortcuts && (
                        <Tooltip title={t('shortcuts')}>
                            <IconButton size="small" aria-label={t('shortcuts')} onClick={() => setShortcutsDialog(true)}>
                                <MdiIcon name="mdi-flash" size={18} />
                            </IconButton>
                        </Tooltip>
                    )}
                    {display.composerTheme && (
                        <Tooltip title={themeToggleLabel}>
                            <IconButton
                                size="small"
                                aria-label={themeToggleLabel}
                                onClick={() => {
                                    // ⚠️ 看**当前实际明暗**（`time` / `prefer` 下 `dark` 本身不是 enable/disable）：
                                    // 只看 `dark === 'enable'` 会在跟随系统/定时模式里点一下没变化、得再点一下。
                                    const state = useAppStore.getState();
                                    useAppStore.setState({ dark: selectUseDark(state) ? 'disable' : 'enable' });
                                }}
                            >
                                {/* 主流语义：图标画「点下去会切到哪种模式」——浅色时是月亮，深色时是太阳。 */}
                                <MdiIcon name={isDark ? 'mdi-white-balance-sunny' : 'mdi-weather-night'} size={18} />
                            </IconButton>
                        </Tooltip>
                    )}
                    </Stack>
                    )}
                    {/* ⚠️ 发送按钮必须是**页脚 grid 的直接子项**（第 3 列、右对齐）——
                        之前它被写在了上面那个居中图标 Stack 的**内部**，于是 `gridColumn` 完全失效，
                        它被当成 flex 子项挤在图标排末尾（实测 centerPct 从 94% 变成 ~70%）。
                        Vue 版实测：图标组 centerPct=50（正中）、发送按钮 centerPct=94（最右）。 */}
                    {canSend && (
                        <Button
                            className="unified-composer__send"
                            variant="contained"
                            size="small"
                            disabled={sendDisabled}
                            onClick={sendAll}
                            startIcon={<MdiIcon name="mdi-send" size={16} />}
                            // ⚠️ `whiteSpace: nowrap` 不能省：窄屏被压窄时「发送」会折成两行（按钮变高、页脚跟着变高）。
                            sx={{ whiteSpace: 'nowrap', ...(compact ? {} : { gridColumn: 3, justifySelf: 'end' }) }}
                        >
                            {t('send')}
                        </Button>
                    )}
                </Box>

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

            <TraditionalColorDialog open={colorDialog} onClose={() => setColorDialog(false)} />
            <ShortcutsDialog open={shortcutsDialog} onClose={() => setShortcutsDialog(false)} />
        </>
    );
});
