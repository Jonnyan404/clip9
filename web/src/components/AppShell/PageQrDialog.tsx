import { useMemo, useState } from 'react';
import { Box, Button, ButtonGroup, Dialog, DialogContent, DialogTitle, IconButton, Tooltip, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import axios from 'axios';
import { router } from '@/router';
import { copyTextToClipboard } from '@/lib/util';
import { useAppStore } from '@/stores/appStore';
import { useWebSocketStore } from '@/stores/wsStore';
import { toast } from '@/stores/toastStore';
import { MdiIcon } from '@/components/ui/MdiIcon';

/**
 * 页面二维码 —— 对应 web-vue3/src/App.vue 里的 `pageQrDialogVisible`。
 * 两种模式：**当前页**（连同当前房间）与**最新内容**（`content/latest`）。
 */
export function PageQrDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const { t } = useTranslation();
    const room = useWebSocketStore((s) => s.room);
    const [mode, setMode] = useState<'page' | 'latest'>('page');

    const currentPageUrl = useMemo(() => {
        // ⚠️★ 从**当前地址的 query** 起手，只覆盖 `room`。
        //    原来是从零新建一个只带 room 的 query —— 于是 `?mode=timeline` 被丢掉，
        //    扫码的人拿到的是**他自己**上次的模式，不是页面上这个。
        const params = new URLSearchParams(router.state.location.search);
        if (room) {
            params.set('room', room);
        } else {
            params.delete('room');
        }
        const search = params.toString();
        return new URL(`${router.state.location.pathname}${search ? `?${search}` : ''}`, window.location.origin).toString();
    }, [room, router.state.location.search]);

    const latestContentUrl = useMemo(() => {
        const roomQuery = room ? `?room=${encodeURIComponent(room)}` : '';
        const normalized = `content/latest${roomQuery}`.replace(/^\/+/, '');
        const baseURL = axios.defaults.baseURL || '';
        if (baseURL) {
            return new URL(normalized, `${baseURL.replace(/\/+$/, '')}/`).toString();
        }
        const prefix = useAppStore.getState().config?.server?.prefix || '';
        return new URL(`${prefix}/${normalized}`, `${window.location.origin}/`).toString();
    }, [room]);

    const url = mode === 'latest' ? latestContentUrl : currentPageUrl;

    // 弹窗标题显示的是**房间名**（不再是「扫码访问」）：手机上顶栏那颗 chip 空间不够时
    // 只显示延迟数字（见 `PageToolbar`），点进来得能看见自己在哪个房间。
    const roomName = room || t('publicRoom');

    const copyRoomName = async () => {
        try {
            await copyTextToClipboard(roomName);
            toast(t('copySuccess'));
        } catch {
            toast(t('copyFailedGeneral'));
        }
    };

    const copyUrl = async () => {
        try {
            await copyTextToClipboard(url);
            toast(t('copySuccess'));
        } catch {
            toast(t('copyFailedGeneral'));
        }
    };

    return (
        <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
            {/* ⚠️ 标题**居中**：两侧各留 28px（关闭按钮那一格宽），中间那格才是真正居中的 ——
                左边不放占位的话，房间名会被右边的关闭按钮挤偏半个按钮宽。 */}
            <DialogTitle sx={{ display: 'grid', gridTemplateColumns: '28px minmax(0, 1fr) 28px', alignItems: 'center', gap: 0.5 }}>
                <span />
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5, minWidth: 0 }}>
                    {/* 左边补一个和复制按钮等宽的占位：居中的是**房间名**本身，
                        不是「房间名 + 复制按钮」这一组（否则名字会被按钮往左顶半个按钮宽）。 */}
                    <span style={{ width: 26, flex: 'none' }} />
                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{roomName}</span>
                    <Tooltip title={t('copyRoomName')}>
                        <IconButton size="small" aria-label={t('copyRoomName')} onClick={copyRoomName} sx={{ flex: 'none', p: 0.5, width: 26, height: 26 }}>
                            <MdiIcon name="mdi-content-paste" size={16} />
                        </IconButton>
                    </Tooltip>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <IconButton size="small" onClick={onClose} aria-label={t('close')}>
                        <MdiIcon name="mdi-close" size={18} />
                    </IconButton>
                </Box>
            </DialogTitle>
            <DialogContent sx={{ textAlign: 'center', pb: 3 }}>
                <ButtonGroup size="small" sx={{ mb: 2 }}>
                    <Button variant={mode === 'page' ? 'contained' : 'outlined'} onClick={() => setMode('page')}>
                        {t('currentShare')}
                    </Button>
                    <Button variant={mode === 'latest' ? 'contained' : 'outlined'} onClick={() => setMode('latest')}>
                        {t('latestShare')}
                    </Button>
                </ButtonGroup>
                <div>
                    <QRCodeSVG value={url} size={200} level="H" />
                </div>
                <Typography
                    variant="caption"
                    onClick={copyUrl}
                    sx={{ mt: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5, cursor: 'pointer', wordBreak: 'break-all' }}
                    title={t('copyLink')}
                >
                    <span>{url}</span>
                    <MdiIcon name="mdi-content-paste" size={16} />
                </Typography>
            </DialogContent>
        </Dialog>
    );
}
