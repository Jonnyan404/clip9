#!/usr/bin/env node
// `release.yml` ↔ `openwrt.yml` / `android.yml` 之间那几条**跨文件约定**的静态门禁。
//
// ⚠️ 为什么要有它：这两个工作流**本机跑不起来**（要 GitHub 的 runner、Android SDK、
// Docker 里的 apk-tools），而它们与 `release.yml` 之间靠一堆**字符串**连着 ——
// artifact 名字、glob 前缀、矩阵条目数。断了的症状是：
//
//   · 上游 `upload-artifact` 改了名 → 下游 `download-artifact` 取不到 →
//     `action-gh-release` 的 `files` 匹配空是**静默的**，于是「成功地什么都没做」；
//   · `openwrt.yml` 的矩阵改了条目数 → `release.yml` 里那句 `[ "$n_ipk" = 7 ]` 红，
//     但那是**发布时才红**，而且看不出是「那边加了架构」；
//   · 两个可复用工作流的 `release` job 少了 `workflow_dispatch` 那道判断 →
//     被 release.yml 调用时**也会**去覆盖上传，两个 job 同时动一个 Release；
//   · `abiFilters` 里列着某个 ABI，而 `rust-toolchain.toml` 里没有对应 target →
//     那个 `.so` **静默不编**，最后由 APK 在设备上 `System.loadLibrary` 炸。
//   · 调可复用工作流时少写 `secrets:` / `secrets: inherit` → 被调文件里那些
//     `secrets.X` 全是**空串**，而它自己会报「secret 没设」（其实设了）；
//     ⚠️ 手动 dispatch 却是好的（那时它读得到仓库 secret）→ 症状像「只有 release 坏」。
//   · `openwrt/scripts/build.sh` 让几个 target 共用 `target/` → 宿主构建脚本跨镜像复用，
//     第二个 target 起报 `GLIBC_2.28 not found`（cross#724），报的却是某个依赖的名字。
//
// ⚠️★ 这些字符串**没有编译器看着**，也没有测试运行器 —— 与
// `tools/android-contract-smoke.mjs` / `share-bridge-smoke.mjs` 同一类。
//
// ⚠️ 解析用的是**正则**（仓库里没有 YAML 解析器，也不想为它加一个依赖）。
// 所以每个提取函数在「读不全 / 读不懂」时**返回 null 并让判据红**，而不是少解析几条
// 然后报一个「集合一致」—— 那会把真正的原因盖掉。每处都写了它是怎么判「读全了」的。
//
// 用法：
//   node tools/workflows-smoke.mjs
//   node tools/workflows-smoke.mjs --root <别的仓库根>    # 变异验证用

import { readFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

const argv = process.argv.slice(2);
let ROOT = resolve(HERE, '..');
const rootFlag = argv.indexOf('--root');
if (rootFlag >= 0) {
  if (!argv[rootFlag + 1]) {
    console.error('✗ --root 后面要跟一个路径');
    process.exit(2);
  }
  ROOT = resolve(argv[rootFlag + 1]);
}

const failures = [];
const fail = (label, detail) => failures.push({ label, detail });
/** 通过的判据条数。⚠️ 由 `ok()` 自己数 —— 别在报告里写死一个数字（写了就会变成假话）。 */
let okCount = 0;
const ok = (label) => {
  okCount += 1;
  console.log(`✓ ${label}`);
};

const read = (rel) => {
  const path = join(ROOT, rel);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
};

const RELEASE = '.github/workflows/release.yml';
const OPENWRT = '.github/workflows/openwrt.yml';
const ANDROID = '.github/workflows/android.yml';

// ── 提取 ─────────────────────────────────────────────────────────────────────

/**
 * 取某个 job 的 YAML 片段。
 * ⚠️ 只认**顶层 job 缩进**（两格）的开头，并用 `(?=^  \S)` 卡住结尾 ——
 * 不然会一路吃到下一个 job，甚至吃到别的文件里去（那类正则已经坑过一次）。
 * 读不到就返回 null（让判据红，不是静默）。
 */
function jobBlock(text, name) {
  const re = new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^ {2}\\S|(?![\\s\\S]))`, 'm');
  const m = re.exec(text);
  if (!m) return null;
  const body = m[1];
  if (!body.trim()) return null;
  return body;
}

/** 某个 job 里 `needs:` 后面的 job 名（支持 `needs: [a, b]` 与多行 `- a`）。 */
function jobNeeds(text, name) {
  const body = jobBlock(text, name);
  if (body === null) return null;
  const inline = /^ {4}needs: \[([^\]]*)\]/m.exec(body);
  if (inline) {
    return inline[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const blockForm = /^ {4}needs:\n((?: {6}- \S+\n?)+)/m.exec(body);
  if (blockForm) {
    return [...blockForm[1].matchAll(/- (\S+)/g)].map((m) => m[1]);
  }
  // ⚠️★ **标量形式**（`needs: info`）也要认。仓库里 `openwrt` / `android` / 以及四个打包
  //    job 都是这么写的，而这里以前只认数组 → 它们被读成「没有 needs」，
  //    偏偏「没有 needs」是**合法**返回值（顶层 job 就是这样）—— 于是任何
  //    `needs.includes('info')` 的判据都判不出「他忘了加」。
  const scalar = /^ {4}needs: (\S+)\s*$/m.exec(body);
  if (scalar) return [scalar[1]];
  return []; // 没有 needs 是合法的（顶层 job）
}

/**
 * 取 `<key>:` 后面那个列表的**条目数**。
 * ⚠️ 两种写法都认：行内 `key: [a, b]`、以及块状（下一行起缩进更深的 `- …`）。
 * ⚠️★ 块状那条只数**列表项那一级缩进**上的 `- `（`base` 由第一条 `- ` 定），
 *    更深一层的不算 —— 因为条目可以是**多键映射**：
 *
 *        include:
 *          - arch: x86_64        ← 这一条要数
 *            pkg_arch: x86_64    ← 这是同一条的第二个键，缩进更深，不能数、也不能就此 break
 *
 *    2026-09-28 第一版在第二个键上 `break`，于是 8 格的矩阵被读成 1 格。
 * ⚠️ 见到「缩进 <= key 那一行」就停 —— 靠这个保证没吃到 key 之外的东西。
 * 读不懂（块里第一条不是 `- `）返回 null，让判据红。
 */
function listLen(text, key) {
  const re = new RegExp(`^( *)${key}: *(.*)$`, 'm');
  const m = re.exec(text);
  if (!m) return null;
  const indent = m[1].length;
  const rest = m[2].trim();
  if (rest.startsWith('[') && rest.endsWith(']')) {
    const inner = rest.slice(1, -1).trim();
    return inner ? inner.split(',').length : 0;
  }
  if (rest !== '') return null; // `key: 某个标量` —— 这里期望的是列表
  const lines = text.slice(m.index + m[0].length).split('\n').slice(1);
  let base = null; // 列表项 `- ` 的缩进（由第一条定）
  let n = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const ind = line.length - line.trimStart().length;
    if (ind <= indent) break; // 回到 key 那一层 → 列表结束
    const isItem = /^- /.test(line.trimStart());
    if (base === null) {
      if (!isItem) return null; // 块状列表的第一行不是条目 → 读不懂
      base = ind;
    }
    if (ind === base && isItem) n += 1;
  }
  return base === null ? 0 : n;
}

/**
 * 一个 job 片段里**每个** `upload-artifact` 步骤的 `name:`（即 artifact 名）。
 * ⚠️ 返回 `null` = 读不全（这个 job 里一个 upload 步骤都没有、或某个步骤没有 `with: name:`）——
 *    调用方拿它报红，**不能**当成「这个 job 不上传」：那正是要拦的那种情况。
 * ⚠️ `name:` 允许是**动态**的（`openwrt-pkg-ipk-${{ matrix.arch }}`）——照原样返回。
 *    那不是「读不准」：那个矩阵变量本就该在。要比的是 `${{` 之前那截字面量。
 * ⚠️★ 步骤 `- ` 的缩进**由 `steps:` 那一行推**（`+2`），不写死也不「见到 `- ` 就算」。
 *    2026-09-28 第一版就是「见到 `- ` 就算」，于是 `matrix` 的列表项（缩进 10 的
 *    `- aarch64`）也被当成一步，而它那一段一路吞到 job 末尾、把 `steps:` 与两个 `uses:`
 *    全吃进去 —— 于是 `openwrt-binaries`（**下载**那一步的 name）被当成了上传的 artifact 名。
 *    症状是「资产里混进一个不该出现的名字」，看不出是解析错。
 * ⚠️ `- uses: …` 与 `- name: …\n  uses: …` 两种写法都认（都从 `- ` 那一行起算）。
 */
function uploadNames(body) {
  if (body === null) return null;
  const steps = /^([ \t]*)steps:[ \t]*$/m.exec(body);
  if (!steps) return null; // 没有 `steps:` —— 不是普通 job 的形状，读不懂
  const indent = steps[1].length + 2; // 步骤 `- ` 的缩进 = `steps:` 的缩进 + 2
  const out = [];
  const stop = new RegExp(`^ {${indent}}- `);
  for (const m of body.matchAll(/^( *)- /gm)) {
    if (m[1].length !== indent) continue; // matrix 的列表项、run 里的缩进，都不是步骤
    const lines = body.slice(m.index + m[0].length).split('\n');
    const seg = [m[0] + lines[0]];
    for (const line of lines.slice(1)) {
      if (stop.test(line)) break;
      seg.push(line);
    }
    const step = seg.join('\n');
    if (!/uses: actions\/upload-artifact@v\d+/.test(step)) continue;
    // `with:` 之后那一行的 `name:` 才是 artifact 名（step 自己那个 `name:` 在 `with:` 之前）。
    const withAt = step.search(/^[ \t]+with:[ \t]*$/m);
    if (withAt < 0) return null;
    const name = /^[ \t]+name: (.+)$/m.exec(step.slice(withAt));
    if (!name) return null;
    out.push(name[1].trim());
  }
  return out.length ? out : null;
}

/** `openwrt-pkg-ipk-${{ matrix.arch }}` → `openwrt-pkg-ipk-`（`${{` 之前那截字面量）。 */
const literalHead = (s) => s.split('${{')[0];

/**
 * `release.yml` 里所有调**本仓库**可复用工作流的 job。
 * 返回 `[{ job, file, secrets }]`；`secrets` = `'inherit' | 'map' | 'other' | 'none'`。
 * `file` 是相对仓库根的路径（如 `.github/workflows/android.yml`），方便直接 `read()`。
 * ⚠️ `'other'` = `secrets:` 后面跟着读不懂的东西（行内 flow mapping 之类）——
 *    调用方拿它报红，**不**当成「没传」也**不**当成「传了」。
 * ⚠️ 只认**顶层 job 缩进**（两格）的 `uses:`（四格），与 `jobBlock` 同一套假设。
 */
function localWorkflowCalls(text) {
  if (text === null) return null;
  const out = [];
  for (const m of text.matchAll(/^ {2}([A-Za-z0-9_-]+):[ \t]*$/gm)) {
    const job = m[1];
    const body = jobBlock(text, job);
    if (body === null) continue;
    const use = /^ {4}uses: \.\/\.github\/workflows\/(\S+)[ \t]*$/m.exec(body);
    if (!use) continue;
    const sec = /^ {4}secrets:(.*)$/m.exec(body);
    let secrets = 'none';
    if (sec) {
      const rest = sec[1].trim();
      if (rest === 'inherit') secrets = 'inherit';
      else if (rest === '') secrets = 'map';
      else secrets = 'other';
    }
    out.push({ job, file: `.github/workflows/${use[1]}`, secrets });
  }
  return out;
}

/** 某个 job 里第一个 `download-artifact` 的 `pattern:` 或 `name:`。 */
function downloadSelector(body) {
  if (body === null) return null;
  const m = /uses: actions\/download-artifact@v\d+/.exec(body);
  if (!m) return null;
  const seg = body.slice(m.index, m.index + 900);
  const pat = /^\s+pattern: (.+)$/m.exec(seg);
  if (pat) return { kind: 'pattern', value: pat[1].trim() };
  const name = /^\s+name: (.+)$/m.exec(seg);
  if (name) return { kind: 'name', value: name[1].trim() };
  return null;
}

/**
 * 一个 job 里**所有** `download-artifact` 的选择器。
 *
 * ⚠️★ 2026-10-13 起 `release.yml` 的 `publish` 有**两个**（cli 与 web），`downloadSelector`
 * 只回第一个 —— 拿它判「取的集合对不对」会漏掉后面那个。判据 1b 用这个。
 *
 * ⚠️ 每段**切到下一个 `download-artifact` 为止**（不是固定 900 字符）：否则前一个没有
 * `pattern:` 时，那 900 字符的窗口会捞到**后一个**的 `pattern:`，判据对着错的字符串下结论。
 */
function downloadSelectors(body) {
  if (body === null) return [];
  const marks = [...body.matchAll(/uses: actions\/download-artifact@v\d+/g)].map((m) => m.index);
  return marks.map((start, i) => {
    const end = i + 1 < marks.length ? marks[i + 1] : Math.min(start + 900, body.length);
    const seg = body.slice(start, end);
    const pat = /^\s+pattern: (.+)$/m.exec(seg);
    if (pat) return { kind: 'pattern', value: pat[1].trim() };
    const name = /^\s+name: (.+)$/m.exec(seg);
    if (name) return { kind: 'name', value: name[1].trim() };
    return null;
  });
}

// ── 读四个文件 ───────────────────────────────────────────────────────────────

const release = read(RELEASE);
const openwrt = read(OPENWRT);
const android = read(ANDROID);
const gradle = read('android/app/build.gradle.kts');
const syncJs = read('tools/sync-android-jni-libs.mjs');
const buildSh = read('openwrt/scripts/build.sh');
const toolchain = read('rust/rust-toolchain.toml');
const pkgIpk = read('openwrt/scripts/package-openwrt.sh');
const pkgApk = read('openwrt/scripts/package-openwrt-apk.sh');

// ── 判据 1：release.yml 取的东西，两个可复用工作流真的传了 ─────────────────
//
// ⚠️ 断一处的症状：`action-gh-release` 的 `files` 匹配空是**静默**的（「成功地什么都没做」）。
{
  const label = 'release.yml 的 artifact 名字/前缀 ↔ 两个工作流 upload 的 name';
  const pw = release === null ? null : jobBlock(release, 'publish-openwrt');
  const pa = release === null ? null : jobBlock(release, 'publish-android');
  const owUp = openwrt === null ? null : uploadNames(jobBlock(openwrt, 'binaries'));
  // ipk / apk / luci 三个 job 的 upload 名字都要看
  const owAll = ['ipk', 'apk', 'luci'].map((j) => uploadNames(openwrt === null ? null : jobBlock(openwrt, j)));
  const anUp = android === null ? null : uploadNames(jobBlock(android, 'apk'));
  const selW = downloadSelector(pw);
  const selA = downloadSelector(pa);

  const problems = [];
  // ⚠️ `owUp` 也要算进「读全了」：它读不出来的话下面那条「中间产物不该被当资产」的判据
  //    会因为集合为空而**静默通过** —— 那正是「假保护」。
  if (!owAll.every((x) => x) || !owUp || !anUp || !selW || !selA) {
    problems.push('读不全（某个 job / upload-artifact / download-artifact 没解析出来）');
  } else {
    // ⚠️ `openwrt-binaries` 是**中间产物**（给 ipk/apk 两个 job 用的裸二进制），
    //    它**不该**被 release.yml 当资产取走 —— 这条也一起判。
    const intermediate = owUp;
    const assets = owAll.flat();
    if (selW.kind !== 'pattern' || !selW.value.endsWith('*')) {
      problems.push(`release.yml 的 publish-openwrt 应该是 pattern 且以 * 结尾，实际 ${JSON.stringify(selW)}`);
    } else {
      const prefix = selW.value.slice(0, -1);
      // ⚠️ 动态名字（带 `${{ matrix.* }}`）只比**可确定的那截字面量**：后面那截由矩阵决定。
      //    这里判的是「前缀对不对」—— artifact 名字断掉时的症状正是它。
      for (const n of assets) {
        const head = literalHead(n);
        if (!head.startsWith(prefix)) {
          problems.push(`${OPENWRT} 里有个 upload name 是 ${n}，它可确定的那截 ${JSON.stringify(head)} 不以 ${prefix} 开头`);
        }
      }
      for (const n of intermediate) {
        if (literalHead(n).startsWith(prefix)) {
          problems.push(`${OPENWRT} 的中间产物 ${n} 也会被 ${selW.value} 取走（它不该当资产发出去）`);
        }
      }
    }
    if (selA.kind !== 'name') {
      problems.push(`release.yml 的 publish-android 应该按 name 取，实际 ${JSON.stringify(selA)}`);
    } else if (!anUp.includes(selA.value)) {
      problems.push(`release.yml 按 name=${selA.value} 取，而 ${ANDROID} 传的是 ${JSON.stringify(anUp)}`);
    }
  }

  if (problems.length) fail(label, problems.join('\n    '));
  else ok(label);
}

// ── 判据 1b：`publish` 取的范围**只有 cli 与 web**（中间产物不许混进去）────────
//
// ⚠️★ 2026-09-29 加的。它判的是一件**真发生过**的事：v0.1.0-beta3 那个 Release 里躺着
//    7 个 `clip9-server-<版本>-<架构>` —— 那是 OpenWrt 的**裸二进制**，只是给 ipk / apk
//    两个 job 用的中间产物。原因：`publish` 的 `download-artifact` 原来**不带 `pattern`**，
//    会把整次运行里**所有** artifact 都拖下来，而那一刻 openwrt 的 `binaries` job 恰好
//    已经跑完了（**时序问题** —— 换个顺序可能就不出现，这正是它难查的地方）。
//    ⚠️★ 它的症状是「**没有症状**」：多出来的资产要等有人去翻 Release 页面才看得到。
//    ⚠️ 所以这里不只判「有没有 pattern」，还判那个 pattern **确实把中间产物排除在外**。
//
// ⚠️★ 2026-10-13 起 `publish` 有**两个** `download-artifact`（cli 与 web），所以这里判的是
//    **那个集合必须恰好是 `{clip9-cli-*, clip9-web-*}`**：少一个（有人删了 web 那步）会红，
//    多一个（有人把 pattern 放宽了）也会红 —— 两个方向都得有牙。
{
  const label =
    'release.yml 的 publish 恰好取 cli + web（不带 pattern 会拖中间产物；带上 desktop 会让更新 404）';
  const problems = [];
  const pub = release === null ? null : jobBlock(release, 'publish');
  const sels = downloadSelectors(pub);
  // ⚠️ 尾部通配去掉，剩下的前缀才是「可能匹配到谁」的那个东西（见下面 desktop 那段）。
  const globBase = (v) => (v.endsWith('*') ? v.slice(0, -1) : v);
  const WANT = ['clip9-cli-', 'clip9-web-'];
  if (pub === null) {
    problems.push('读不到 release.yml 的 publish job');
  } else if (sels.length === 0) {
    problems.push('publish 里的 download-artifact 一个都没解析出来（改名了？删了？）');
  } else {
    for (const sel of sels) {
      if (sel === null || sel.kind !== 'pattern') {
        problems.push(
          `publish 里有一个 download-artifact 是 ${JSON.stringify(sel)} —— 不带 pattern 会把整次运行的` +
            '**所有** artifact 都拖下来（含 `openwrt-binaries` 那种中间产物）。应当写 `clip9-*`。',
        );
        continue;
      }
      // ⚠️ 中间产物（`openwrt-binaries` / `openwrt-pkg-*` / `android-apk`）都不以 `clip9-` 开头。
      for (const bad of ['openwrt', 'android']) {
        if (sel.value.includes(bad)) {
          problems.push(`publish 的 pattern ${JSON.stringify(sel.value)} 会连 ${bad} 的 artifact 一起取走`);
        }
      }
      if (!sel.value.startsWith('clip9-')) {
        problems.push(`publish 的 pattern 是 ${JSON.stringify(sel.value)}，应当以 \`clip9-\` 开头`);
      }
      // ⚠️★ 2026-10-07 起**不许碰桌面端**：桌面端的资产已经由 tauri-action 在建 Release 时传好，
      //    而 `latest.json` 里每一格的 `url` 用的是**资产 id**（`releases/assets/<id>`）。
      //    这里再传一次同名文件的话，`action-gh-release` 会**先删后换** —— 新 id、旧地址全 404。
      //    ⚠️ 这条错**没有任何症状**：Release 页面一切正常，只有用户的「检查更新」拿到 404。
      //
      // ⚠️★ 判「它会不会匹配到桌面端」**不能搜 `desktop` 这个词**：`clip9-*` 是**前缀通配**，
      //    文本里一个 `desktop` 都没有，却把 `clip9-desktop-*` 全匹配进来了 ——
      //    第一版就是这么写的，变异验证（把 pattern 改回 `clip9-*`）**没抓住**（判据没牙）。
      //    正确判法：把尾部通配去掉，看剩下的前缀**只可能**匹配哪一类。
      if (globBase(sel.value).startsWith('clip9-desktop')) {
        problems.push(
          `publish 的 pattern ${JSON.stringify(sel.value)} 会把桌面端的 artifact 也取走 —— ` +
            '那些资产会被**重传**（同名先删后换、换掉资产 id），而 `latest.json` 里的 url 正是按 id ' +
            '写的 → 所有平台的「检查更新」404，页面看不出异常。',
        );
      }
    }
    const bases = sels
      .filter((s) => s && s.kind === 'pattern')
      .map((s) => globBase(s.value))
      .sort();
    if (bases.join(',') !== [...WANT].sort().join(',')) {
      problems.push(
        `publish 取的类别是 ${JSON.stringify(bases)}，应当**恰好**是 ${JSON.stringify([...WANT].sort())} —— ` +
          '少一个 = 有资产没发出去（例如 web 那一步被删了）；多一个 = 有人把 pattern 放宽了' +
          '（中间产物会跟着上去）。⚠️ 要改这个集合就**故意**改这一行，别绕过它。',
      );
    }
  }
  if (problems.length) fail(label, problems.join('\n    '));
  else ok(`${label} —— ${sels.map((s) => s.value).join(' + ')}`);
}

// ── 判据 1c：OpenWrt 包名**前缀**三处一致 ──────────────────────────────────
//
// ⚠️★ 2026-09-29 加的（包名从 `clip9-server-openwrt-*` 改成 `clip9-openwrt-*` 的那一次）。
//    同一个文件名在**三个文件**里各写了一份字面量：
//      ① `openwrt/scripts/package-openwrt{,-apk}.sh` 的 `IPK_NAME=` / `APK_NAME=`
//      ② `openwrt.yml` 里 upload 的 `path:`
//      ③ `release.yml` 的 `publish-openwrt` 里那两句 `find … -name`
//    ⚠️ 只改一处**不会静默**，但会**红在很晚的地方**：①② 不一致 → openwrt 那个 job 报
//    `if-no-files-found: error`（还算早）；②③ 不一致 → 一路跑到 `publish-openwrt`，
//    报的是「`ipk` 有 0 个」—— 而真正的错在另一个文件里。
//    ⚠️ 判的是**前缀**（第一个 `$` 之前那截）：版本号 / 架构那一段由变量拼，不该比。
//
// ⚠️★ 2026-10-20 起有**两个变体**（`ui` 带界面 / `noui` 不带），所以每种格式各有**两个**
//    包名。判据跟着改成「逐个名字查」：
//      · 打包脚本里必须**两个都有**（只加一个 = 另一个变体没产物，而 `publish` 会照常成功）；
//      · 每个名字都要在 `openwrt.yml` 的 `path:` 里有一条 glob；
//      · 每个名字都要在 `release.yml` 的 `publish-openwrt` 里有一条 `find -name` + 一个计数。
//    ⚠️ 别退回「只比第一个」：那样 noui 那套断了完全没人发现（前缀不同、`find` 不会误伤）。
{
  const label = 'OpenWrt 包名前缀：打包脚本 ↔ openwrt.yml 的 path ↔ release.yml 的 find';
  const problems = [];
  /** 从 `IPK_NAME="…"` / `APK_NAME="…"` 里取**所有**字面前缀（第一个 `$` 之前那截）。 */
  const heads = (text, re, what) => {
    const found = [...(text ?? '').matchAll(re)].map((m) => {
      const i = m[1].indexOf('$');
      return i < 0 ? m[1] : m[1].slice(0, i);
    });
    if (!found.length) {
      problems.push(`读不到 ${what}`);
      return [];
    }
    return found;
  };
  const ipkPrefixes = heads(pkgIpk, /IPK_NAME="([^"]+)"/g, 'package-openwrt.sh 的 IPK_NAME');
  const apkPrefixes = heads(pkgApk, /APK_NAME="([^"]+)"/g, 'package-openwrt-apk.sh 的 APK_NAME');
  // ⚠️ 两个变体各一个：少一个就说明有人只给一个变体改了名（另一个在下游会「找不到文件」）。
  for (const [what, list] of [['ipk', ipkPrefixes], ['apk', apkPrefixes]]) {
    if (list.length !== 2) {
      problems.push(
        `${what}：打包脚本里读到 ${list.length} 个包名前缀（期望 2 —— ui 与 noui 各一个）：` +
          list.map((x) => JSON.stringify(x)).join(' / '),
      );
    } else if (new Set(list).size !== list.length) {
      // ⚠️★ 两个变体**同名** = 后打的包把先打的**覆盖**掉（同一个目录、同一个文件名），
      //    而 workflow 里看着「两行都跑了、都成功了」。判的是**不同**，不只是个数。
      problems.push(
        `${what}：两个变体的包名前缀相同（${JSON.stringify(list[0])}）—— ` +
          '后打的那一个会直接覆盖前一个，而日志里两行都是成功的',
      );
    }
  }
  const owIpk = openwrt === null ? null : jobBlock(openwrt, 'ipk');
  const owApk = openwrt === null ? null : jobBlock(openwrt, 'apk');
  const pw = release === null ? null : jobBlock(release, 'publish-openwrt');
  if (owIpk === null || owApk === null || pw === null) {
    problems.push('读不到 openwrt.yml 的 ipk / apk job 或 release.yml 的 publish-openwrt');
  } else {
    // ⚠️ 只在**各自的 job 块**里找：luci 那个 job 也有一句 `openwrt/build/clip9-luci-…`。
    // ⚠️ 用**集合**而不是第一个匹配：两个变体各有一条 glob / 一条 find。
    const globIpk = new Set([...owIpk.matchAll(/openwrt\/build\/([^*"\s]+)\*\.ipk/g)].map((m) => m[1]));
    const globApk = new Set([...owApk.matchAll(/openwrt\/build\/([^*"\s]+)\*\.apk/g)].map((m) => m[1]));
    const findIpk = new Set([...pw.matchAll(/-name '([^*']+)\*\.ipk'/g)].map((m) => m[1]));
    const findApk = new Set([...pw.matchAll(/-name '([^*']+)\*\.apk'/g)].map((m) => m[1]));
    const seen = [];
    for (const [what, list, globs, finds] of [
      ['ipk', ipkPrefixes, globIpk, findIpk],
      ['apk', apkPrefixes, globApk, findApk],
    ]) {
      for (const prefix of list) {
        if (!globs.has(prefix)) {
          problems.push(`${what}：openwrt.yml 的 path: 里没有 ${JSON.stringify(prefix)}*.ipk/.apk 这条 glob`);
          continue;
        }
        if (!finds.has(prefix)) {
          problems.push(
            `${what}：release.yml 的 publish-openwrt 里没有 \`find … -name ${JSON.stringify(prefix)}*\` —— ` +
              '那一批包发不出去也不会有人发现',
          );
          continue;
        }
        seen.push(`${what}=${prefix}`);
      }
    }
    if (!problems.length) ok(`${label} —— ${seen.join(' · ')}`);
  }
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 1d：产物名里的 `v<版本>`（Jonny 2026-09-29：「要么都带版本号要么都不」）──
//
// ⚠️★ 2026-09-29 加的。这是全仓库一条规矩：`v<版本>` **紧跟在 `clip9-<东西>` 之后**
//    （细则写在 `release.yml` 的文件头）。cli / desktop 那四格原来**没有版本号** ——
//    因为 `linux` / `macos` / `windows` / `desktop` 当时**都没有 `needs: info`**，
//    手上根本没有 tag。（⚠️ 没有 needs 的 job 里写 `needs.info.outputs.tag` 不会报错，
//    它**渲染成空串** —— 产物名会变成 `clip9-cli--linux-x86_64` 那种样子。）
//    所以这里一次判两件事：① 四个 job 都 `needs: info`；② 它们确实拿它拼名字。
//    ⚠️ 漏掉的症状**只在发布时**才出现：`assets` 那份期望清单（同源，也是拿 tag 拼的）
//       会对不上，报的是「缺 clip9-cli-…」—— 而真正的错在另一个 job 里。
{
  const label = '四个打包 job 都拿 info 的 tag 拼产物名（少了 needs，tag 会渲染成空串）';
  const problems = [];
  if (release === null) {
    problems.push('读不到 release.yml');
  } else {
    for (const job of ['linux', 'macos', 'windows', 'desktop']) {
      const body = jobBlock(release, job);
      if (body === null) {
        problems.push(`读不到 ${job} job`);
        continue;
      }
      const needs = jobNeeds(release, job);
      if (!needs.includes('info')) {
        problems.push(`${job} 的 needs 里没有 info（读到的是 ${JSON.stringify(needs)}）`);
      }
      if (!body.includes('needs.info.outputs.tag')) {
        problems.push(`${job} 里没有拿 needs.info.outputs.tag 拼产物名`);
      }
    }
    // ⚠️ `assets` 那份期望清单必须**同源**：它也按 `needs.info.outputs.tag` 拼。
    //    两边各自写死一个版本号的话，只会在发布时对不上。
    const assets = jobBlock(release, 'assets');
    if (assets === null) {
      problems.push('读不到 assets job');
    } else {
      if (!jobNeeds(release, 'assets').includes('info')) {
        problems.push('assets 的 needs 里没有 info —— 它的期望清单是拿 tag 拼的，会渲染成空串');
      }
      if (!assets.includes('needs.info.outputs.tag')) {
        problems.push('assets 的期望清单没有拿 needs.info.outputs.tag 拼（它必须与打包处同源）');
      }
    }
  }
  if (problems.length) fail(label, problems.join('\n    '));
  else ok(`${label} —— linux/macos/windows/desktop + assets`);
}

// ── 判据 1e：Release 正文从 CHANGELOG 自动抽（`release-notes` job）────────────
//
// ⚠️★ 2026-09-29 加的（Jonny：「以后发版 release 会是中文介绍吗」）。判四件事：
//    ① `release-notes` job 存在，且 `needs` 里**有 publish** —— 那是「排在发布之后」的
//       **全部**依据（GitHub 里顺序就是 needs，没有第二个机制）；
//    ② 它调的确实是 `tools/release-notes.mjs`；
//    ③ 它**真把正文写上去**（`gh release edit … --notes-file`）；
//    ④ 反向：`release.yml` 里**没有**任何 `body` / `body_path` —— 有的话就与③打架，
//       而谁赢取决于 job 谁后跑（**没有症状的那类错**）。
{
  const label =
    'release-notes：正文从 CHANGELOG 抽（needs 里有 publish、没人另设 body、tag 里找不到能退回默认分支）';
  const problems = [];
  if (release === null) {
    problems.push('读不到 release.yml');
  } else {
    const body = jobBlock(release, 'release-notes');
    if (body === null) {
      problems.push('没有 release-notes job —— Release 正文会退回「建的时候手贴」');
    } else {
      const needs = jobNeeds(release, 'release-notes');
      if (!needs.includes('publish')) {
        problems.push(
          `release-notes 的 needs 里没有 publish（读到的是 ${JSON.stringify(needs)}）—— ` +
            '那它可能在资产传上去之前就跑',
        );
      }
      if (!body.includes('tools/release-notes.mjs')) {
        problems.push('release-notes 里没有调 tools/release-notes.mjs');
      }
      if (!/gh release edit[^\n]*--notes-file/.test(body)) {
        problems.push('release-notes 里没有 `gh release edit … --notes-file`（那样正文写不上去）');
      }
      // ⑤ 兜底（2026-09-30 加，`v0.1.1-beta2` 那次的教训）：tag 的提交里找不到时，要能
      //    **退回默认分支**再抽一次 —— 忘了「先提交、再打 tag」的那一版，正文靠它才
      //    补得上（tag 已经指出去，不该为一段说明去挪）。删掉它 = 回到「正文一直空着」。
      if (!body.includes('--changelog')) {
        problems.push(
          'release-notes 没有退回默认分支的兜底（`--changelog`）—— 忘了先写说明的那一版，正文就再也补不上了',
        );
      }
      // ⑥ 开头那个早提示（`notes-precheck`）：**只提示**。它不许进 `publish` 的 needs
      //    （那是「文档没写完就不发资产」，这里拒过），也不许被悄悄删掉。
      const pubNeeds = jobNeeds(release, 'publish') ?? [];
      if (pubNeeds.includes('notes-precheck')) {
        problems.push('notes-precheck 挂进了 publish 的 needs —— 它只能提示，不能挡住资产发布');
      }
      const pre = jobBlock(release, 'notes-precheck');
      if (pre === null) {
        problems.push('没有 notes-precheck job —— 说明漏写时，要等十几分钟后才看得出来');
      } else if (!pre.includes('::warning::')) {
        problems.push('notes-precheck 里没有 `::warning::` —— 那它就不会出声了');
      }
    }
    // ④ 反向。⚠️ 只认**键**（`body:` / `body_path:`），不认散文里出现「body」几个字母。
    // ⚠️★ 这里**不能**写成 `^\s+body(_path)?:\s*$` —— 那样只认「空值的 body:」，
    //    而真写正文时后面当然跟着内容（`body: 这次…` / `body: |`），于是**变异验证里
    //    这条判据漏掉了**（第一次就是这么写的，N5 没打红才发现的）。
    const bodyKey = /^ +body(_path)?:/m.exec(release);
    if (bodyKey) {
      problems.push(
        `release.yml 里有 ${JSON.stringify(bodyKey[0].trim())} —— 它与 release-notes 都在写正文，` +
          '谁赢取决于 job 谁后跑（没有症状）。要么删掉它，要么删掉 release-notes。',
      );
    }
  }
  if (problems.length) fail(label, problems.join('\n    '));
  else ok(`${label} —— needs: [info, publish]`);
}

// ── 判据 1f：抽正文那个脚本自己的行为（夹具，四种情形）──────────────────────
//
// ⚠️★ 2026-09-29 加的。`tools/release-notes.mjs` 是**纯的**（读文件 → 打 stdout），
//    所以这里能直接拿夹具喂它 —— 一条真跑得起来的判据，比「检查这个文件存在」强得多。
//    ⚠️★ 夹具里预发布那一条**故意排在正式版上面**：那是「前缀陷阱」最容易露头的排法
//    （`v0.1.0` 的正则要是少了尾巴那个否定断言，就会先命中 `## v0.1.0-beta1`，
//    抽出来的是 beta 的说明 —— 而它在页面上看着**完全正常**）。
//    ⚠️ 另外三种是**必须红**的：版本不存在、那一段是占位、那一段只有标题没有正文。
//    只判「正常情形抽得对」的话，一个永远返回空的脚本也能过。
{
  const label = 'tools/release-notes.mjs：抽对那一段；缺席 / 占位 / 空正文 / 没有下载表 都要报错';
  const problems = [];
  const script = join(ROOT, 'tools/release-notes.mjs');
  if (!existsSync(script)) {
    problems.push('没有 tools/release-notes.mjs');
  } else {
    // ⚠️ 夹具放临时目录，不进仓库（与其它判据的夹具同一个地方）。
    const dir = join(tmpdir(), 'clip9-release-notes-fixture');
    mkdirSync(dir, { recursive: true });

    const write = (name, lines) => {
      const path = join(dir, name);
      writeFileSync(path, lines.join('\n'));
      return path;
    };
    const run = (tag, file) =>
      spawnSync(process.execPath, [script, '--tag', tag, '--changelog', file], {
        encoding: 'utf8',
      });

    const main = write('CHANGELOG.md', [
      '# 更新日志',
      '',
      '## v0.1.0-beta1 · 2026-09-28',
      '',
      '这条是 beta1 的正文，抽 v0.1.0 时**不该**拿到它。',
      '',
      '## v0.1.0 · 2026-09-29',
      '',
      '### 这一版有什么',
      '',
      '就是这一版要说的话。',
      '',
      // ⚠️★ 「### 下载哪个」那张表**不能省**（2026-10-21 起 `release-notes.mjs` 强制它）：
      //    省掉的话，下面那条「抽 v0.1.0 应当成功」会红在一条与它无关的判据上 ——
      //    而那看起来像「抽正文坏了」，其实只是夹具过时了。
      '### 下载哪个',
      '',
      '| 我要装在哪 | 下哪个 |',
      '| --- | --- |',
      '| 服务端 | `clip9-cli-v0.1.0-x86_64-unknown-linux-gnu.tar.gz` |',
      '',
      '## v0.0.9 · 2026-09-27',
      '',
      '再往前那一版的正文。',
      '',
    ]);

    const good = run('v0.1.0', main);
    if (good.status !== 0) {
      problems.push(`抽 v0.1.0 应当成功，却 exit=${good.status}：${good.stderr.trim()}`);
    } else {
      const out = good.stdout;
      if (!out.includes('就是这一版要说的话')) problems.push('v0.1.0 那段正文没抽出来');
      if (out.includes('beta1 的正文')) {
        problems.push('把 `## v0.1.0-beta1` 那段当成 v0.1.0 抽出来了（标题正则少了尾巴的否定断言）');
      }
      if (out.includes('再往前那一版的正文')) problems.push('抽过头了：把下一条 `## ` 之后的正文也带上了');
      if (/^##\s/m.test(out)) problems.push('输出里带上了 `## ` 标题行（应当去掉）');
    }

    // ⚠️ 配对的反面。⚠️ 同时判 stdout：失败时**一个字都不该**打出来 —— 否则
    //    `> notes.md` 会把正文覆盖成那个空/残的东西。
    const missing = run('v0.3.0', main);
    if (missing.status === 0) problems.push('抽一个**不存在**的版本居然成功了（应当报错）');
    if (missing.stdout.trim() !== '') problems.push('失败时往 stdout 写了东西');

    const ph = write('PLACEHOLDER.md', ['## v0.4.0 · 2026-10-01', '', '（变动留空 —— 还没写。）', '']);
    if (run('v0.4.0', ph).status === 0) problems.push('抽到**占位**（「变动留空」）居然成功了');

    const empty = write('EMPTY.md', ['## v0.5.0 · 2026-10-02', '', '## v0.4.0 · 2026-10-01', '']);
    if (run('v0.5.0', empty).status === 0) {
      problems.push('抽到**只有标题、没有正文**的一条居然成功了');
    }

    // ⚠️★ 2026-10-21 加：正文写了、但**没有「### 下载哪个」**的一段必须红。
    //    这一条是上面那条「v0.1.0 应当成功」的反面 —— 少了它，把那段检查删掉
    //    也不会有任何东西变红（v0.1.4 / v0.1.5 / v0.1.6 就是这么连漏三版的）。
    const noTable = write('NOTABLE.md', [
      '## v0.6.0 · 2026-10-03',
      '',
      '### 这一版有什么',
      '',
      '正文写了，但没有下载表。',
      '',
    ]);
    if (run('v0.6.0', noTable).status === 0) {
      problems.push('抽到**没有「### 下载哪个」**的一段居然成功了（Release 上就没有「该下哪个」）');
    }
  }
  if (problems.length) fail(label, problems.join('\n    '));
  else ok(label);
}

// ── 判据 2：矩阵条目数 ↔ release.yml 里写死的期望个数 ──────────────────────
//
// ⚠️★ 这条判的是**两边一致**，判据里**不自己存一份数字**（存一份就是又一处会漂的地方）：
//    左边从 `openwrt.yml` 的矩阵数出来，右边从 `release.yml` 的 shell 里数出来。
{
  const label = 'openwrt.yml 的矩阵条目数 ↔ release.yml 里那句 [ "$n_ipk" = N ]';
  const problems = [];
  if (openwrt === null || release === null) problems.push('读不到文件');
  else {
    const ipkBody = jobBlock(openwrt, 'ipk');
    const apkBody = jobBlock(openwrt, 'apk');
    const luciBody = jobBlock(openwrt, 'luci');
    const pw = jobBlock(release, 'publish-openwrt');
    if (ipkBody === null || apkBody === null || luciBody === null || pw === null) {
      problems.push('openwrt.yml 的 ipk / apk / luci 或 release.yml 的 publish-openwrt 读不到');
    } else {
      // ⚠️★ 两格现在**都是 `include:`**（2026-10-02）：ipk 那一格原来只有 `arch:`（二进制名），
      //    改成了 `arch` + `pkg_arch` 两字段之后只能写成 `include:` —— 与 apk 那格同形。
      //    ⚠️ 这条判据要跟着读**同一个写法**，否则会报「矩阵读不出来」（改动当天真报了）。
      const ipkN = listLen(ipkBody, 'include');
      const apkN = listLen(apkBody, 'include');
      // ⚠️ LuCI 那两个包写在 upload 的 `path: |` **块标量**里（一行一个路径，**不带** `- `）——
      //    第一版按 `- ` 找，于是数出 0 条。
      const luciPaths = luciBody.match(/^[ \t]+openwrt\/build\/\S+$/gm) || [];
      const expect = {};
      for (const m of pw.matchAll(/\[ "\$n_(ipk|apk|luci)" = (\d+) \]/g)) expect[m[1]] = Number(m[2]);
      if (ipkN === null || apkN === null) {
        problems.push('openwrt.yml 的 ipk(arch) / apk(include) 两个矩阵读不出来');
      } else if (!('ipk' in expect) || !('apk' in expect) || !('luci' in expect)) {
        problems.push('release.yml 里那三句个数判据读不出来（被改写过了？）');
      } else if (luciPaths.length === 0) {
        problems.push('release.yml 的 luci 的 upload path 一条都没读出来（被改写过了？）');
      } else {
        if (ipkN !== expect.ipk) problems.push(`ipk 矩阵 ${ipkN} 格，release.yml 期望 ${expect.ipk}`);
        if (apkN !== expect.apk) problems.push(`apk 矩阵 ${apkN} 格，release.yml 期望 ${expect.apk}`);
        if (luciPaths.length !== expect.luci) {
          problems.push(`luci 的 upload path ${luciPaths.length} 条，release.yml 期望 ${expect.luci}`);
        }
      }
    }
  }
  if (problems.length) fail(label, problems.join('\n    '));
  else ok(label);
}

// ── 判据 2b：android 的包数 = `splits.abi.include` 的 ABI 数 + 1（合并包）────
//
// ⚠️ 这条的两半各在一处：`release.yml` 的 `publish-android` 里写死了**期望个数**，
//    而实际会出几个包由 `android/app/build.gradle.kts` 的 `splits.abi.include` +
//    `isUniversalApk` 决定。⚠️ 期望个数**不在这里存一份**（存了就是又一处会漂的地方）：
//    从 gradle 那处清单数出来，加一。
// ⚠️ 断了的症状：ABI 多一个 / 少一个时，那边只会在**发版那一刻**红（或者更糟 ——
//    `-gt 0` 那种写法下**根本不红**，少一个包也照发）。
{
  const label = 'android 的包数 ↔ release.yml 里那句 [ "$n" = N ]';
  const problems = [];
  const pa = release === null ? null : jobBlock(release, 'publish-android');
  let abis = null;
  if (pa === null || gradle === null) {
    problems.push('读不到 release.yml 的 publish-android 或 android/app/build.gradle.kts');
  } else {
    const code = gradle.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const filters = /splits\s*\{[\s\S]*?\babi\s*\{[\s\S]*?\binclude\(([^)]*)\)/.exec(code);
    abis = filters ? [...filters[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : null;
    // ⚠️ 只看 `publish-android` 这个 job 块里的那一句 —— `publish-openwrt` 里也有同形状的
    //    判据（`[ "$n_ipk" = 7 ]` 那些），变量名不同，但别把范围放大到整个文件。
    const want = /\[ "\$n" = (\d+) \]/.exec(pa);
    if (!abis || !abis.length) problems.push('读不到 gradle 的 splits.abi.include');
    else if (!want) problems.push('读不到 publish-android 里那句 `[ "$n" = N ]`（被改写过了？）');
    else if (Number(want[1]) !== abis.length + 1) {
      problems.push(
        `ABI 有 ${abis.length} 个（${abis.join('/')}），加上合并包应当期望 ${abis.length + 1} 个，` +
          `而 release.yml 的 publish-android 写的是 ${want[1]}`,
      );
    }
  }
  if (problems.length) fail(label, problems.join('\n    '));
  else ok(`${label} —— ${abis.length} 个 ABI + 1 个合并包 = ${abis.length + 1}`);
}

// ── 判据 3：`assets` **不能** needs openwrt / android ─────────────────────
//
// ⚠️★ 这是**刻意**的：`assets` 是 `publish` 的前置，把它俩加进 needs 之后，
//    缺一个签名 secret 就会让整次发布停在 `assets` —— cli / desktop 也发不出去。
//    「顺手加进去看起来更整齐」，所以要有东西拦着。
{
  const label = 'assets 的 needs 里没有 openwrt / android（它们只排在 publish 之后）';
  const needs = release === null ? null : jobNeeds(release, 'assets');
  if (needs === null) fail(label, `读不到 ${RELEASE} 的 assets 的 needs`);
  else {
    const bad = needs.filter((n) => n === 'openwrt' || n === 'android');
    if (bad.length) {
      fail(label, `assets 的 needs 里有 ${bad.join('、')} —— 它们红了会把 publish 一起卡住`);
    } else if (!needs.includes('linux') || !needs.includes('desktop')) {
      // 对照：needs 读成了空数组也不能算过（那说明解析坏了，不是「真的没有」）。
      fail(label, `assets 的 needs 读出来是 ${JSON.stringify(needs)} —— 解析不可信`);
    } else {
      ok(`${label} —— ${needs.join('/')}`);
    }
  }
}

// ── 判据 4：两个可复用工作流「被调用时不上传」 + 都有手动入口 ───────────────
//
// ⚠️★ 少了 `github.event_name == 'workflow_dispatch'` 那道判断：被 release.yml 调用时
//    `inputs.tag` 同样是填了的，于是**同一个 Release 会被两处同时覆盖上传**。
{
  const label = '两个工作流的 release job 只在 workflow_dispatch 时上传，且都有手动入口';
  const problems = [];
  for (const [file, text] of [
    [OPENWRT, openwrt],
    [ANDROID, android],
  ]) {
    if (text === null) {
      problems.push(`读不到 ${file}`);
      continue;
    }
    if (!/^ {2}workflow_dispatch:/m.test(text)) problems.push(`${file} 没有 workflow_dispatch 入口（要能单独手动跑）`);
    if (!/^ {2}workflow_call:/m.test(text)) problems.push(`${file} 没有 workflow_call 入口（release.yml 要能调它）`);
    const body = jobBlock(text, 'release');
    if (body === null) {
      problems.push(`${file} 里读不到 release job`);
      continue;
    }
    const cond = /^ {4}if: (.+)$/m.exec(body);
    if (!cond) problems.push(`${file} 的 release job 没有 if: —— 被调用时也会上传`);
    else if (!cond[1].includes("workflow_dispatch")) {
      problems.push(`${file} 的 release job 的 if 里没有 workflow_dispatch：${cond[1]}`);
    }
  }
  if (problems.length) fail(label, problems.join('\n    '));
  else ok(label);
}

// ── 判据 5：`splits.abi.include` 的每个 ABI 都在 `rust-toolchain.toml` 里备好了 target ──
//
// ⚠️★ 少一个的症状：`tools/build-android.sh` **跳过**那个 ABI（不报错），
//    而 Gradle 照样编出一个缺那个原生库的包。CI 那边靠 `--require-all` 兜，
//    但「该不该有那个 target」这件事只有这里判。
// ⚠️ abi → target 的映射**不在这里抄**：从 `tools/sync-android-jni-libs.mjs` 的 TARGETS 取。
// ⚠️★ 2026-09-29：ABI 清单的出处从 `abiFilters` 改成了 `splits.abi.include`（拆包那次改动）。
//    所以这里要先**把注释剔掉**再解析 —— 新的 `build.gradle.kts` 注释里就写着反例
//    `splits { abi { … } }`，拿全文去匹配会捞到注释里的 `...`
//    （`tools/android-contract-smoke.mjs` 里那个取清单的函数第一版正是这么错的）。
{
  const label = 'splits.abi.include 的每个 ABI 在 rust-toolchain.toml 里都有对应 target';
  const problems = [];
  if (gradle === null || syncJs === null || toolchain === null) {
    problems.push('读不到 gradle / sync 脚本 / rust-toolchain.toml 之一');
  } else {
    const code = gradle.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const filters = /splits\s*\{[\s\S]*?\babi\s*\{[\s\S]*?\binclude\(([^)]*)\)/.exec(code);
    const abis = filters ? [...filters[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : null;
    const body = /const TARGETS = \[([\s\S]*?)\n\];/.exec(syncJs);
    const rows = body ? [...body[1].matchAll(/\{\s*target:\s*'([^']+)',\s*abi:\s*'([^']+)'/g)] : [];
    // ⚠️ 条目数必须等于 `{` 的个数 —— 否则就是**静默少解析了几条**。
    if (!abis || !abis.length) problems.push('读不到 gradle 的 splits.abi.include');
    else if (!rows.length || rows.length !== ((body?.[1].match(/\{/g) || []).length)) {
      problems.push('sync 脚本的 TARGETS 读不全（条目数与花括号个数对不上）');
    } else {
      const abiToTarget = new Map(rows.map((m) => [m[2], m[1]]));
      const tlist = /targets = \[([\s\S]*?)\]/.exec(toolchain);
      const targets = tlist ? [...tlist[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : null;
      if (!targets || !targets.length) {
        problems.push('读不到 rust-toolchain.toml 的 targets');
      } else {
        for (const abi of abis) {
          const t = abiToTarget.get(abi);
          if (!t) problems.push(`splits.abi.include 里的 ${abi} 在 sync 脚本的 TARGETS 里没有对应 target`);
          else if (!targets.includes(t)) {
            problems.push(`splits.abi.include 里的 ${abi} 要 target ${t}，而 rust-toolchain.toml 的 targets 里没有它`);
          }
        }
        if (problems.length === 0) {
          ok(`${label} —— ${abis.length} 个：${abis.join('/')}`);
        }
      }
    }
  }
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 6：android.yml 那条 `--require-all` 还在 ──────────────────────────
//
// ⚠️★ 去掉它，CI 上「某个 target 没装」就会**静默**走过 —— 出的是缺原生库的包。
{
  const label = 'android.yml 调 build-android.sh 时带了 --require-all';
  if (android === null) fail(label, `读不到 ${ANDROID}`);
  else if (/build-android\.sh[^\n]*--require-all/.test(android)) ok(label);
  else fail(label, '那条命令里没有 --require-all（关掉它 = 允许静默出一个缺 ABI 的包）');
}

// ── 判据 7：release.yml 把 tag 传给了两个可复用工作流 ─────────────────────
//
// ⚠️ 不传的话它们会回落到 `rust/Cargo.toml` 的版本号 —— 包名与 Release 的标签**对不上**，
//    而那种错只有在对资产时才发现。
{
  const label = 'release.yml 把 info 的 tag 传给了 openwrt / android';
  const problems = [];
  if (release === null) problems.push(`读不到 ${RELEASE}`);
  else {
    for (const j of ['openwrt', 'android']) {
      const body = jobBlock(release, j);
      if (body === null) {
        problems.push(`读不到 job ${j}`);
        continue;
      }
      if (!/^ {4}uses: \.\/\.github\/workflows\//m.test(body)) problems.push(`${j} 没有 uses: 调可复用工作流`);
      if (!/^ {4}needs: info$/m.test(body)) problems.push(`${j} 的 needs 不是 info`);
      if (!/tag: \$\{\{ needs\.info\.outputs\.tag \}\}/.test(body)) problems.push(`${j} 没有把 needs.info.outputs.tag 传下去`);
    }
  }
  if (problems.length) fail(label, problems.join('\n    '));
  else ok(label);
}

// ── 判据 8：调可复用工作流时，它用到的 secret 真的传过去了 ────────────────
//
// ⚠️★ 可复用工作流**不会**自动拿到调用方的 secret —— 官方规则是「secrets are only passed
//    to directly called workflow」：要么 `secrets:` 显式映射，要么 `secrets: inherit`。
//    少了它，被调文件里那些 `secrets.X` 全是**空串**。
// ⚠️★ 症状**极难认**：被调工作流自己会报「先给这个仓库加上这几个 secret」——
//    看着像「secret 没设」，可 `gh secret list` 里明明都在。2026-09-28 真这样红过一次
//    （`release.yml` 调 `android.yml` 少了 `secrets: inherit`），而**手动 dispatch 是好的**
//    （那时它是顶层工作流、直接读得到仓库 secret）→ 于是更像「只有 release 坏」。
// ⚠️ 这条**不写死**「哪个文件要 secret」：从被调文件里扫 `secrets.*` 现算 ——
//    哪天给 `openwrt.yml` 加一个 secret，这里会先红，而不是等发布。
{
  const label = '调可复用工作流时，它用到的 secret 真的传过去了';
  const problems = [];
  if (release === null) {
    problems.push(`读不到 ${RELEASE}`);
  } else {
    const calls = localWorkflowCalls(release);
    // ⚠️ 自洽检查：解析出的调用点数**必须**等于文件里 `uses: ./.github/workflows/` 的条数。
    //    否则「漏解析了一个调用点」会静默通过 —— 而漏的那个恰恰可能就是要拦的那个。
    const raw = [...release.matchAll(/^ {4}uses: \.\/\.github\/workflows\/\S+/gm)].length;
    if (calls === null || !calls.length) {
      problems.push(`一个 uses: ./.github/workflows/… 的 job 都没解析出来（读不全）`);
    } else if (calls.length !== raw) {
      problems.push(`解析出 ${calls.length} 个调用点，文件里却有 ${raw} 个 —— 解析不可信`);
    } else {
      const passed = [];
      for (const { job, file, secrets } of calls) {
        const text = read(file);
        if (text === null) {
          problems.push(`${job} 调的 ${file} 读不到`);
          continue;
        }
        // ⚠️ `GITHUB_TOKEN` 是**每个工作流都自动有的**，不需要调用方传 → 不算缺口。
        const need = [...new Set([...text.matchAll(/secrets\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]))].filter(
          (n) => n !== 'GITHUB_TOKEN',
        );
        if (!need.length) continue; // 它一个 secret 都不用 —— 传不传都对
        if (secrets === 'none') {
          problems.push(
            `${job} 调的 ${file} 用了 ${need.join('、')}，但那个 job 里没有 secrets: —— ` +
              `被调工作流里这些值全是空串，它会自己报「secret 没设」（其实设了）`,
          );
        } else if (secrets === 'other') {
          problems.push(`${job} 的 secrets: 后面读不懂（行内 flow mapping？）—— 写成块状或 inherit 才判得准`);
        } else if (secrets === 'map') {
          const body = jobBlock(release, job);
          const missing = need.filter((n) => !new RegExp(`^ {6}${n}: `, 'm').test(body));
          if (missing.length) problems.push(`${job} 的 secrets: 映射里少了 ${missing.join('、')}`);
          else passed.push(`${job}→${file.split('/').pop()}（映射）`);
        } else {
          passed.push(`${job}→${file.split('/').pop()}（inherit）`);
        }
      }
      if (problems.length === 0) {
        // 报出来的「不传」只列**确实一个 secret 都不用**的那些 job（`inherit` 多传是合法的，
        // 不该被说成「故意不传」——那份名单是给人看证据的，说错就白给了）。
        const idle = calls.filter((c) => c.secrets === 'none').map((c) => c.job);
        const tail = idle.length ? `；${idle.join('、')} 不用 secret（故意不传）` : '';
        ok(`${label} —— ${passed.join('、')}${tail}`);
      }
    }
  }
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 9：openwrt 的 build.sh 给每个 target 单独的 target 目录 ──────────
//
// ⚠️★ 三个 target 串在**同一个 job** 里，而 `cross` 每个 target 用的镜像 glibc 不一样高。
//    **宿主**构建脚本落在共用的 `target/release/` 里 → 在 glibc 高的镜像里编出来、
//    被 glibc 低的镜像直接执行 → `failed to run custom build command for libc …:
//    version `GLIBC_2.28' not found`（exit 101）。**cross-rs/cross#724**，
//    同 issue 里写明 `cargo clean` 不管用，要分开 target 目录。
// ⚠️★ 症状**指不到这里**：报的是某个依赖 crate 的 build script，像代码/依赖问题；
//    而且**换一次顺序就换一个 target 倒**（2026-09-28：x86_64 与 armv7 都过，
//    只挂在第三个 aarch64 上），更像「那个架构有问题」。
// ⚠️★ 这条判据**换过一次形状**，别退回旧的那副 —— 旧的形态**拦不住真出的事**：
//    · 旧形状 = 「`CARGO_TARGET_DIR` 里那截前缀与取产物处拼的前缀**逐字相同**」。
//      2026-09-28 就是它当班时红的：两处**确实同源**，但取产物那处**少拼了一层**
//      `<triple>/`（`--target` 模式下 cargo 在 target 目录里再套一层，产物在
//      `…/$target/$target/release/`）。**同源 ≠ 写对了那一层** —— 比字符串这种形态
//      天生看不见「被比的那一段之外」写错了什么。
//    · 现在的形状 = 「取产物那一步**不许拼路径**，只能引用同一个前缀变量、在它指向的
//      目录里找」。中间有几层根本不写进脚本 → 没得错。⚠️ 刻意不钉「必须用 `find`」
//      这种写法：换成别的机制、只要不写死路径就都算合格。
//
// ⚠️ 那次红得**极具欺骗性**：cross 明明编完了、`Finished release profile
//    [optimized] target(s) in 1m 57s` 也打出来了，紧接着报「找不到产物」。我第一反应
//    是「cross 没把产物挂载回宿主」，**那是错的** —— cross 无条件把宿主 target 挂到
//    容器 `/target`（`src/docker/local.rs` 里就一句 `-v {host_target}:/target`），
//    产物一直在宿主上，只是路径里多一层 `<triple>`。
{
  const label = 'openwrt 的 build.sh 给每个 target 单独的 target 目录（且取产物处不拼路径）';
  const problems = [];
  if (buildSh === null) {
    problems.push('读不到 openwrt/scripts/build.sh');
  } else {
    // ⚠️ 只看**代码行**，注释先剔掉：这段注释里专门写了各种「反面写法」当例子
    //    （比如少一层 `<triple>` 的那个路径），拿全文去匹配会把例子当成真代码 ——
    //    实测就是它把这条判据打红的（判据本身对了，扫到了注释）。
    const code = buildSh
      .split('\n')
      .filter((line) => !/^\s*#/.test(line))
      .join('\n');
    // ⚠️ `CARGO_TARGET_DIR` 前面必须**不是标识符字符**：不锚边界的话，
    //    `X_CARGO_TARGET_DIR="…"` 这种「换个名字等于没设」的写法会被当成命中
    //    （变异验证抓到过 —— 判据本来在这条上是瞎的）。
    // ⚠️ 而且前缀必须是**具名变量**：内联路径（`="$RUST_DIR/target/cross-$target"`）功能上
    //    一样对，但第 4 步就没有同一个变量可引用、只能再写一份 —— 那正是旧形状的毛病。
    // ⚠️★ 2026-10-20：现在有**两个**构建循环（ui 与 noui），所以 `CARGO_TARGET_DIR=`
    //    与 `src=` 都可能出现两次。判据跟着改成「**每一处**都要满足同一条规矩」：
    //    仍然不许写死路径、仍然必须引用同一个具名前缀变量 —— 只是不再要求「只有一处」。
    const ctdValues = [...code.matchAll(/(?<![A-Za-z0-9_])CARGO_TARGET_DIR="([^"]+)"/g)]
      .map((m) => m[1]);
    const namedPrefix = ctdValues
      // ⚠️ 两种写法都认：`$PREFIX$target` 与 `${PREFIX}noui-$target`
      //    （后者是 noui 那一份 —— 相邻引号拼接会让下面的匹配只读到第一段）。
      .map((value) => /^\$\{?([A-Za-z_][A-Za-z0-9_]*)/.exec(value))
      .find((m) => m);
    if (!ctdValues.length || !namedPrefix) {
      problems.push(
        '没找到以**具名变量**开头的 `CARGO_TARGET_DIR="$<变量>…$target"` —— 三个 target 共用 target/ 时，' +
          '宿主构建脚本会跨镜像复用，第二个 target 起就报 GLIBC not found（cross#724）；' +
          '而且前缀得是具名变量，取产物那一步才能引用同一个（否则就是各写一份）',
      );
    } else {
      // ⚠️ 每一处都必须带 `$target`：漏了就是「两个 target 共用同一个目录」，
      //    而那正是 cross#724 的成因（这条比"写了两次"重要）。
      for (const value of ctdValues) {
        if (!value.includes('$target')) {
          problems.push(`某处 \`CARGO_TARGET_DIR="${value}"\` 里没有 \`$target\` —— 多个 target 会共用一个目录`);
        }
      }
    }
    // 取产物那一步：⚠️ 只认 `src=` 这个变量名 —— 它同时是后面 `cp` 的输入；
    //    改了名字这里会红（提示跟着代码改），而不是静默放过。
    //    ⚠️ 1..2 处：ui 与 noui 各一处（不再要求"只有一处"）。
    const srcLines = [...code.matchAll(/^[ \t]*src=(.+)$/gm)].map((m) => m[1].trim());
    if (srcLines.length < 1 || srcLines.length > 2) {
      problems.push(
        '取产物那一步（src=）有 ' + srcLines.length + ' 处 —— 应当是 1 或 2 处（ui / noui 各一处）',
      );
    } else {
      let bad = false;
      for (const srcLine of srcLines) {
      // ⚠️★ **先判这一条**：它才是真出过事的形状，说的也最具体（写死路径 / 少一层）。
      //    把 `release/clip9-server` 拼进路径就是少一层来的 —— `--target` 模式下 cargo 会在
      //    target 目录里**再套一层** `<triple>/`。
      //    ⚠️ 连「写对了两层」的那种也一起拦下：`find` 已经不猜层数了，没理由再退回写死 ——
      //    写死就意味着「层数」这件事又回到了脚本里，下次还得靠人记着。
        if (/release\/clip9-server/.test(srcLine)) {
          problems.push(
            '取产物那一步把路径写死了：' + srcLine + '\n' +
              '    别数那几层 —— 2026-09-28 就是数错一层红的（cross 编完了、`Finished release' +
              ' profile` 也打出来了，紧接着报「找不到产物」）。改成在该 target 的目录里找。',
          );
          bad = true;
        }
        // 再判「是不是以同一个前缀变量为根」。
        if (namedPrefix && !srcLine.includes('"$' + namedPrefix[1])) {
          problems.push(
            '取产物那一步没有以 "$' + namedPrefix[1] + '…" 为根（CARGO_TARGET_DIR 用的正是 $' +
              namedPrefix[1] + '）—— 各写一份的话，改了其中一处就会去别的地方找二进制',
          );
          bad = true;
        }
      }
      if (!problems.length && !bad) {
        ok(label + ' —— src= 在 "$' + (namedPrefix ? namedPrefix[1] : '?') + '…" 里找（' + srcLines.length + ' 处）');
      }
    }
  }
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 10：发版在 main 上留一条版本标记（空提交，不改任何文件）────────────
//
// ⚠️★ 为什么要它：`record-version` 是**漏了也不报错**的那一类 —— 没有它，发布照样全绿、
//    资产照样传上去，只是 `git log` 里一条版本信息都没有。Jonny 2026-09-30 就是这么发现的
//    （「我发版,git记录为什么没有版本信息,类似 `bump version` 这样」）—— clip9 移植发布
//    流程时漏了这个 job（Go 版 `cloud-clipboard-go` 的 `record-version` 从 v5.1.0 起就在跑）。
//
// ⚠️★ 第二件事：这条记录**不许改文件**。版本号的唯一权威是 **tag 本身**（`CHANGELOG.md`
//    抬头那条）；往仓库里再写一份就有两个真值，而那类漂移**只在发布那天才响**
//    （平时两份数并排躺着、谁也不报错）。所以判的是「空提交」这个形状。
//
// ⚠️★ 第三件事：判重**必须是整行相等**，而且**不走 `grep -q`**。这是两个都发生过的坑：
//    ① 用 `git log --grep` 是**子串**匹配 —— `chore(release): v0.1.0` 会撞上
//       `chore(release): v0.1.0-beta4`，于是 beta 先发之后**正式版的记录被吞掉**
//       （而「beta 先、正式版后」正是本仓库的常规顺序，这一撞是必然的）；
//    ② `| grep -q` 一命中就退出 → 上游 `git log` 吃 SIGPIPE → `set -euo pipefail` 下
//       **匹配成功也判成失败** → 每次重跑多堆一条（Go 版 v5.1.0 就因此出现了**两条**，
//       那边用 `fix(release): stop the version marker duplicating on re-run` 修的）。
//    正确形状是 `git log --format=%s | grep -Fx -- "<整行>"`（`-Fx` = 整行字面，无 `-q`）。
//
// ⚠️★ 扫之前**先剥注释**：这个 job 的注释里**刻意举了 `grep -q` 这个反例**，
//    不剥就会把注释当成代码 → 判据永远红（LESSONS 一：扫全文的判据会把注释里的示例当数据）。
{
  const label = '判据 10：record-version 在 main 上留版本标记（空提交 · 不改文件 · 判重不走管道）';
  const raw = jobBlock(release, 'record-version');
  const problems = [];
  if (raw === null) {
    problems.push(
      'release.yml 里没有 `record-version` job —— 发完版 `git log` 里看不到任何版本信息。\n' +
        '    Go 版（父仓库 cloud-clipboard-go）有这个 job，clip9 移植发布流程时漏了。',
    );
  } else {
    // 剥注释：只留 `#` 不占行首的整行（YAML 与 `run: |` 里的 shell 注释一并剥掉）。
    const body = raw
      .split('\n')
      .filter((l) => !/^\s*#/.test(l))
      .join('\n');
    const needs = jobNeeds(release, 'record-version');
    if (needs === null || !needs.includes('publish')) {
      problems.push(
        `needs 里没有 \`publish\`（读到的是 ${JSON.stringify(needs)}）—— 记录要排在资产传完之后`,
      );
    }
    if (!/git commit --allow-empty -m "chore\(release\): [^"]+"/.test(body)) {
      problems.push(
        '提交不是 `git commit --allow-empty -m "chore(release): <tag>"` 这个形状。\n' +
          '    `--allow-empty` 是**必须**的：它保证这条记录**不改任何文件** —— 改了就等于往\n' +
          '    仓库里放了第二份版本号，那种漂移只在发布那天才响。',
      );
    }
    if (/git add /.test(body)) {
      problems.push('job 里出现了 `git add` —— 这条记录不允许改任何文件（版本号只认 tag）');
    }
    if (/grep -q/.test(body)) {
      problems.push(
        '判重用了 `grep -q` —— 在 `set -euo pipefail` 下 SIGPIPE 会把「匹配成功」判成失败，\n' +
          '    于是每次重跑都多堆一条记录（Go 版 v5.1.0 就因此出现了两条）。用不带 `-q` 的 `grep`。',
      );
    }
    if (/--grep/.test(body)) {
      problems.push(
        '判重用了 `git log --grep` —— 那是**子串**匹配：`chore(release): v0.1.0` 会撞上\n' +
          '    `chore(release): v0.1.0-beta4`，于是 beta 先发之后**正式版的记录被吞掉**\n' +
          '    （「beta 先、正式版后」正是本仓库的常规顺序）。要整行相等。',
      );
    }
    // 整行相等两种写法都认（不必钉死一种形状）。
    const exactLine =
      /grep -Fx/.test(body) ||
      /\[\s*"\$[A-Za-z_]\w*"\s*=\s*"chore\(release\): /.test(body);
    if (!exactLine) {
      problems.push(
        '判重看不出「整行相等」的形状（既没有 `grep -Fx`，也没有 `[ "$x" = "chore(release): …" ]`）\n' +
          '    —— 子串匹配会让正式版撞上同名 beta 那条记录。',
      );
    }
    if (!problems.length) ok(label);
  }
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 11：桌面端的版本号只认 tag（注入链完整）─────────────────────────────
//
// ⚠️★ 为什么要有这一条：这条链**断了不会报错** —— 构建照样成功、包照样发出去，
// 只有用户看到的那个版本号变成仓库里那份兜底值（2026-09-30 之前是 `0.1.0`，
// 而同一时刻的 tag 已经是 `v0.1.1-beta1`）。这是一类**无症状失败**，
// 除了这条判据没有别的地方能拦它。
//
// ⚠️ 它**不钉**文件名与写法（改名不该让它红），钉的是约定本身：
//   ① 仓库里不许再有第二份版本真值（`tauri.conf.json` 不许有 `version`）；
//   ② 换算只在 `tools/release-version.mjs` 那一处；
//   ③ `tauri build` 真的吃到了那份由它生成的覆盖配置（`--config` + `runner.temp`）；
//   ④ 两处指的是**同一个文件**，且生成排在打包之前。
{
  const label = '桌面端：版本号的注入链完整（只认 tag，不认仓库里写死的那份）';
  const problems = [];

  const confRaw = read('rust/crates/desktop/tauri.conf.json');
  if (confRaw === null) {
    problems.push('读不到 `rust/crates/desktop/tauri.conf.json`');
  } else {
    let conf = null;
    try {
      conf = JSON.parse(confRaw);
    } catch (error) {
      problems.push(`\`tauri.conf.json\` 解析不了：${error.message}`);
    }
    if (conf && 'version' in conf) {
      problems.push(
        '`tauri.conf.json` 里又有 `version` 了 —— 那是**第二份**版本真值，而两份一定会漂\n' +
          '    （2026-09-30 之前它和 `rust/Cargo.toml` 都停在 `0.1.0`，而 tag 已到 `v0.1.1-beta1`）。\n' +
          '    本地兜底请用 `rust/Cargo.toml` 那份（Tauri 官方行为：配置里没有就取它）。',
      );
    }
  }

  const body = jobBlock(release, 'desktop');
  if (body === null) {
    problems.push('读不到 `release.yml` 的 `desktop` job');
  } else {
    const injectAt = body.indexOf('tools/release-version.mjs');
    const buildAt = body.indexOf('tauri-apps/tauri-action@');
    if (injectAt < 0) {
      problems.push(
        '`desktop` job 里没有调 `tools/release-version.mjs` —— 版本号与 versionCode 的换算\n' +
          '    只许在这一处（那个脚本自己的注释就是「只在这里定义一次」）。',
      );
    }
    if (buildAt < 0) {
      problems.push('`desktop` job 里找不到 `tauri-apps/tauri-action` 那一步');
    }
    if (injectAt >= 0 && buildAt >= 0 && injectAt > buildAt) {
      problems.push('版本注入那一步排在打包**之后**—— 那样算出来的值赶不上这次构建');
    }

    const argRef = /--config\s+\$\{\{\s*runner\.temp\s*\}\}\/([^\s{}]+)/.exec(body);
    if (!argRef) {
      problems.push(
        '`tauri-action` 的 `args` 里没有 `--config ${{ runner.temp }}/…` —— 少了它，\n' +
          '    发出去的桌面端会自称仓库里那份兜底版本，而**构建不会报错**。\n' +
          '    ⚠️ 这里只认 `runner.temp`：写死成仓库里的路径等于「发布要改仓库文件」。',
      );
    }
    const written = /"\$RUNNER_TEMP\/([^"]+)"/.exec(body);
    if (!written) {
      problems.push('看不出那一步把覆盖配置写到哪儿了（期望形如 `> "$RUNNER_TEMP/<名字>.json"`）');
    }
    if (argRef && written && argRef[1] !== written[1]) {
      problems.push(
        `打包引用的文件名（${argRef[1]}）与生成时写的那个（${written[1]}）不一致 —— 注入会落空`,
      );
    }

    // ⚠️★ MSI 那一份必须是**纯数字**（WiX 的 ProductVersion 只认数字）——
    //    `v0.1.1-beta2`（2026-09-30）就栽在这里：注入真实 tag 之后版本第一次带上字母，
    //    Windows 那条打包在**最后一步**报
    //    `optional pre-release identifier in app version must be numeric-only`，
    //    而另外三个平台全绿 —— 只有专门盯这条链的判据拦得住。
    //    ⚠️ 只有 msi 需要它（NSIS 原生支持完整 semver），而 Windows 那格是 `msi,nsis`。
    // ⚠️★ 先**剥掉注释**再找 `wix_version=` —— 不然抬头那段「用法示例」里的
    //    `wix_version=0.1.0.1` 就足以让这条判据永远变绿（把真正的 `console.log` 删掉
    //    它照样绿）。「判据不能靠一个全局搜索」这条坑，`desktop-ui-smoke.mjs` 的判据 8
    //    也踩过一次（那边是补了 `stripComments` 才关上的）。
    const versionScript = read('tools/release-version.mjs');
    const versionCodeOnly =
      versionScript === null
        ? ''
        : versionScript
            .split('\n')
            .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
            .join('\n');
    if (versionScript === null || !/wix_version=/.test(versionCodeOnly)) {
      problems.push(
        '`tools/release-version.mjs` 不再输出 `wix_version` —— 桌面端注入的\n' +
          '    `bundle.windows.wix.version` 就取自它（换算只许有一个定义处）。',
      );
    }
    if (!body.includes('wix_version')) {
      problems.push(
        '版本注入那一步没有取 `wix_version` —— 缺了它，MSI 会退回用带预发布后缀的\n' +
          '    `version` 打包，而 WiX 只认数字：`v0.1.1-beta2` 就是这么挂的。',
      );
    }

    // ⚠️★ 把那份覆盖配置的**模板**也解析一遍。2026-09-30 我在那一行上多写了一个 `}`，
    //    生成出来的 JSON 是坏的 —— 而**上面所有检查一条都没红**（文件名对得上、
    //    `--config` 在、顺序对）。这类「模板自己写错」只有真解析一次才看得出来。
    const tpl = /printf\s+'(\{[^']*)'/.exec(body);
    if (!tpl) {
      problems.push('看不出注入的覆盖配置长什么样（期望 `printf \'{"version":…}\' …`）');
    } else {
      if (!/"windows"\s*:\s*\{\s*"wix"/.test(tpl[1])) {
        problems.push(
          '注入的覆盖配置里没有 `bundle.windows.wix.version` —— MSI 会退回用带字母的 version',
        );
      }
      try {
        JSON.parse(tpl[1].replace(/\\n/g, '').replace(/%s/g, '0'));
      } catch (error) {
        problems.push(
          `注入的覆盖配置模板不是合法 JSON：${error.message}\n` +
            '    （`%s` 会被换成版本号、`\\n` 是 printf 的换行 —— 两者都不该影响结构）',
        );
      }
    }
  }

  if (!problems.length) ok(label);
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 12：要编服务端的 workflow，都得自己准备前端 ─────────────────────────
//
// ⚠️★ 2026-10-13 加。前端产物**不再入库**（`.gitignore` 里那两条）之后，
//    「谁要编服务端，谁就得先把它准备好」成了一条**跨文件的约定** ——
//    而漏掉它**没有任何症状**：`build.rs` 会内嵌一个会说话的占位页，
//    二进制 / APK 照样编得过、签得出、跑得起来，只有界面不对。
//
//    ⚠️★ v0.1.5 的 **Android APK 就是这么坏的**：`crates/android` 直接依赖
//    `clip9-server`（APK 里内嵌一份服务端），而 `android.yml` 从来没有前端步骤 ——
//    以前 `static/` 是入库的，它就悄悄用上了；产物不入库之后就变成了占位页。
//    实测：v0.1.5 的 `libclip9_android.so` 里有 `clip9-no-embedded-frontend`、
//    没有 `id="app"`；v0.1.4 那份正好相反。
//
// ⚠️ 判据刻意**只到文件级**：要求这些 workflow 里出现 `actions/setup-node`
//    （那是「这台 runner 上有没有 node 可用」的唯一标志）。
//    至于「装了依赖之后有没有真的 build + sync」，由各脚本自己的 `--check` 硬闸
//    （`openwrt/scripts/build.sh`、`tools/build-android.sh`）与**产物那一侧**的自检
//    （`release.yml` 的 `strings`、`android.yml` 的「收 APK」）兜底 ——
//    静态判据管到「有没有这个入口」就够，再往下就变成在 YAML 上重写 shell 了。
{
  const label = '要编服务端的 workflow 都准备了前端（有 actions/setup-node）';
  const problems = [];
  // 认「这个文件里有没有会编到 clip9-server 的动作」。
  // ⚠️ 两个脚本是**间接**编：`build-android.sh` 编 `crates/android`（它依赖 clip9-server），
  //    `openwrt/scripts/build.sh` 编 clip9-server 本体。
  const COMPILES_SERVER = new RegExp(
    [
      'tools/build-android\\.sh',
      'openwrt/scripts/build\\.sh',
      'cross build[^\\n]*-p \\$BIN',
      'cargo (?:build|test|clippy)[^\\n]*(?:-p clip9-server|\\$BIN|--workspace)',
    ].join('|'),
  );
  const files = readdirSync(join(ROOT, '.github/workflows'))
    .filter((name) => name.endsWith('.yml'))
    .sort();
  let seen = 0;
  for (const name of files) {
    const text = read(join('.github/workflows', name));
    if (text === null) continue;
    if (!COMPILES_SERVER.test(text)) continue;
    seen += 1;
    if (!/uses: actions\/setup-node@/.test(text)) {
      problems.push(
        `${name} 会编到 clip9-server，却没有 \`actions/setup-node\` —— ` +
          '前端产物不再入库，没有 node 就构建不出前端，`build.rs` 会内嵌那个占位页，' +
          '而产物照样编得过（症状是「界面不对」，不是报错）。',
      );
    }
  }
  // ⚠️ 一条都没匹配到 = 提取器被写坏了，别报绿（与 shell-smoke 的判据 2 同一条规矩）。
  if (seen === 0) {
    problems.push('一个「会编到 clip9-server」的 workflow 都没认出来 —— 这个判据的正则失效了');
  }
  if (!problems.length) ok(`${label} —— ${seen} 个 workflow`);
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 13：发出去的服务端二进制都带 doc（OpenWrt 那份是明说不带的例外）──────
//
// ⚠️★ 2026-10-13 加。`doc`（文档转换，`POST /convert/{uuid}`）是**非默认** feature：
//    关着时那条路由**压根不注册**（落到静态资源兜底 = 404，见 `server/src/lib.rs`）。
//    于是「漏带」的症状是**静默**的 —— 二进制编得过、发得出、跑得起来，
//    只是用户点进那个模式看到「这个二进制没编 doc」，而那看起来像「这个功能还没做」。
//
//    ⚠️★ 这条真的发生过：v0.1.5 的更新日志宣布了文档转换，而**全仓没有任何一条
//    发货路径**开过 doc —— 实测已发布的 CLI 里 `/convert/{uuid}` 是 0。
//    所以判据要盯的**不是某一个文件**，而是「所有发货路径」这个集合：
//    以后新加一条发布路径、忘了带 feature，这里必须红。
//
//    ⚠️ 三处，判法各不相同（因为「带」这件事在每一处长得不一样）：
//      ① `release.yml`：所有编 `$BIN`（= clip9-server）的命令行都得含 `--features doc`；
//      ② Android：`tools/build-android.sh` **默认**带（Jonny 的明确要求「全功能」），
//         所以盯的是它那个**默认值**，不是某个调用点；
//      ③ OpenWrt：**故意不带**（给的是 flash 几十 MB 的设备，见 `android/DEVELOPING.md`）——
//         反过来钉住它「不许带」，免得有人照抄 Android 那条。
{
  const label = '发出去的服务端二进制都带 doc（OpenWrt 那份故意不带）';
  const problems = [];
  // ⚠️ 不带 `g` 标志：`.test()` 才不会在多次调用间推进 `lastIndex`。
  const DOC = /--features\s+doc\b/;

  // ① release.yml：逐条「编 $BIN」的命令
  const rel = read(RELEASE);
  let relBuilds = 0;
  if (rel === null) {
    problems.push(`读不到 ${RELEASE}`);
  } else {
    // ⚠️ 结尾那个 `[^\n]*` 不能省：少了它，匹配到 `$BIN` 就截断，
    //    `--features doc` 根本不在取到的子串里 —— 判据会**永远红**（第一次就踩了）。
    const builds = rel.match(/(?:cross|cargo)\s+build[^\n]*-p\s+\$BIN[^\n]*/g) || [];
    relBuilds = builds.length;
    // ⚠️ 一条都没匹配到 = 提取器被写坏了，别报绿（与判据 12 同一条规矩）。
    if (relBuilds === 0) {
      problems.push('release.yml 里一条「编 $BIN」的命令都没认出来 —— 这个判据的正则失效了');
    }
    for (const b of builds) {
      if (!DOC.test(b)) {
        problems.push(`这一条没带 --features doc：${b.trim()}`);
      }
    }
  }

  // ② Android：build-android.sh 的**默认值**要带 doc
  const android = read('tools/build-android.sh');
  if (android === null) {
    problems.push('读不到 tools/build-android.sh');
  } else {
    if (!/--features clip9-server\/doc/.test(android)) {
      problems.push('tools/build-android.sh 里找不到 `--features clip9-server/doc` —— Android 的「默认全功能」没了');
    }
    if (!/^SKIP_DOC=0\s*$/m.test(android)) {
      problems.push('tools/build-android.sh 的 `SKIP_DOC` 默认不再是 0 —— doc 变成默认不带，而 Jonny 要的是默认全功能');
    }
  }

  // ③ OpenWrt：**故意不带** —— 反过来钉住，免得照抄 Android 那条
  const openwrt = read('openwrt/scripts/build.sh');
  if (openwrt === null) {
    problems.push('读不到 openwrt/scripts/build.sh');
  } else if (DOC.test(openwrt)) {
    problems.push(
      'openwrt/scripts/build.sh 带了 doc —— 那一条线给的是 flash 几十 MB 的设备，' +
        '**故意不带**（见 `android/DEVELOPING.md`）',
    );
  }

  if (!problems.length) {
    ok(`${label} —— release ${relBuilds} 处 / android 默认带 / openwrt 不带`);
  }
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 14：桌面端**不传**独立的 `.sig` 资产（签名已经内联在 `latest.json` 里）────
//
// ⚠️★ 2026-10-13 加。签名值住在 `latest.json` 的 `signature` 字段里，而 app 的更新端点就是
//    `releases/latest/download/latest.json`（`tauri.conf.json` 的 `plugins.updater`）——
//    **客户端从不下载 `.sig` 文件**。原来那份「自己 `gh release upload`」的理由是
//    「谁都能拿它对安装包独立验一次」，而它站不住：那副本与 `latest.json` 在**同一个 Release**
//    （同一个信任边界），真正的信任锚是**编进 app 的公钥** —— 能改一个的人就能改另一个。
//    代价却是实的：每次发布多出 5 份名字很长的资产，把用户在 Releases 页面要看的东西淹掉。
//
// ⚠️★ 两条都要钉，缺一条它们就会**静默回来**：
//    ① `uploadUpdaterSignatures: false` —— **上游默认是 `true`**，删掉这一行 `.sig` 就回来了
//       （而且它自己的模板只到 `[ext]`，同平台好几份签名会撞名 → 先删后传 → 静默少几份）；
//    ② `release.yml` 里任何**非注释行**都不许出现 `.sig` —— 加回一段上传同样是静默的。
{
  const label = '桌面端不传独立的 `.sig` 资产（签名已内联在 `latest.json` 里）';
  const problems = [];
  const rel = read(RELEASE);
  if (rel === null) {
    problems.push(`读不到 ${RELEASE}`);
  } else {
    if (!/uploadUpdaterSignatures:\s*false\b/.test(rel)) {
      problems.push(
        '`uploadUpdaterSignatures` 不是显式的 false —— 上游默认 true，那些 `.sig` 会**静默**回到 Release，' +
          '而它的模板只到 `[ext]`，同平台多份签名会撞名（先删后传 → 静默少几份）',
      );
    }
    // ⚠️ 只看**代码行**：这一版关于 `.sig` 的解释全在 `#` 注释里，所以先把注释摘掉再查
    //    （行内注释也摘）。本文件里没有带 `#` 的字符串字面量，摘注释是安全的。
    const sigLines = rel
      .split('\n')
      .map((line) => line.replace(/\s+#.*$/, ''))
      .filter((line) => /\.sig\b/.test(line));
    for (const line of sigLines) {
      problems.push(`还有一行在动 .sig：${line.trim()}`);
    }
  }
  if (!problems.length) ok(label);
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 15：两条发货路径都把**版本号**注进了内嵌的那个服务端（2026-10-20）──
//
// ⚠️★ 症状是**静默**的：不注 `CLIP9_VERSION`，`server/src/lib.rs` 的 `option_env!` 就回落成
//    `Cargo.toml` 的 `0.1.0` —— 编得过、发得出，只是桌面上那个「服务端版本」与手机上
//    那个永远显示 0.1.0（v0.1.6 发出去的桌面端就是这样）。
// ⚠️ CLI 那条路径**早就有**注入（`release.yml` 的 musl 那一步）。漏的是**桌面 sidecar**
//    与 **Android 的 `.so`** —— 它们各自有自己的构建步骤，所以判据盯的是**那两处**，
//    而不是「文件里出现过 `CLIP9_VERSION`」。
{
  const label = '桌面 sidecar 与 Android 的 .so 都注入了版本号';
  const problems = [];
  const rel = read(RELEASE);
  const desk = rel === null ? null : jobBlock(rel, 'desktop');
  if (desk === null) {
    problems.push(`读不到 ${RELEASE} 里的 desktop job —— 这条判据失效了（别报绿）`);
  } else if (!desk.includes('CLIP9_VERSION')) {
    problems.push(
      'release.yml 的 desktop job 没给 sidecar 注 `CLIP9_VERSION` —— 它会回落成 Cargo.toml 的 0.1.0，' +
        '而界面上「服务端版本」读的就是它（`ServerProcess::version` 跑 `-v`）',
    );
  }
  const android = read(ANDROID);
  if (android === null) {
    problems.push(`读不到 ${ANDROID}`);
  } else if (!android.includes('CLIP9_VERSION')) {
    problems.push(
      'android.yml 没给编 `.so` 那一步传 `CLIP9_VERSION` —— 手机上的「服务端版本」会恒为 0.1.0',
    );
  }
  if (!problems.length) ok(label);
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 16：`cli-noui` 那一格**真的**不带界面，且名字落在 publish 的范围内 ─────
//
// ⚠️★ 2026-10-20 加（前后端分离部署）。`linux-noui` 与 `linux` 编的是同一份源码，
//    唯一的区别是**不取前端产物**（`build.rs` 于是在二进制里内嵌一个占位页）。
//    于是「这一格是不是真的 noui」**只能靠反向断言**看出来：
//
//      · 该有 `clip9-no-embedded-frontend`（占位页的标记）；
//      · 不该有 `id="app"`（那个字符串只可能来自一份真前端产物）。
//
//    ⚠️★ 这一条最容易的破坏方式是**照抄**：有人看到 `linux` 那格有四道自检，
//    就把它们复制过来 —— 而那边前两道正好是「不许有占位标记、必须有 id="app"」，
//    复制过去等于**把界面又编回 noui 的包里**，产物名还叫 noui。
//    症状是静默的：包能装、能跑，只是它比普通那份少了个理由。
//
//    ⚠️ 另外两条同样会静默坏掉：
//      · 这一格如果 `needs: web-assets`（或加了下载那一步），占位页就不会出现；
//      · 产物名不以 `clip9-cli-` 开头的话，`publish` 的 pattern 取不到它 ——
//        而 `action-gh-release` 少传一个文件是**成功**的（发布页看着一切正常）。
{
  const label = 'cli-noui 那一格真的不带界面，且产物名在 publish 的范围内';
  const problems = [];
  const rel = read(RELEASE);
  const job = rel === null ? null : jobBlock(rel, 'linux-noui');
  if (job === null) {
    problems.push(`读不到 ${RELEASE} 里的 linux-noui job —— 这条判据失效了（别报绿）`);
  } else {
    // ① 不取前端产物（两处：needs 与下载步骤）。
    if (/\bweb-assets\b/.test(job)) {
      problems.push(
        'linux-noui 里提到了 `web-assets` —— 它一旦取到前端产物就不再是 noui 了（内嵌的就是真界面）',
      );
    }
    // ② 断言的方向只能从**句式**看出来（踩过一次）：
    //      `if ! strings … | grep -qF 'X'; then 报错`  → **必须**有 X
    //      `if   strings … | grep -qF 'X'; then 报错`  → **不许**有 X
    //    ⚠️ 第一版按「这一行里有没有 `!`」判，结果两条**都**是 `if !` 开头的
    //    （正向那条也是「找不到就报错」）—— 判据把自己的形状认反了。
    const lines = job.split('\n');
    const mustHave = (needle) => lines.some((line) => /if\s+!\s*strings/.test(line) && line.includes(needle));
    const mustNotHave = (needle) => lines.some((line) => /if\s+strings/.test(line) && line.includes(needle));

    if (!mustHave('clip9-no-embedded-frontend')) {
      problems.push(
        'linux-noui 没有断言「占位页必须在」—— 这一格可能悄悄把一份前端编了进去',
      );
    }
    if (mustNotHave('clip9-no-embedded-frontend')) {
      problems.push(
        'linux-noui 里写着「不许有占位标记」—— 那是 `linux` 那格的断言（照抄过来了？）。' +
          '这一格正好相反：占位页就是它的正常形态',
      );
    }
    // ③ 反向：真前端不许在。
    if (!mustNotHave('id="app"')) {
      problems.push(
        'linux-noui 没有断言「不许有 id="app"」—— 那一条是「这一份里没有真前端」的唯一证据',
      );
    }
    if (mustHave('id="app"')) {
      problems.push('linux-noui 里写着「必须有 id="app"」—— 那等于要求它带界面');
    }
    // ④ 版本与 doc 与其它发货路径一视同仁（分离部署照样要报对版本、照样要用文档转换）。
    for (const [needle, why] of [
      ['CLIP9_VERSION', '版本号没注入（会回落成 Cargo.toml 的 0.1.0）'],
      ['/convert/{uuid}', '没带 doc feature'],
    ]) {
      if (!job.includes(needle)) {
        problems.push(`linux-noui 少了 ${needle} —— ${why}`);
      }
    }
  }

  // ⑤ 产物名与两处清单对得上：`publish` 只取 `clip9-cli-*`，`assets` 还要逐个点名。
  const assets = rel === null ? null : jobBlock(rel, 'assets');
  if (assets === null) {
    problems.push(`读不到 ${RELEASE} 里的 assets job`);
  } else {
    for (const target of ['linux-x86_64', 'linux-aarch64', 'linux-armv7']) {
      const name = `clip9-cli-noui-\${tag}-${target}.tar.gz`;
      if (!assets.includes(name)) {
        problems.push(
          `assets 的期望清单里没有 ${name} —— 那一份发不出去也不会有人发现` +
            '（`action-gh-release` 少传一个文件是「成功」的）',
        );
      }
    }
    // ⚠️ 名字必须以 `clip9-cli-` 开头，否则 `publish` 的 pattern 取不到它。
    //    直接拿 assets 里那三行反着验，比在这里另抄一条规则可靠。
    const notCli = [...assets.matchAll(/"(clip9-[a-z-]*)-?\$\{tag\}-linux-(?:x86_64|aarch64|armv7)\.tar\.gz\|[^"]*noui[^"]*"/g)];
    for (const match of notCli) {
      if (match[1] !== 'clip9-cli-noui' && match[1] !== 'clip9-cli') {
        problems.push(`noui 的产物名以 ${match[1]} 开头 —— publish 的 pattern 是 clip9-cli-*`);
      }
    }
  }

  if (!problems.length) ok(label);
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 17：Docker 的 noui 变体与 `ALLOW_ORIGINS` 三处对齐（2026-10-20）────────
//
// ⚠️★ 这条盯的是**跨文件的一串字符串**，而它们断掉的症状各不相同：
//
//   · `Dockerfile` 里那个包名（`clip9-cli-noui`）与 release 产物名不一致 → 镜像构建时
//     `wget` 404，**这条会响**（构建失败），所以它只是顺带钉住；
//   · `release.yml` / `docker.yml` 的 noui 标签写错（比如漏了 `-noui`）→ 两个变体互相覆盖，
//     `docker pull clip9:latest` 可能拿到**没有界面**的那一份 —— **完全静默**，用户打开网页
//     只看到一页「这个二进制没带界面」，还以为是打包坏了；
//   · `:noui` 在预发布时也推 → `docker pull clip9:noui` 从正式版悄悄变成 beta（与 latest 同一条规矩）；
//   · `entrypoint.sh` 不再把 `ALLOW_ORIGINS` 写进 `allowOrigins` → 分离部署的前端被 CORS 拦，
//     而日志里一个字都没有（配置里看起来就是没配）。
{
  const label = 'Docker 的 noui 变体与 ALLOW_ORIGINS 三处对齐';
  const problems = [];

  // ① Dockerfile：按 `NOUI` 换包名
  const dockerfile = read('Dockerfile');
  if (dockerfile === null) {
    problems.push('读不到 Dockerfile');
  } else {
    if (!/ARG\s+NOUI\b/.test(dockerfile)) {
      problems.push('Dockerfile 里没有 `ARG NOUI` —— noui 变体没有开关');
    }
    if (!/PKG="clip9-cli-noui"/.test(dockerfile)) {
      problems.push(
        'Dockerfile 里没有把包名切到 `clip9-cli-noui` —— 那个 `wget` 一定 404',
      );
    }
    // ⚠️ 装进镜像后**仍然叫** `clip9-cli`：entrypoint 与 HEALTHCHECK 都认这个名字。
    if (!/mv\s+"?\/tmp\/\$\{PKG\}/.test(dockerfile)) {
      problems.push('Dockerfile 没有把 `${PKG}` 那个二进制挪成统一名字 —— entrypoint 会找不到它');
    }
  }

  // ② release.yml 的 docker job：两套标签 + 两次构建
  const rel = read(RELEASE);
  const job = rel === null ? null : jobBlock(rel, 'docker');
  if (job === null) {
    problems.push(`读不到 ${RELEASE} 里的 docker job`);
  } else {
    if (!/tags:\s*\$\{\{\s*steps\.tags\.outputs\.tags\s*\}\}/.test(job)) {
      problems.push('release.yml 的 docker job 里找不到带界面那份的 `tags`');
    }
    if (!/tags:\s*\$\{\{\s*steps\.tags\.outputs\.tags_noui\s*\}\}/.test(job)) {
      problems.push('release.yml 的 docker job 里没有用 `tags_noui` 的那次构建 —— noui 镜像没推');
    }
    if (!/NOUI=1/.test(job)) {
      problems.push('release.yml 的 docker job 没有传 `NOUI=1` —— 第二次构建出来的还是带界面的');
    }
    // ⚠️ 起点要**跳过 `tags_noui<<EOF` 这几个字**再找收尾的 `EOF`：从标记本身开始找的话，
    //    第一个 `EOF` 就在标记里（`<<EOF`），切出来是空串 —— 判据会对着空段报「没有 -noui」。
    //    （2026-10-20 第一次写就是这么错的。）
    const nouiMarker = 'tags_noui<<EOF';
    const nouiStart = job.indexOf(nouiMarker);
    const nouiEnd = nouiStart < 0 ? -1 : job.indexOf('EOF', nouiStart + nouiMarker.length);
    const body = nouiStart >= 0 && nouiEnd > 0 ? job.slice(nouiStart + nouiMarker.length, nouiEnd) : '';
    if (!body.includes('-noui')) {
      problems.push('`tags_noui` 里没有 `:<tag>-noui`');
    }
    // ⚠️ `:noui` 必须排在 `PRERELEASE` 那道判断**之后**（= 正式版才推），
    //    否则 beta 会顶掉正式版的 `noui` 标签。
    const plainNoui = body.indexOf(':noui');
    if (plainNoui >= 0 && body.indexOf('PRERELEASE') > plainNoui) {
      problems.push('`tags_noui` 里的 `:noui` 落在预发布判断之前 —— beta 会顶掉正式版的那个标签');
    }
  }

  // ③ docker.yml（手动补镜像）：要有 variant 输入与两次构建
  const manual = read('.github/workflows/docker.yml');
  if (manual === null) {
    problems.push('读不到 .github/workflows/docker.yml');
  } else {
    for (const [needle, why] of [
      [/options:\n(?:\s+-\s+\w+\n)*?\s+-\s+noui/, '没有 `noui` 这个 variant 选项 —— 手动补镜像时做不出 noui'],
      [/NOUI=1/, '没有传 `NOUI=1`'],
      [/tags_noui/, '没有用 `tags_noui`'],
    ]) {
      if (!needle.test(manual)) {
        problems.push(`docker.yml ${why}`);
      }
    }
  }

  // ④ entrypoint：`ALLOW_ORIGINS` → 配置里的 `allowOrigins`
  const entry = read('entrypoint.sh');
  if (entry === null) {
    problems.push('读不到 entrypoint.sh');
  } else {
    if (!entry.includes('ALLOW_ORIGINS')) {
      problems.push('entrypoint.sh 里没有 `ALLOW_ORIGINS` —— Docker 用户配不了跨源来源');
    }
    // ⚠️ 键名写错（`allow_origins` / `allowedOrigins`）= 服务端 serde 不认识 → 静默当成没配。
    if (!/"allowOrigins":\s*\$\{ALLOW_ORIGINS_JSON\}/.test(entry)) {
      problems.push(
        'entrypoint.sh 生成的 JSON 里没有 `"allowOrigins": ${ALLOW_ORIGINS_JSON}` —— ' +
          '键名写错时服务端会静默忽略（serde 的 `default`）',
      );
    }
    // ⚠️★ 2026-10-28：容器**可以**以非 root 跑（NAS 上的 PUID 映射、fnOS 的 fpk 用
    // `run-as: package`），而 `/app/server-node` 归 root —— 那时 `cat > config.json` 会
    // `Permission denied`，**而 shell 的重定向失败不会中止脚本**：服务端拿默认配置起来，
    // 密码 / 限额 / TLS 一条都没生效（实测 `auth: false`）。两条一起守：
    //   ① 写不进去就落到数据目录（挂载卷，可写）；
    //   ② 真写不出来就 `exit 1`，不许「起来了、但没密码」。
    if (!/\[ ! -w "\$\(dirname "\$\{CONFIG_FILE\}"\)" \]/.test(entry)) {
      problems.push(
        'entrypoint.sh 没有探「配置目录可不可写」—— 非 root 跑时配置写不进去，' +
          '而重定向失败不会中止脚本，服务端会拿默认配置起来（没密码）',
      );
    }
    if (!/CONFIG_FILE="\$\{DATA_DIR\}\/config\.json"/.test(entry)) {
      problems.push('entrypoint.sh 没有把配置回落到 `${DATA_DIR}/config.json`（非 root 时无处可写）');
    }
    if (!/if \[ ! -f "\$\{CONFIG_FILE\}" \]; then[\s\S]{0,400}?exit 1/.test(entry)) {
      problems.push(
        'entrypoint.sh 写完配置后没有「文件不存在就 exit 1」的收口 —— ' +
          '带密码的部署「起来了、但没密码」比起不来危险得多',
      );
    }
  }

  // ⑤ 文档：这些说明得有人写出来，不然只能靠读 entrypoint / Dockerfile。
  // ⚠️ 2026-12 起文档从 README 收拢到 `site/` 的 VitePress 文档站（README 只做入口），
  // 所以判据改成读文档源，README 只要求指到文档站。
  const readme = read('README.md');
  if (readme === null) {
    problems.push('读不到 README.md');
  } else if (!/jonnyan404\.github\.io\/clip9\/docs/.test(readme)) {
    problems.push('README 没有链接到文档站（jonnyan404.github.io/clip9/docs）—— 安装说明在文档里');
  }
  const docSources = [
    'site/install/index.md',
    'site/install/docker.md',
    'site/install/nas.md',
    'site/install/openwrt.md',
    'site/install/https.md',
    'site/install/config.md',
    'site/install/troubleshoot.md',
  ];
  const docParts = docSources.map((rel) => ({ rel, text: read(rel) }));
  for (const { rel, text } of docParts) {
    if (text === null) problems.push(`读不到文档源 ${rel}`);
  }
  const docs = docParts.map((part) => part.text ?? '').join('\n');
  if (!docs.includes('ALLOW_ORIGINS')) {
    problems.push('文档里没有 `ALLOW_ORIGINS`（Docker 用户找不到这个开关）');
  }
  if (!/\bnoui\b/.test(docs)) {
    problems.push('文档里没有提 `noui` 镜像标签');
  }
  // ⚠️ NAS 那一节是 2026-10-28 加的（飞牛 fnOS 的评估结论）：它同时是**唯一**写着
  // 「PWA 要 HTTPS」「反代要放行 WebSocket」「数据目录别放系统盘」这三条的地方 ——
  // 掉了不会有任何报错，只会有人照着旧文档装完发现装不成 PWA。
  if (!/fnOS/.test(docs)) {
    problems.push('文档里没有 NAS（飞牛 fnOS）一节');
  }

  if (!problems.length) ok(label);
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 18：两条 CF 部署工作流的**自动触发范围**一致，且覆盖前端与 Worker（2026-10-26）
//
// ⚠️★ 2026-10-26 这两条从「纯手动」改成「推 main 命中路径就自动部署」。改完之后的失效方式是
// **静默**的，而且两种都不报错：
//
//   · `paths` **少了**一条（比如漏了 `cloudflare/d1/**`）→ 改 schema 的那次 push **不部署**，
//     CI 一片绿、站也还在跑旧版，谁也不会去看 Actions；
//   · 两条工作流的 `paths` **不一致** → 生产更新了、演示站没更新（或反过来），
//     而两边都是绿的。演示站存在的意义就是「跟着 main」，漂了就没意义了。
//
// 另外两条也一起钉住：`workflow_dispatch` 要留着（改了 secret 得能手动重跑）；
// `concurrency` 必须是**排队**（`cancel-in-progress: false`）——
// 两次 `wrangler deploy` 并行时先跑完的是旧内容，而 `true` 会在上传中途掐掉一次。
{
  const label = '两条 CF 部署工作流的自动触发范围一致，且覆盖前端与 Worker';
  const problems = [];

  const PROD = '.github/workflows/deploy-cloudflare.yml';
  const DEMO = '.github/workflows/deploy-cloudflare-demo.yml';

  // ⚠️ 必须出现在 `paths` 里的那几条（各自代表一类会改变线上内容的输入）。
  const REQUIRED = [
    'web/**',
    'cloudflare/workers/**',
    'cloudflare/d1/**',
    'cloudflare/*.mjs',
    'cloudflare/*.json',
  ];

  /**
   * 取 `on.push.paths` 的条目。
   * ⚠️ 读不到 / 读不全都返回 `null`（**不是**空数组）—— 空数组会被当成「这条没配」，
   * 与「格式变了、我没解析出来」长得一样，那就把真正的原因盖掉了。
   */
  const pushPaths = (text) => {
    const lines = text.split('\n');
    const at = lines.findIndex((l) => /^on:\s*$/.test(l));
    if (at < 0) return null;
    let i = at + 1;
    for (; i < lines.length; i += 1) {
      if (/^\S/.test(lines[i])) return null; // `on:` 段结束，压根没有 push
      if (/^ {2}push:\s*$/.test(lines[i])) break;
    }
    if (i >= lines.length) return null;
    i += 1;
    for (; i < lines.length; i += 1) {
      if (/^ {2}\S/.test(lines[i])) return null; // push 的下一个兄弟键 → 没配 paths
      if (/^ {4}paths:\s*$/.test(lines[i])) break;
    }
    if (i >= lines.length) return null;
    const out = [];
    for (i += 1; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line.trim()) continue;
      if (line.trim().startsWith('#')) continue; // 夹在条目中间的说明
      const item = line.match(/^ {6}-\s*'([^']+)'\s*$/);
      if (!item) break; // 不是条目了（或格式变了）→ 别猜，让下面判红
      out.push(item[1]);
    }
    return out.length ? out : null;
  };

  /** `on:` 下面有没有 `workflow_dispatch`。 */
  const hasDispatch = (text) => /^ {2}workflow_dispatch:\s*$/m.test(text);

  /** `concurrency.cancel-in-progress` 的值；没有这个键返回 `'absent'`。 */
  const cancelInProgress = (text) => {
    const block = text.match(/^concurrency:\n([\s\S]*?)(?=^\S)/m);
    if (!block) return null;
    const m = block[1].match(/cancel-in-progress:\s*(\S+)/);
    return m ? m[1] : 'absent';
  };

  const lists = {};
  for (const file of [PROD, DEMO]) {
    const text = read(file);
    if (text === null) {
      problems.push(`读不到 ${file}`);
      continue;
    }

    const paths = pushPaths(text);
    if (paths === null) {
      problems.push(
        `${file} 读不到 \`on.push.paths\` —— 自动部署的触发范围没了（或者格式变了，这条判据看不懂）`,
      );
    } else {
      lists[file] = paths;
      if (!paths.includes(file)) {
        problems.push(`${file} 的 paths 里没有它自己 —— 改工作流本身不需要重新部署吗`);
      }
      for (const need of REQUIRED) {
        if (!paths.includes(need)) {
          problems.push(
            `${file} 的 paths 少了 \`${need}\` —— 改这类文件时**不会部署**，而且没有任何提示`,
          );
        }
      }
    }

    if (!/^ {2}push:\n(?:[\s\S]*?)^ {4}branches:\s*\[main\]/m.test(text)) {
      problems.push(`${file} 的 push 没有限定 \`branches: [main]\` —— 推别的分支也会部署`);
    }

    if (!hasDispatch(text)) {
      problems.push(`${file} 没有 workflow_dispatch —— 改了 secret 之后没法手动重跑`);
    }

    const cancel = cancelInProgress(text);
    if (cancel === null) {
      problems.push(`${file} 没有 concurrency —— 两次部署会并行，先跑完的那次是旧内容`);
    } else if (cancel !== 'false') {
      problems.push(
        `${file} 的 concurrency.cancel-in-progress 是 \`${cancel}\` —— 必须是 false（排队），` +
          '否则会在上传中途掐掉一次部署',
      );
    }
  }

  // ⚠️ 两边**逐条对齐**（去掉「它自己」那一条）：演示站与生产站跟着同一次 push 走。
  if (lists[PROD] && lists[DEMO]) {
    const norm = (arr) =>
      arr
        .filter((p) => !p.startsWith('.github/workflows/'))
        .slice()
        .sort()
        .join('\n');
    const a = norm(lists[PROD]);
    const b = norm(lists[DEMO]);
    if (a !== b) {
      const onlyProd = lists[PROD].filter(
        (p) => !p.startsWith('.github/workflows/') && !lists[DEMO].includes(p),
      );
      const onlyDemo = lists[DEMO].filter(
        (p) => !p.startsWith('.github/workflows/') && !lists[PROD].includes(p),
      );
      problems.push(
        '两条工作流的 paths 不一致（同一次 push 只有一个站更新）：\n' +
          `      只有生产有：${onlyProd.join(' / ') || '（无）'}\n` +
          `      只有演示有：${onlyDemo.join(' / ') || '（无）'}`,
      );
    }
  }

  if (!problems.length) ok(label);
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 部署入口必须走重试包装 ──────────────────────────────────────────────────
//
// ⚠️★ 2026-10-29：`assets-upload-session` 开始间歇性返回 HTTP 500 / `code: 10013`
//    （Cloudflare 侧故障 —— 最小 1 个文件的 manifest 也 500，升级 wrangler 到 4.155
//    同样中招，见 workers-sdk #16447 / #16517）。唯一有效的对策是**退避重试**，
//    而那条策略只在 `cloudflare/deploy-retry.mjs` 里维护一份。
//
// 所以三个部署入口都得走它，且不能留一条裸 `wrangler deploy`（裸调 = 抽一次风就得
// 手动重跑一次，而且失败信息里看不出该不该重跑）。
// ⚠️ 判之前要**剥掉注释**：注释里提到「别直接 wrangler deploy」是正常的，不剥就会
//    被自己那句说明满足（这条判据就永远绿了）。
{
  const label = '三个部署入口都走 deploy-retry.mjs（10013 只能靠重试）';
  const problems = [];
  const WRAPPER = 'deploy-retry.mjs';
  // 上面那条判据里的 PROD / DEMO 是块作用域，这里重新取一次。
  const ENTRIES = ['.github/workflows/deploy-cloudflare.yml', '.github/workflows/deploy-cloudflare-demo.yml'];

  if (read('cloudflare/deploy-retry.mjs') === null) {
    problems.push('缺 cloudflare/deploy-retry.mjs —— 重试策略没有落点');
  }

  /** 去掉行内注释，避免判据被说明文字满足。 */
  const stripComments = (text) =>
    text
      .split('\n')
      .map((line) => line.replace(/(^|\s)#.*$/, ''))
      .join('\n');

  /**
   * 有没有**真的在调** `wrangler deploy`。
   * ⚠️ 只认「命令位」：行首、`$(`、`&&`、`||`、`;`、`|` 之后，可带 `npx`。
   *    不能直接搜 `wrangler deploy` —— 错误文案（`error "wrangler deploy 失败…"`）
   *    里也会出现这几个字，那样判据会被一句人话打红，最后只能去改文案迁就它。
   */
  const callsWranglerDeploy = (text) =>
    text
      .split('\n')
      .some((line) => /(^|[|&;(]\s*)(npx\s+)?wrangler\s+deploy\b/.test(line.trim()));

  /** 取 `- name: 部署 Worker` 这一步的正文（到下一个 step 为止）。 */
  const deployStep = (text) => {
    const m = text.match(/^ {6}- name: 部署 Worker\n([\s\S]*?)(?=^ {6}- |(?![\s\S]))/m);
    return m ? m[1] : null;
  };

  for (const file of ENTRIES) {
    const text = read(file);
    if (text === null) continue;

    const step = deployStep(text);
    if (step === null) {
      problems.push(`${file} 里找不到 \`- name: 部署 Worker\` 这一步`);
      continue;
    }
    const body = stripComments(step);
    if (!body.includes(WRAPPER)) {
      problems.push(`${file} 的部署步骤没走 ${WRAPPER} —— 10013 会直接把整条流水线打红`);
    } else if (callsWranglerDeploy(body)) {
      problems.push(`${file} 的部署步骤里还留着裸 \`wrangler deploy\` —— 那一行没有重试`);
    }
  }

  const sh = read('cloudflare/deploy.sh');
  if (sh === null) {
    problems.push('读不到 cloudflare/deploy.sh');
  } else {
    const body = stripComments(sh);
    if (!body.includes(WRAPPER)) {
      problems.push(`cloudflare/deploy.sh 还是直接调 wrangler deploy —— 本地这条路径没有重试`);
    } else if (callsWranglerDeploy(body)) {
      problems.push('cloudflare/deploy.sh 里还留着裸 `wrangler deploy`');
    }
  }

  if (!problems.length) ok(label);
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 判据 19：macOS 桌面端带本地网络用途说明，且 app 走 ad-hoc 签名 ─────────────
//
// ⚠️★ 2026-12-29 issue #3：macOS 14+ 访问局域网要先过「本地网络」授权。没有
//    `NSLocalNetworkUsageDescription` 时系统**不弹窗、直接拒绝** —— 用户看到的是
//    `连不上：IO error: No route to host (os error 65)`，而同一台机器上 curl 正常。
//    v0.6.0 的 macOS 包就是这样：Info.plist 里没有这条，而且主程序只被 linker 做了
//    ad-hoc 签名（`Info.plist=not bound`），系统无法把它和授权关联。
//
// 这一条钉三处（改任意一处都会让问题悄悄回来）：
//   ① `rust/crates/desktop/Info.plist` 里有非空的 `NSLocalNetworkUsageDescription`；
//   ② `tauri.macos.conf.json` 里 `bundle.macOS.signingIdentity` 是 `-`（ad-hoc 签名
//      会绑定 Info.plist；不写就回到 linker 签名，授权还是关联不上）；
//   ③ `release.yml` 的 desktop job 在打包前先给 sidecar 做 ad-hoc 签名 —— 不签的话
//      Tauri 签 app 时会报 `code object is not signed at all In subcomponent`；
//   ④ 打包后在 macOS 产物上再验一次（Info.plist 的 key 在、`codesign --verify --deep`
//      通过、签名绑住了 Info.plist）—— 只查源码配置会被「配置改了但没进产物」骗过。
{
  const label = 'macOS 桌面端带本地网络用途说明，且 app / sidecar 走 ad-hoc 签名';
  const problems = [];

  const plist = read('rust/crates/desktop/Info.plist');
  if (plist === null) {
    problems.push('读不到 `rust/crates/desktop/Info.plist` —— macOS 14+ 会静默拒绝局域网连接（issue #3）');
  } else if (!/<key>\s*NSLocalNetworkUsageDescription\s*<\/key>/.test(plist)) {
    problems.push('`Info.plist` 里没有 `NSLocalNetworkUsageDescription` —— macOS 14+ 不会弹本地网络授权，直接 EHOSTUNREACH');
  } else {
    const value = /<key>\s*NSLocalNetworkUsageDescription\s*<\/key>\s*<string>([^<]*)<\/string>/.exec(plist)?.[1]?.trim() ?? '';
    if (!value) {
      problems.push('`Info.plist` 里的 `NSLocalNetworkUsageDescription` 是空的 —— 系统会显示一句空白说明');
    }
  }

  const macConfRaw = read('rust/crates/desktop/tauri.macos.conf.json');
  if (macConfRaw === null) {
    problems.push('读不到 `rust/crates/desktop/tauri.macos.conf.json` —— macOS 的 ad-hoc 签名配置没有落点');
  } else {
    try {
      const conf = JSON.parse(macConfRaw);
      const identity = conf?.bundle?.macOS?.signingIdentity;
      if (identity !== '-') {
        problems.push(
          `\`tauri.macos.conf.json\` 的 \`bundle.macOS.signingIdentity\` 是 ${JSON.stringify(identity)}，不是 \`-\` —— ` +
            '不显式做 ad-hoc 签名时主程序只有 linker 签名，`Info.plist=not bound`，本地网络授权关联不上（issue #3）',
        );
      }
    } catch (error) {
      problems.push(`\`tauri.macos.conf.json\` 解析不了：${error.message}`);
    }
  }

  const desk = release === null ? null : jobBlock(release, 'desktop');
  if (desk === null) {
    problems.push('读不到 `release.yml` 的 `desktop` job');
  } else {
    const stepAt = /codesign\s+--force\s+--sign\s+-[^\n]*rust\/crates\/desktop\/binaries\/clip9-server/.test(desk)
      ? desk.search(/codesign\s+--force\s+--sign\s+-[^\n]*rust\/crates\/desktop\/binaries\/clip9-server/)
      : -1;
    const buildAt = desk.indexOf('tauri-apps/tauri-action@');
    if (stepAt < 0) {
      problems.push('`desktop` job 里没有给 sidecar 做 ad-hoc 签名（`codesign --force --sign - …clip9-server`）—— Tauri 会报 code object is not signed at all');
    } else if (buildAt >= 0 && stepAt > buildAt) {
      problems.push('sidecar 签名排在 `tauri-action` 之后 —— 打包时 sidecar 还没签，Tauri 会直接失败');
    }
    const verifyAt = desk.indexOf('验证 macOS 产物的本地网络用途说明与签名');
    if (verifyAt < 0) {
      problems.push('`desktop` job 里没有在打包后验证 macOS 产物的 Info.plist / 签名');
    } else if (buildAt >= 0 && verifyAt < buildAt) {
      problems.push('macOS 产物验证排在 `tauri-action` 之前 —— 那时产物还没生成');
    }
  }

  if (!problems.length) ok(label);
  if (problems.length) fail(label, problems.join('\n    '));
}

// ── 输出 ────────────────────────────────────────────────────────────────────

if (failures.length) {
  console.log('');
  for (const { label, detail } of failures) {
    console.error(`✗ ${label}\n    ${detail}`);
  }
  console.error(`\n✗ ${failures.length} 条判据没过。`);
  process.exit(1);
}
console.log(`\n✓ 工作流之间的跨文件约定自检通过（${okCount} 条判据）。`);
