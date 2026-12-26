import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, CircularProgress, Dialog, IconButton, Tooltip } from '@mui/material';
import axios from 'axios';
import { useWebSocketStore } from '@/stores/wsStore';
import { toast } from '@/stores/toastStore';
import { useDisplaySettings } from '@/hooks/useDisplaySettings';
import { useMarkdown } from '@/hooks/useMarkdown';
import { useTaskListToggle } from '@/hooks/useTaskListToggle';
import {
    copyTextToClipboard, deviceLabel, errorMessage, filePreviewKind, formatTimestamp, isFileEntry, isImageName, prettyFileSize,
} from '@/lib/util';
import { downloadFile as saveFileToDisk, fileUrl } from '@/services/file-url';
import { openFromVisibleSet } from '@/stores/viewerStore';
import { MarkdownBody } from '@/components/MarkdownBody';
import { LinkifiedText } from '@/components/LinkifiedText';
import { MarkdownToggle } from '@/components/MarkdownToggle';
import { SegmentWords } from '@/components/ui/SegmentWords';
import { ShareLinkButton } from '@/components/ShareLinkButton';
import { MdiIcon } from '@/components/ui/MdiIcon';
import type { ReceivedItem } from '@/stores/appStore';

/**
 * 便签卡片 + 阅读器（「大号便签纸」）—— 从 web-vue3/src/components/sticky/StickyNote.vue 移植。
 *
 * ⚠️ 正文（含任务列表打勾 + 落盘）走共享 hook；复制也用它返回的 `text`。
 * ⚠️ 卡片**本身就渲染 md**（任务列表 / 表格默认就是 md），所以卡片上的复选框也能直接勾。
 * ⚠️ 取文源必须分岔：文本便签在 `meta.content`，**文件的 FileReceive 没有 content 字段**，
 * 正文只能等 `loadPreview` 抓回来的文本。
 * ⚠️★ 配色 / 旋转 / 胶带条 / 悬停动作行 / 阅读器**全部走 CSS 的 `.sticky-note*`**
 *    （styles/components.css），与 Vue 同名同值 —— 别在这里用 MUI 的 `sx` 再描一遍：
 *    两处一定会漂（这次就是这么漂的）。
 * ⚠️ 「文件 / 文本」的判据是 `isFileEntry`，**不是** `type === 'file'` —— 理由见 util.ts。
 * ⚠️★ 判型统一用 `filePreviewKind`（全站唯一实现），**不要**再散着写扩展名正则 ——
 *    Vue 那边在阅读器里又写了一组（还漏了 `.mov`），正是「同一判型多份实现必然漂」的样本。
 */
export function StickyNote({ meta }: { meta: ReceivedItem }) {
    const { t } = useTranslation();
    const display = useDisplaySettings();
    const [expanded, setExpanded] = useState(false);
    const [textPreview, setTextPreview] = useState('');
    const [previewSrc, setPreviewSrc] = useState('');
    const [loadingPreview, setLoadingPreview] = useState(false);

    const isFile = isFileEntry(meta);
    const { text: decodedContent, onMdClick } = useTaskListToggle(meta, () => useWebSocketStore.getState().room);

    const md = useMarkdown(
        () => (isFile ? textPreview : decodedContent),
        () => /\.(md|markdown|mdown|mkd)$/i.test(meta.name || ''),
    );

    // 便签配色与旋转由 id 哈希决定（同一张便签每次都长一样）。
    const colorIndex = useMemo(() => {
        const id = String(meta.id || '');
        let hash = 0;
        for (const ch of id) {
            hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
        }
        return hash % 5;
    }, [meta.id]);
    const rotation = [-1.5, 1.5, -1, 2, -2][colorIndex] ?? 0;

    const expired = Boolean(meta.expire && meta.expire > 0 && Date.now() / 1000 > meta.expire);
    const isExpirable = Boolean(meta.expire && meta.expire > 0);
    const expireLabel = isExpirable
        ? (expired ? t('expired') : t('expiresAt', { time: formatTimestamp(meta.expire as number) }))
        : '';

    const kind = isFile ? filePreviewKind(meta.name) : '';
    // ⚠️★ 过期就不去取字节（与 Vue 的 `canPreview` 一致）：取了必然失败、白弹一个
    // 「文件已过期」的气泡，而阅读器里本来就有一行「已过期」说明。
    const canPreview = Boolean(isFile && kind && !expired);

    const isLink = !isFile && /^https?:\/\/[^\s]+$/i.test(decodedContent.trim());
    // ⚠️ 文件的标签恒为 `FILE`（Vue 也是）—— 别按扩展名换成「图片」，
    //    那是下面 `fileMetaLabel` 的活。
    const noteLabel = isFile ? 'FILE' : isLink ? 'LINK' : 'TEXT';

    // 文件条目的行内图标（emoji，与 Vue 一致）与「大小 · 图片」小字。
    const fileIcon = (() => {
        const name = String(meta.name || '');
        if (!name) return '📄';
        if (isImageName(name)) return '🖼️';
        if (/\.(mp4|webm|ogv|mov)$/i.test(name)) return '🎬';
        if (/\.(mp3|wav|ogg|opus|m4a|flac)$/i.test(name)) return '🎵';
        return '📄';
    })();
    const fileMetaLabel = isImageName(meta.name)
        ? `${prettyFileSize(Number(meta.size || 0))} · ${t('stickyImage')}`
        : prettyFileSize(Number(meta.size || 0));

    const loadPreview = async () => {
        if (!canPreview || loadingPreview) return;
        // ⚠️ 媒体地址本地拼（`services/file-url`）—— 同步、不发请求、不签分享令牌。
        if (kind !== 'text') {
            setPreviewSrc(fileUrl(meta.cache, { room: useWebSocketStore.getState().room }));
            return;
        }
        setLoadingPreview(true);
        try {
            const response = await axios.get(`file/${meta.cache}/${encodeURIComponent(String(meta.name || ''))}`, { responseType: 'text' });
            setTextPreview(typeof response.data === 'string' ? response.data : String(response.data || ''));
        } catch (error) {
            toast(errorMessage(error) || t('fileFetchFailed'));
        } finally {
            setLoadingPreview(false);
        }
    };

    const openReader = () => {
        setExpanded(true);
        if (canPreview && !textPreview && !previewSrc) void loadPreview();
    };

    /**
     * 打开全屏查看器（图片 / 视频 / 音频都是它）。
     *
     * ⚠️★ **必须先关阅读器**（2026-10-26 用户报的「便签里点图片会重叠」）：
     * 阅读器是 MUI `Dialog`（z-index **1300**），而查看器是 1200 —— 那个 1200 是**故意的**
     * （见 `MediaViewer` 抬头：查看器开着时弹出的确认框 / 提示必须还能盖在它上面）。
     * 所以两层同时开着的结果是：黑底的全屏查看器在下面，便签纸盖在上面 —— 看着就是「重叠」。
     * 别的模式都是从列表直接进查看器，只有这里是从一个对话框里进，才会撞上这件事。
     */
    const openFullscreen = () => {
        setExpanded(false);
        openFromVisibleSet(meta);
    };

    const copyText = async () => {
        try {
            await copyTextToClipboard(isFile ? textPreview : decodedContent);
            toast(t('copySuccess'));
        } catch {
            toast(t('copyFailedGeneral'));
        }
    };

    // 下载：地址本地拼，补 `download=true` 走浏览器的保存流程（同步，没有「等令牌」那一拍）。
    const downloadFile = () => {
        if (expired || !meta.cache) return;
        saveFileToDisk(meta.cache, meta.name, useWebSocketStore.getState().room);
    };

    const deleteItem = async () => {
        try {
            await axios.post(`revoke/${meta.id}`, null, { params: new URLSearchParams([['room', useWebSocketStore.getState().room]]) });
            toast(t(isFile ? 'deleteSuccessFile' : 'deleteSuccessText', { name: meta.name }));
        } catch (error) {
            const msg = errorMessage(error);
            toast(msg ? t('deleteFailedMessageMsg', { msg }) : t('deleteFailedMessage'));
        }
    };

    const timestampLabel = [
        meta.timestamp && display.timestamp ? formatTimestamp(meta.timestamp) : '',
        display.device && deviceLabel(meta.senderDevice) ? t('stickyFromDevice', { device: deviceLabel(meta.senderDevice) }) : '',
    ].filter(Boolean).join(' ');
    // 详情弹窗那一行 = 卡片页脚那行 + IP（卡片太小，塞不下 IP）。
    const readerTimeLabel = [
        timestampLabel,
        display.ip && meta.senderIP ? String(meta.senderIP) : '',
    ].filter(Boolean).join(' · ');

    const opLabel = isFile ? (expired ? t('expired') : t('download')) : t('copyText');

    return (
        <>
            <div
                className={`sticky-note sticky-note--c${colorIndex}${expired ? ' sticky-note--expired' : ''}`}
                style={{ '--rt': `${rotation}deg` } as React.CSSProperties}
                role="button"
                tabIndex={0}
                onClick={openReader}
                onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        openReader();
                    }
                }}
            >
                {/* ⚠️★ 过期角标（右上角）。过期是**状态**，要一直看得见 ——
                    不能只靠文件名划掉，也不能靠一闪而过的气泡。
                    悬停时动作行会下移让位（见 CSS 的 `.sticky-note--expired .sticky-note__ops`）。 */}
                {isFile && expired && <span className="sticky-note__expired-badge">{t('expired')}</span>}
                {isFile && (
                    <div className="sticky-note__file">
                        <span className="sticky-note__fic">{fileIcon}</span>
                        <span className="sticky-note__fname" title={String(meta.name || '')}>{meta.name}</span>
                    </div>
                )}
                <div className="sticky-note__label">{noteLabel}</div>
                {isFile ? (
                    <div className="sticky-note__meta">{fileMetaLabel}</div>
                ) : (
                    <div
                        className={`sticky-note__text${isLink ? ' sticky-note__text--link' : ''}${md.html ? ' sticky-note__text--rendered' : ''}`}
                        title={decodedContent}
                        onClick={onMdClick}
                    >
                        {md.mode === 'zh.segment' ? <SegmentWords text={md.copyText} /> : md.html ? <MarkdownBody html={md.html} /> : <LinkifiedText text={decodedContent} />}
                    </div>
                )}
                {timestampLabel && <span className="sticky-note__time">{timestampLabel}</span>}

                {/* 悬停才出现（触摸设备恒显，见 CSS 的 `@media (hover: none)`）。
                    ⚠️ 容器上 `stopPropagation`：卡片整块是「点开阅读器」，
                    不拦的话一点下载/删除就把大视图打开了。 */}
                <span className="sticky-note__ops" onClick={(event) => event.stopPropagation()}>
                    <Tooltip title={opLabel} placement="top">
                        <span>
                            <IconButton
                                size="small"
                                className="sticky-note__op"
                                disabled={isFile && expired}
                                aria-label={opLabel}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    if (isFile) void downloadFile();
                                    else void copyText();
                                }}
                            >
                                <MdiIcon name={isFile ? (expired ? 'mdi-download-off' : 'mdi-download') : 'mdi-content-copy'} size={18} />
                            </IconButton>
                        </span>
                    </Tooltip>
                    <Tooltip title={t('delete')} placement="top">
                        <span>
                            <IconButton
                                size="small"
                                className="sticky-note__op"
                                aria-label={t('delete')}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    void deleteItem();
                                }}
                            >
                                <MdiIcon name="mdi-close" size={18} />
                            </IconButton>
                        </span>
                    </Tooltip>
                </span>
            </div>

            {/* 阅读器 = 「大号便签纸」。⚠️ 外壳仍用 MUI Dialog（背板 / Esc / 焦点陷阱都是它给的），
                但把 Paper 的底色与阴影清掉，让下面这张 `--cN` 色的纸自己说话 ——
                之前是直接拿 MUI 的白色对话框当正文，跟卡片完全不像一家人。 */}
            <Dialog
                open={expanded}
                onClose={() => setExpanded(false)}
                maxWidth={false}
                slotProps={{ paper: { sx: { backgroundColor: 'transparent', backgroundImage: 'none', boxShadow: 'none', maxWidth: 520, width: '100%', m: 2 } } }}
            >
                <div className={`sticky-note__reader sticky-note__reader--c${colorIndex}`}>
                    <div className="sticky-note__reader-head">
                        <div className="sticky-note__label">{noteLabel}</div>
                        {readerTimeLabel && <span className="sticky-note__reader-time">{readerTimeLabel}</span>}
                        <IconButton size="small" className="sticky-note__op" onClick={() => setExpanded(false)} aria-label={t('close')}>
                            <MdiIcon name="mdi-close" size={16} />
                        </IconButton>
                    </div>

                    {isFile ? (
                        <>
                            {/* ⚠️ 文件的名字 / 大小 / 过期**永远**显示。这几行曾经跟着预览一起被藏掉，
                                .md 文件就变成「没有名字、没有大小、没有过期」的一张空对话框。 */}
                            <div className="sticky-note__reader-file">
                                <span className="sticky-note__fic">{fileIcon}</span>
                                <span className="sticky-note__reader-name">{meta.name}</span>
                                <span className="sticky-note__meta">{fileMetaLabel}</span>
                            </div>
                            {isExpirable && (
                                <div className={`sticky-note__reader-expire${expired ? ' sticky-note__reader-expire--past' : ''}`}>
                                    <MdiIcon name="mdi-clock-outline" size={12} />
                                    {expireLabel}
                                </div>
                            )}
                        </>
                    ) : (
                        // ⚠️★ `--md-toggle-gutter` 必须在这里给：阅读器原来漏了这一句，
                        //    于是 CSS 默认值（64px）一直生效 —— 而图标是 3 颗（实测占 122px），
                        //    浮动占位和块级让位都短了一截，最右边那列词会被盖住（2026-12-01 实测 1 个）。
                        <div
                            className="md-preview"
                            onClick={onMdClick}
                            style={{ '--md-toggle-gutter': md.gutter } as React.CSSProperties}
                        >
                            {md.available && <MarkdownToggle mode={md.mode} actions={md.actions} text={md.copyText} onModeChange={md.setMode} />}
                            <div
                                className={`sticky-note__reader-text${isLink ? ' sticky-note__text--link' : ''}${md.available ? ' sticky-note__reader-text--md' : ''}${md.leadsWithBlock ? ' sticky-note__reader-text--block' : ''}${md.html ? ' sticky-note__reader-text--rendered' : ''}`}
                            >
                                {md.mode === 'zh.segment' ? <SegmentWords text={md.copyText} /> : md.html ? <MarkdownBody html={md.html} /> : <LinkifiedText text={decodedContent} />}
                            </div>
                        </div>
                    )}

                    {/* 预览块：过期就整块不渲染（Vue 的 `canPreview` 也含 `!expired`）——
                        否则会留一个「什么都没有」的灰盒子，看着像坏了。 */}
                    {canPreview && (
                        <div className="sticky-note__reader-preview">
                            {/* ⚠️★ 视频**只能**从这里进全屏（2026-10-26 用户报的「视频点了没反应」）：
                                图片可以靠「点图片」进去，视频上那一下点击属于播放/暂停（`controls`），
                                所以给它一个显式的入口。音频也一起给 —— 查看器里是同一套东西。
                                ⚠️ 别把 onClick 挂到 `<video>` 上：那会和它自带的控制条抢点击。 */}
                            {!loadingPreview && kind !== 'text' && (
                                <IconButton
                                    className="sticky-note__reader-zoom"
                                    size="small"
                                    onClick={openFullscreen}
                                    aria-label={t('preview')}
                                    title={t('preview')}
                                >
                                    <MdiIcon name="mdi-arrow-expand" size={16} />
                                </IconButton>
                            )}
                            {loadingPreview ? (
                                <div className="sticky-note__preview-loading">
                                    <CircularProgress size={36} />
                                </div>
                            ) : kind === 'video' ? (
                                <video src={previewSrc} controls preload="metadata" style={{ maxHeight: '60vh', maxWidth: '100%' }} />
                            ) : kind === 'audio' ? (
                                <audio src={previewSrc} controls preload="metadata" style={{ width: '100%' }} />
                            ) : kind === 'text' ? (
                                <div className="md-preview" style={{ '--md-toggle-gutter': md.gutter } as React.CSSProperties}>
                                    {md.available && <MarkdownToggle mode={md.mode} actions={md.actions} text={md.copyText} onModeChange={md.setMode} />}
                                    {md.html ? (
                                        <div className={`sticky-note__preview-scroll${md.available ? ' sticky-note__preview-scroll--md' : ''}${md.leadsWithBlock ? ' sticky-note__preview-scroll--block' : ''}`}>
                                            <MarkdownBody html={md.html} />
                                        </div>
                                    ) : (
                                        <pre className={`sticky-note__preview-text${md.available ? ' sticky-note__preview-text--md' : ''}`}>{textPreview}</pre>
                                    )}
                                </div>
                            ) : (
                                <img
                                    src={previewSrc || String(meta.thumbnail || '')}
                                    alt={meta.name}
                                    onClick={openFullscreen}
                                    style={{ maxHeight: '60vh', maxWidth: '100%', cursor: 'zoom-in' }}
                                />
                            )}
                        </div>
                    )}

                    <div className="sticky-note__reader-actions">
                        {isFile ? (
                            <Button
                                size="small"
                                variant="contained"
                                disabled={expired}
                                startIcon={<MdiIcon name={expired ? 'mdi-download-off' : 'mdi-download'} size={16} />}
                                onClick={downloadFile}
                            >
                                {expired ? t('expired') : t('download')}
                            </Button>
                        ) : (
                            <Button size="small" variant="contained" startIcon={<MdiIcon name="mdi-content-copy" size={16} />} onClick={copyText}>
                                {t('copyText')}
                            </Button>
                        )}
                        {!isFile && <ShareLinkButton meta={meta} iconOnly={false} />}
                        <Button
                            size="small"
                            variant="text"
                            color="error"
                            className="sticky-note__reader-delete"
                            startIcon={<MdiIcon name="mdi-delete-outline" size={16} />}
                            onClick={deleteItem}
                        >
                            {t('delete')}
                        </Button>
                    </div>
                </div>
            </Dialog>
        </>
    );
}
