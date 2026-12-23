import axios from 'axios';
import { getClientId } from '@/lib/util';
import { writeParams } from './http';

interface PostFileOptions {
    file: File;
    room: string;
    client?: string;
    chunkSize: number;
    onProgress: (bytes: number) => void;
}

// 每次请求独立计时（整份上传、分片初始化、追加、收尾），避免某一步没有响应时一直锁住发送按钮。
const CHUNK_TIMEOUT_MS = 5 * 60 * 1000;

/** 标准和便签输入区共用。不同文件可以并发，同一文件的分片只能顺序追加。 */
export async function postFile({ file, room, client = getClientId(), chunkSize, onProgress }: PostFileOptions) {
    if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) {
        throw new RangeError('Invalid upload chunk size');
    }
    // 进度只许前进：迟到的 onUploadProgress 事件不能把已完成的字节数拉回去。
    let reported = 0;
    const report = (bytes: number) => {
        if (bytes <= reported) return;
        reported = bytes;
        onProgress(bytes);
    };
    if (file.size < chunkSize) {
        const formData = new FormData();
        formData.set('file', file);
        await axios.postForm('upload', formData, {
            params: writeParams(room, client),
            timeout: CHUNK_TIMEOUT_MS,
            onUploadProgress: ({ loaded }) => report(Math.min(loaded, file.size)),
        });
        report(file.size);
        return;
    }

    const init = await axios.post('upload/chunk', file.name, {
        headers: { 'Content-Type': 'text/plain' },
        params: writeParams(room, client),
        timeout: CHUNK_TIMEOUT_MS,
    });
    const uuid = init.data?.result?.uuid;
    if (typeof uuid !== 'string' || !uuid) throw new Error('Missing upload UUID');

    // WebKit 上分片已落盘、XHR 已收到 200，却可能一直停在 LOADING。
    // 只切换分片的传输方式，仍由 axios 处理房间鉴权、超时和错误。
    const useFetch = navigator.vendor === 'Apple Computer, Inc.';
    for (let start = 0; start < file.size; start += chunkSize) {
        const end = Math.min(start + chunkSize, file.size);
        // 每次只读当前分片，避免直接发送依赖原文件的 Blob 切片。
        const bytes = await file.slice(start, end).arrayBuffer();
        if (bytes.byteLength !== end - start) throw new Error('Incomplete file read');
        // 服务端按到达顺序追加，超时后重发同一片可能写入两次。
        await axios.post(`upload/chunk/${uuid}`, bytes, {
            headers: { 'Content-Type': 'application/octet-stream' },
            params: writeParams(room, client),
            timeout: CHUNK_TIMEOUT_MS,
            adapter: useFetch ? 'fetch' : undefined,
            onUploadProgress: useFetch ? undefined : ({ loaded }) => report(Math.min(start + loaded, end)),
        });
        // Fetch 不依赖上传事件；收到响应就能确定这一片已写完。
        report(end);
    }
    await axios.post(`upload/finish/${uuid}`, null, {
        params: writeParams(room, client),
        timeout: CHUNK_TIMEOUT_MS,
    });
}
