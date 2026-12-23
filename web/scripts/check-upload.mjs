#!/usr/bin/env node
// cd web && node scripts/check-upload.mjs
// 用真实的 File 和 axios 请求转换，只替换网络层；Node 里不启动页面路由。
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import axios from 'axios';
import { createServer } from 'vite';

const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../', import.meta.url)),
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, watch: null },
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    plugins: [{
        name: 'stub-ws-store',
        load(id) {
            if (id.endsWith('/stores/wsStore.ts')) return 'export const useWebSocketStore = {};';
        },
    }],
});
const { postFile } = await vite.ssrLoadModule('/src/services/upload.ts').finally(() => vite.close());

const file = new File(['abcdefghij'], '测试.bin');
const progress = [];
const options = { file, room: '房间', client: 'web', chunkSize: 4, onProgress: (n) => progress.push(n) };
const requests = [];
axios.defaults.adapter = async (req) => {
    requests.push(req);
    assert.equal(req.params.get('room'), options.room);
    assert.equal(req.params.get('client'), options.client);
    // 每次请求（含整份上传）都必须带超时，不能无限锁住发送按钮。
    assert.ok(req.timeout > 0);
    return { data: { result: { uuid: 'id' } }, status: 200, config: req };
};

// 不发任何 progress 事件：每片应答也应推进进度，尾片不能按整片计数。
await postFile(options);
assert.deepEqual(progress, [4, 8, 10]);
assert.deepEqual(requests.map((r) => r.url), [
    'upload/chunk', 'upload/chunk/id', 'upload/chunk/id', 'upload/chunk/id', 'upload/finish/id',
]);
assert.equal(requests[0].data, file.name);
assert.deepEqual(requests.slice(1, -1).map(({ data }) => {
    assert.ok(data instanceof ArrayBuffer);
    return new TextDecoder().decode(data);
}), ['abcd', 'efgh', 'ij']);
requests[1].onUploadProgress({ loaded: 3 });
assert.deepEqual(progress, [4, 8, 10]);

requests.length = 0;
progress.length = 0;
await postFile({ ...options, chunkSize: 11 });
assert.equal(requests.length, 1);
assert.equal(requests[0].url, 'upload');
assert.equal(requests[0].data.get('file').name, file.name);
assert.deepEqual(progress, [10]);
// 整份上传完成后迟到的进度事件也不能让进度回退。
requests[0].onUploadProgress({ loaded: 3 });
assert.deepEqual(progress, [10]);

// WebKit 的分片必须真的走 Fetch，即使 XHR 完全不回调也能收尾。
Object.defineProperty(navigator, 'vendor', { configurable: true, value: 'Apple Computer, Inc.' });
axios.defaults.baseURL = 'https://clip9.test/';
const parts = [];
axios.defaults.env.fetch = async (request) => {
    const url = new URL(request.url);
    assert.equal(url.pathname, '/upload/chunk/id');
    assert.equal(url.searchParams.get('room'), options.room);
    assert.equal(url.searchParams.get('client'), options.client);
    parts.push(await request.text());
    return new Response('{}');
};
requests.length = 0;
progress.length = 0;
await postFile(options);
assert.deepEqual(parts, ['abcd', 'efgh', 'ij']);
assert.deepEqual(progress, [4, 8, 10]);
assert.deepEqual(requests.map((r) => r.url), ['upload/chunk', 'upload/finish/id']);
delete navigator.vendor;

// 分片是追加写，不能在超时后重试同一片，也不能继续收尾。
const calls = [];
axios.defaults.adapter = async ({ url }) => {
    calls.push(url);
    if (url === 'upload/chunk') return { data: { result: { uuid: 'id' } } };
    throw new Error('timeout');
};
await assert.rejects(postFile({ ...options, chunkSize: file.size }), /timeout/);
assert.deepEqual(calls, ['upload/chunk', 'upload/chunk/id']);
await assert.rejects(postFile({ ...options, chunkSize: 0 }), RangeError);
console.log('✓ 分片上传：分片字节、应答进度、迟到事件、整份上传、失败中止、无效片长');
