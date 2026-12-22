// 截图只有一份真源：`docs/shots/*.png`（README 与落地页也引用它们）。
// VitePress 的 `public/` 需要文件真的在这个目录里才会原样拷进产物，
// 所以每次 dev/build 前从这里拷过去，避免仓库里出现第二份会漂的截图。
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '../../docs/shots');
const dest = resolve(here, '../public/shots');

if (!existsSync(src)) {
  console.error(`✗ 找不到截图源目录：${src}`);
  process.exit(1);
}

mkdirSync(dest, { recursive: true });
const pngs = readdirSync(src).filter((name) => name.endsWith('.png'));
if (pngs.length === 0) {
  console.error(`✗ ${src} 里没有 PNG 截图 —— README 的图片链接会断`);
  process.exit(1);
}
for (const name of pngs) {
  copyFileSync(join(src, name), join(dest, name));
}
console.log(`✓ 已同步 ${pngs.length} 张截图到 site/public/shots`);
