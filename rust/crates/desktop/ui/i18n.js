/*
  界面文案的字典 + `data-i18n*` 的刷写器。**只做这一件事**。

  # ⚠️ 为什么单独一个文件、而且是普通脚本（不是 module）

  和 `boot.js` 同一个理由：`app.js` 是普通脚本（不是 module），而**普通脚本共用一个
  全局词法作用域** —— 三份里的顶层 `const` 撞名会让**后解析的那一份整个不执行**
  （判据 11 钉着这件事）。所以这里所有东西都包在 IIFE 里，只往 `window` 上挂一个 `I18N`。

  ⚠️ 它**必须排在 `app.js` 前面**（都是 `defer`，按文档顺序执行）——
  `app.js` 一上来就要 `I18N.apply(document)`。

  # ⚠️★ 两类键，一条判据把它们分开

  这份字典里**同时**有两种键，看起来不整齐，但这是**故意**的：

  | 哪来的 | 键长什么样 | 为什么 |
  |---|---|---|
  | `index.html` 里写死的静态文案 | **中文原文本身**（如 `'添加房间'`） | 原文就是源语言。再给它起一个 `side.add` 之类的名字，等于把中文抄第二遍，而**两份一定会漂**（改了文案忘了改键 = 译文悄悄失效）。gettext 那一系就是这么做的 |
  | **壳（Rust）下发的**句子（item 3b） | 符号（如 `'desktop.problem.icon'`） | ⚠️★ **Rust 侧不许拼中文**。拼了就没法翻（翻的是「句子」，不是「拼出来的那一份」），而且拼出来的中文和界面上的中文会各说各话。所以那边只发 key + 参数，句子在这份字典里 |

  ⚠️★ 判据 14 就是照这条分的：**键里有中文 → 只要求 `en` 有译文**（`zh` 回落到键本身）；
  **键里没有中文 → `zh` 和 `en` 都必须有**。于是「Rust 拼了中文」
  （在 `zh` 里缺一条符号键）和「改了文案忘了补译文」（`en` 里缺一条）都会当场变红。
  ⚠️★ 判据 17 是这条的补集：**壳发出去的每一个键都得在这两份字典里**（抠的是
  `Msg::key("…")` 那个形态）—— 上面那条只保证「字典自己一致」，不保证「壳要的那条在不在」。

  # ⚠️★ 两份渲染器，一份夹具

  `t()` 是给**页面自己**的句子用的；壳递过来的「一句话」（`{key, params}`）走 [`say`] ——
  它多一步**参数渲染**（字符串 / 整份列表 / 另一句话，见 `clip9_client::ParamValue`）。

  ⚠️★ 而**壳那边也有一份一模一样的渲染器**（`rust/crates/desktop/src/shell_text.rs`）：
  系统通知、托盘菜单、系统文件对话框的标题都是**操作系统画的**，页面碰不到它们，
  所以那几句只能由壳自己查表。⚠️ 两份实现一定会漂，钉住它们的是**同一份夹具**：
  `rust/crates/desktop/tests/fixtures/say-cases.json` —— 页面侧就是这里的 `say`（判据 18 跑它），
  壳侧是 `shell_text.rs` 测试模块里的 `the_fixture_renders_the_same_on_this_side`。
  ⚠️ 那两半**都要在**：只跑一边的话，漂掉的正好可能是另一边（变异验证过：把壳里那个
  分隔符写死成「、」，JS 这一侧的判据 18 照样全绿）。加一种参数形状就得往夹具里加一条，
  **两边一起变红才算数** —— 「两边代码看起来一样」不是判据。

  # ⚠️★ 三级回落，缺键时**故意画得难看**

  `t(key)` = `DICTS[当前语种][key]` → `DICTS[源语言][key]` → **`key` 本身**。
  最后那一级是故意的：缺键时屏幕上直接印着那句话的键（符号键就是 `desktop.problem.icon`），
  一眼就知道该补哪条 —— 比空白、比「英文里混着中文」都好找。⚠️ 中文用户永远走不到第三级。

  # ⚠️★ 为什么 `pending` 只对**非源语言**贴

  译文是 `defer` 之后才刷的，所以英文用户会先看到一屏中文再变成英文（在 WKWebView 里
  这不是理论问题：`boot.js` 存在的原因就是「第一次绘制早于 `defer` 脚本」）。
  做法是 `boot.js` 在**源语言之外**贴 `data-i18n="pending"`，样式表把 `.win` 藏起来
  （`visibility: hidden`），刷完再摘掉。

  ⚠️★ **中文用户永远不贴这个属性** —— 他看到的本来就是成品，没有可闪的东西。
  这一条同时是**失败安全**：要是 `i18n.js` 压根没跑起来，中文用户照常用，
  英文用户看到的是中文（难看，但看得见），**而不是一扇永远空白的窗口**。
*/

(() => {
  /** 存语种的键。
   *
   * ⚠️★ `boot.js` 里**也有一份**（它要先读，见那边的模块注释），判据 10 会比对两边。
   * ⚠️ 名字故意和 SPA 那边一样（`web-vue3` 也是 `localStorage['locale']`）——
   * 两者是**不同的 origin**（桌面主窗口是本地文件、SPA 在服务端端口上），存储**并不共享**，
   * 所以这里只是「同一个概念用同一个名字」，不是契约。
   */
  const LOCALE_KEY = 'locale';

  /** 源语言：`index.html` 里写死的那一份中文就是它。
   *  ⚠️★ 它同时是「哪些键不需要自己有一条」的判据 —— 见文件头那张表。 */
  const SOURCE = 'zh';

  /** 支持的语种。
   *  ⚠️★ 这个数组是**唯一**一份（`boot.js` 里只认一个具体值，判据 14 会把那个值
   *  拿来这里找，并要求它**不是** `SOURCE`）。 */
  const LOCALES = ['zh', 'en'];

  /**
   * 两份字典。
   *
   * ⚠️ 写的时候守三条：
   *   1. **句子整条进字典**，别拆成「前半句 + 后半句」两个键去拼 —— 那是翻译最常见的坑
   *      （词序不同，拼出来的英文一定别扭）。⚠️ 例外只有一类：句子中间夹着**活元素**
   *      （值由 JS 填，如 `#cfg-textlimit-max`）或夹着 `.sq` 勾选框时只能拆，
   *      那种地方在 `index.html` 里有注释。拆出来的每一片**都是一段**，按 DOM 顺序拼起来
   *      必须还是一句通顺的话 —— 所以**空白要带在片内**（英文少一个空格就是 `reads itwith`）。
   *   2. **参数用 `{名字}`**（如 `{n}` / `{name}`），不要用 `%s` —— 替换是简单的
   *      「按名字找」，`%s` 连着出现两次时没法区分。
   *   3. ★ 标点**必须留在键里**。`。` `（` 这些要是写在键外面（`</b>。` 这种），
   *      英文界面里就会印出一个中文句号。⚠️★ 这条**不是靠自觉**：判据 15 会去找
   *      「没挂 `data-i18n` 的中文标点」（2026-09-28 从「只查表意文字」扩到「连标点一起查」，
   *      起因就是这里 - 修之前有 7 处 `</b>。`）。
   */
  const DICTS = {
    zh: {
      // ⚠️ 这张表里**只有符号键**（键里没有中文的那些）。
      //    静态文案的键就是中文原文，走「回落到键本身」那条路，这里不用抄第二遍。

      // ── 侧栏：按钮的悬停提示（句子随状态变，`data-i18n-title` 表达不了二选一）──
      'side.theme.tip.dark': '切到深色模式',
      'side.theme.tip.light': '切到浅色模式',
      // 「这个站点的网页视图」那一块（壳探测完回的原因键，见 commands.rs 的 probe_site）
      'spaProbeBadAddress': '这个房间的服务端地址不是 http(s)，没法嵌网页',
      'spaProbeUnreachable': '连不上那台服务端（超时或不可达）',
      'spaProbeNotClip9': '那台服务端没有可嵌入的网页版 —— 请把它更新到 clip9',
      'side.collapse.tip': '收起侧栏',
      'side.expand.tip': '展开侧栏',
      'side.lang.tip': '切换界面语言（当前中文）',
      // ⚠️ 语言自称（`EN` / `中`）在中英两份里**都一样**，但还是两边都写：
      //    判据 14 的规矩是「键里没中文 ⇒ 两份都要有」，为了省这两行去给它开例外不值得。
      'EN': 'EN',
      '中': '中',
      // ── 壳下发的「配置有毛病」列表之间的分隔符（item 3b 之后列表本身也是 key）──
      'problem.sep': '，',
      // ⚠️ 本地服务端那一页「正在做…」：`label` 是 `t('重启')` / `t('停止')`，拼出来的。
      //    ⚠️★ 它是**符号键**（键里没有汉字，只有省略号）—— 所以中文这份也得有一条。
      '{label}…': '{label}…',

      // ── ★ 房间图标那一格的「自动」项（2026-09-29）──
      //    ⚠️★ 它**必须**是符号键，不能用中文原文 `'自动'` 当键：那个键在英文那份里
      //    已经占给了**卡片上那个定时标签**（`'自动': 'Scheduled'`）。两处共用一个键
      //    的后果是「图标那一项在英文界面里写成 Scheduled」—— 而它**不报错**：
      //    两边查的是同一个键，字典也真的有那一条。
      //    ⚠️ 这是「中文原文即键」这套规矩唯一咬人的地方：**同一个中文词有两种意思**。
      //    所以这里退回符号键（键里没有汉字 ⇒ 两份都要有，判据 14 两边都管）。
      'room.iconAuto': '自动',

      // ── ★ 列表参数的分隔符：**它是译文，不是常量** ──
      //    ⚠️★ 中文用顿号、英文用「逗号 + 空格」，所以它必须住在字典里。
      //    壳那边（`rust/crates/desktop/src/shell_text.rs` 的 `LIST_SEP_KEY`）查的是**同一个键**：
      //    写死在任一侧都等于「替另一种语言定了一个中国标点」。
      'list.sep': '、',
      // ── ★ 原样照搬的外来文本（`Msg::verbatim`）──
      //    ⚠️★ 模板**只有 `{text}`**、一个字都不加：这一条存在的意义就是「不翻」。
      //    加任何前缀都会把别人的话（服务端的一句 `message`、系统抛出来的原话、
      //    同步过来那段正文）变成我们的话，而**改文案不该动别人的字**。
      'verbatim': '{text}',
      'configNoRooms': '配置里一个房间都没有',
      'configRoomNoServer': '房间「{room}」没填服务端地址',
      'configRoomBadServer': '房间「{room}」的服务端地址不对：{reason}',
      'configRoomBadScheme': '房间「{room}」的地址用了 {scheme}，只支持 http/https',
      'configRoomDuplicate':
        '房间「{room}」和另一个房间指向同一台服务端的同一个房间（地址只差大小写或尾斜杠）—— 其中一个的状态不会更新',
      'configRoomEmojiIgnored': '房间「{room}」的图标「{emoji}」不像 emoji，已忽略',
      'configMultipleDownloads': '{count} 个房间同时开着下载：{rooms}',
      'configNotSaved': '配置没存下去：{reason}',
      'configUnreadable': '读配置文件失败（{path}）：{reason}',
      'configFileBroken': '配置文件不是合法 JSON（{path}）：{reason}',
      'configDirCreateFailed': '建目录失败（{path}）：{reason}',
      'configWriteFailed': '写配置失败（{path}）：{reason}',
      'configTempWriteFailed': '写临时文件失败（{path}）：{reason}',
      'configRenameFailed': '覆盖配置失败（{from} → {to}）：{reason}',
      'configSerializeFailed': '配置序列化失败：{reason}',
      'downloadDirNeedsDataDir': '「{path}」是相对路径，但拿不到数据目录',
      'downloadDirCreateFailed': '建下载目录失败（{path}）：{reason}',
      'serverAddressEmpty': '还没填服务端地址',
      'serverAddressUnparsable': '「{url}」不是能用的服务端地址：{reason}',
      'schemeChangeFailed': '把这个地址换成 {scheme} 失败了',
      'fileNameEmpty': '文件名是空的',
      'credentialHeaderInvalid': '凭据里不能有换行这类字符：{reason}',
      'localNetworkSettingsUnsupported': '只有 macOS 才有「本地网络」授权设置',
      'notConnectedToServer': '还没连上服务端',
      'connectingTo': '正在连 {room}…',
      'connected': '已连接',
      'serverTooOldNoWatermark': '连上了，但服务端太旧（没有水印）',
      'connectedButHistoryFailed': '已连接，但取不到历史：{reason}',
      'disconnectedWithReason': '已断开：{reason}',
      'connectFailed': '连不上：{reason}',
      // ⚠️ 握手超时（2026-10-07）：对端「连上了但不升级」时，界面必须**说出原因**，
      // 而不是永久停在「连接中」（见 `clip9_client::receiver` 的 `HANDSHAKE_TIMEOUT`）。
      'connectTimedOut': '连接超时（{seconds} 秒没有完成握手）',
      'connectNeedsCredentials': '服务端要凭据，但配置里没有或者不对：{detail}',
      'connectRejected': '服务端拒绝了这条连接：{detail}',
      'httpClientFailed': '建 HTTP 客户端失败：{reason}',
      'requestFailed': '请求失败：{reason}',
      'historyFailed': '取历史失败：{reason}',
      'historyNotJson': '历史不是合法 JSON：{reason}',
      'wsHandshakeBuildFailed': '拼 WebSocket 握手请求失败：{reason}',
      'wsReadFailed': '读 WebSocket 失败：{reason}',
      'wsPingFailed': 'ping 没有回来',
      'wsIdleTimeout': '{seconds} 秒没收到心跳',
      'clipboardUnavailable': '用不了系统剪贴板：{reason}',
      'clipboardWriteTextFailed': '把文本写进剪贴板失败：{reason}',
      'clipboardWriteFilesFailed': '把文件写进剪贴板失败：{reason}',
      'clipboardNoFiles': '剪贴板里没有文件',
      'downloadFailed': '下载失败：{reason}',
      'downloadReadFailed': '读下载内容失败：{reason}',
      'downloadWriteFailed': '写文件失败（{path}）：{reason}',
      'revealFailed': '存下来了，但没能把它在文件管理器里显示出来（{path}）：{reason}',
      'uploadChunkNoUuid': '服务端没给分片上传的编号 —— 这一份没能开始传',
      'fileEntryNoCache': '这条文件记录里没有 cache 字段',
      'uploadTextEmpty': '剪贴板里的文本是空的',
      'uploadImageEmpty': '这张图片是空的',
      'uploadFileListEmpty': '没有文件可发',
      'uploadBadFileName': '这个路径没有文件名，发不了：{path}',
      'uploadFileUnreadable': '读不了这个文件（{path}）：{reason}',
      'uploadFileTooLarge': '文件 {size}，超过上限 {limit}',
      'uploadSkippedContentKind': '这类内容按配置不发（去「↑ 方向与内容」里开）',
      'uploadSkippedNoRoom': '没有房间开着「↑」（去侧栏开一个）',
      'uploadNothingSent': '什么都没发出去',
      'uploadSentToRooms': '已发到 {count} 个房间',
      'uploadSomeFailed': '{payloads} 份内容里有 {failed} 份没发成：{reasons}',
      'uploadAllRoomsFailed': '{count} 个房间全部失败：{reasons}',
      'roomScopedFailure': '{room}：{text}',
      'payloadText': '文本「{text}」',
      'payloadFile': '文件「{name}」（{bytes} 字节）',
      'trayOpen': '打开主窗口',
      'trayCheckUpdate': '检查更新',
      // ⚠️ 「资源占用」那一块的两个**符号键**（表头与磁盘那一行）。
      // 它们在两种语种里都得有，否则屏幕上直接印 `CPU` 这样的键名。
      'CPU': 'CPU',
      // ⚠️ 下面这几条是**更新**那一路的句子。`{reason}` 是插件给的英文原文（技术细节），
      // 当参数传进来 —— 与 `serverSpawnFailed` 同一个形状。
      'updateCheckFailed': '检查更新失败：{reason}',
      'updateInstallFailed': '更新失败：{reason}',
      // ⚠️ 这句是**崩溃循环**兜底：装完之后连开三次都没用成。
      // 它要同时说清「哪一版」与「现在停在哪」—— 只说「更新失败」的话，
      // 用户不知道该躲开哪一版，也不知道现在这一版还能不能用。
      'updateRolledBack': '更新到 v{version} 之后连续启动失败，已停在上一版',
      'updateNothingToInstall': '没有可安装的更新',
      'trayAutostart': '开机自动启动',
      'trayRooms': '切换房间',
      'trayQuit': '退出',
      'trayUnknownItem': '托盘里有一项这个版本认不出来（点它没有反应）',
      'trayMenuStale': '托盘菜单没能跟着语言更新（可能还停在旧语言）',
      'noMainWindow': '主窗口找不到了 —— 这次操作没有生效，重启一下客户端',
      'notifyUploadFailed': '本机剪贴板没发出去',
      'notifyWroteToClipboard': '房间的内容写进本机剪贴板了',
      'notifyEmptyText': '（空文本）',
      'notifyFilePreview': '文件 {name}（{size}）',
      'pickFilesTitle': '选文件发到房间',
      'pickImagesTitle': '选图片发到房间',
      'imageFilterName': '图片',
      'noRoomToSend': '没有房间开着「↑」，没地方发',
      'noRoomsConfigured': '一个房间都没有，先去「服务端与房间」加一个',
      'entryGone': '这条内容已经不在了（可能换了房间，或者被本机的条数 / 字节上限挤出去了）',
      'entryGoneCannotCopy': '这条内容已经不在了，复制不了',
      // ⚠️ 卡片上那两颗按钮（🗑 / ↗）的失败话术。**分开说**，因为三件事的处理完全不同：
      // 「已经不在了」不用再试；「凭据不对」要去改房间密码；别的码才是「服务端出问题了」。
      'deleteFailed': '删除失败：{reason}',
      'shareFailed': '分享失败：{reason}',
      'shareNoURL': '服务端没有给出链接地址',
      // ⚠️ 预览令牌：房间要密码时，图片/视频的地址必须换成一条**带只读令牌**的
      //（`<img src>` 带不了 Authorization 头）。这一句说的是「连令牌也没签出来」。
      'previewUrlFailed': '这一条拿不到预览地址（它可能已经不在列表里了）',
      'serverRejectedAuth': '服务端不收这个凭据（房间密码不对，或者这个房间要密码而这里没填）',
      'serverRejectedStatus': '服务端回了 HTTP {status}',
      '给这条跑个动作': '给这条跑个动作',
      '动作': '动作',
      // ⚠️ 现在只剩**简繁**那两条真的跑不了（opencc 词典 2.2MB，2026-10-03 定不进桌面），
      // 所以这句要说清「剩下这几条为什么不行」，不是笼统的「要网页版」。
      '这条要网页视图才能跑': '这条要网页视图才能跑（它要的库没打进桌面端）',
      '还原': '还原',
      '复制动作的结果': '复制动作的结果',
      '动作库没加载起来：{error}': '动作库没加载起来：{error}',
      '这个动作没跑成：{error}': '这个动作没跑成：{error}',
      '这个动作跑出来是空的 —— 这条本来就是这个样子。': '这个动作跑出来是空的 —— 这条本来就是这个样子。',
      'noSuchRoom': '没有第 {index} 个房间（一共 {count} 个）',
      'serverTaskFailed': '{label}失败：{reason}',
      'serverStart': '启动',
      'serverStop': '停止',
      'serverRestart': '重启',
      // ⚠️★ 接管端口（2026-10-20）：只在「端口上那个不是本客户端起的」时露出来。
      //    ⚠️ 它会**结束那个进程**，所以标签要把后果写出来。
      'serverTakeover': '接管端口',
      '接管端口': '接管端口',
      'takeoverNotFound': '端口 {port} 上找不到 clip9-server 进程 —— 可能是别的东西占着，或者它已经退了。刷新一下状态再试',
      'takeoverAmbiguous': '端口 {port} 上有 {count} 个 clip9-server 进程，认不准该结束哪一个 —— 一个都没动',
      'takeoverKillFailed': '结束进程 {pid} 失败（多半是权限不够）—— 请手动结束它',
      'serverStatusTaskFailed': '读本地服务端状态失败：{reason}',
      'localServerNotRunning': '本地服务端没在跑，先把这一页上面那两选一切到「随客户端启动」',
      'serverUrlEmpty': '地址是空的',
      'serverUrlNotHttp': '只支持 http/https：{url}',
      'openWebTaskFailed': '打开网页版失败：{reason}',
      // ⚠️★ 两条**窄命令**（打开项目主页 / 打开发布页）共用的这句。
      // 它们原来借用上面那句「打开网页版失败」—— 那是**错的话**：
      // 失败的根本不是网页版。不换一句的话，日志里那条线索会把查的人往错方向指。
      'openLinkFailed': '打不开链接：{reason}',
      'openBrowserFailed': '用系统浏览器打开 {url} 失败：{reason}',
      'noBundledServer': '这个客户端没有自带服务端（找不到 clip9-server）',
      // ⚠️ 点卡片上的图片 / 视频预览时（2026-10-04）。「没有预览地址」有两种：这条不是文件，
      // 或它那条没有服务端可问（见 `Store::entry_preview_url` 的注释）—— 对用户是同一件事。
      'entryPreviewUnavailable': '这条没有可以打开的原文件（它已经不在列表里，或者没有服务端地址）',
      // ── 发送框里粘贴文件（`commands::save_pasted_file`）──
      //    ⚠️ 每一条都要说「**为什么没发出去**」：粘一张图却什么都没发生时，
      //    用户只会以为是网络坏了（他会去重启客户端、去查服务端）。
      'pastedNotBase64': '粘进来的这份内容不是一份完整的 base64：{reason}',
      'pastedEmpty': '粘进来的是空的（没有字节）',
      'pastedTooBig': '粘进来的这个文件有 {size} 字节，超过服务端那条 {limit} 字节的上限 —— 没有发送',
      'pastedWriteFailed': '临时文件写不进去（{path}）：{reason}',
      // ── 桌面行为：全局快捷键（`rust/crates/desktop/src/hotkeys.rs`）──
      //    ⚠️★ 这三条只在**注册 / 撤销那一下**发出来，落到提示区（`Store::notice`）。
      //    用户看到的症状是「按了没反应」，而原因在这里 —— 所以文案要说**为什么**，
      //    不能只说「失败了」（他会去查别的程序、去重启客户端）。
      'hotkeyRegisterFailed': '占不住 {shortcut}（多半是别的程序占着它）：{reason}',
      'hotkeyUnregisterFailed': '撤掉那条全局快捷键失败：{reason}',
      'hotkeyUnparsable': '快捷键 {shortcut} 写错了，认不出来：{reason}',
      'logUnreadable': '读日志失败（{path}）：{reason}',
      'logSeekFailed': '日志太长了，跳到结尾那段失败（{path}）',
      'logReadFailed': '读日志失败（{path}）：{reason}',
      'serverConfigUnreadable': '读服务端配置失败（{path}）：{reason}',
      'serverConfigBroken': '服务端配置不是合法 JSON（{path}）：{reason}。这个文件没被动过 —— 改好它再打开这一页',
      'serverConfigInvalid': '这份配置服务端读不了，没有保存：{reason}',
      'textLimitUnreachable': '文本上限 {limit} 字节服务端收不到，没有保存。能生效的最大值是 {max} 字节（{mib} MiB）；填 0 = 不限。要支持更大的内容请走文件（分片上传），别把消息上限调大。',
      // ⚠️★ 这三个是 `share-config.js` 里 `formatShareDuration` 要的键：
      // 「多少分钟 / 多少小时该怎么说」的判断在那份共用的文件里，
      // 这里只负责**说**。键里没有中文，所以 `zh` / `en` **两边都必须有**
      //（判据 14 就是这么分的）；少一边屏幕上会直接印出 `shareDurationHoursMinutes`。
      'shareDurationHoursMinutes': '{hours} 小时 {minutes} 分钟',
      'shareDurationHours': '{hours} 小时',
      'shareDurationMinutes': '{minutes} 分钟',
      'serverStartTimeout': '本地服务端 {seconds} 秒内没有答话（端口 {port}）。日志最后一行：{reason}\n完整日志：{log}',
      'serverStartTimeoutNoLog': '本地服务端 {seconds} 秒内没有答话（端口 {port}），而且它一行日志都没写。日志：{log}',
      'foreignServerNotStopped': '端口 {port} 上有一个服务端在跑，但不是这个客户端起的，所以不替你停它',
      'serverPortTaken': '端口 {port} 上有一个服务端在跑，但不是这个客户端起的，所以不会复用它（旧服务端给的是旧前端，界面会看起来少了功能）。它在发 {build} 这一版前端。要用自带的那个，请先把它停掉再点启动。',
      'serverPortTakenUnknown': '端口 {port} 上有个东西在答话，但问不出它在发哪一版前端 —— 多半不是这个客户端自带的服务端。不会复用它。要用自带的那个，请先把它停掉再点启动。',
      'serverStopFailed': '停本地服务端失败：{reason}',
      'serverLogCreateFailed': '建日志文件失败（{path}）：{reason}',
      'serverLogCloneFailed': '复制日志句柄失败：{reason}',
      'serverSpawnFailed': '起不了本地服务端（{path}）：{reason}',
      'binaryPathUnavailable': '取不到自己的路径：{reason}',
      'binaryNoParent': '{path} 没有父目录',
      'binaryNotFound': '找不到本地服务端：{path}（它应该和客户端放在一起）',
      'noticeForMissingRoom': '{room}：{text}',
    },
    en: {
      // ══════════ 侧栏（`index.html`）══════════
      '房间': 'Rooms',
      '添加房间': 'Add room',
      '全局设置': 'Settings',

      // ══════════ 主窗口：输入区与消息卡 ══════════
      '发送': 'Send',
      '输入内容，或直接把文件拖进来…': 'Type something, or drop files straight in…',
      '选文件发到房间': 'Choose files to send to the room',
      '选图片发到房间': 'Choose images to send to the room',
      '回车发送 · Shift+回车换行': 'Enter sends · Shift+Enter makes a new line',

      // ── 内容区的两个视图（2026-09-29 的实验：把 SPA 嵌进来）──
      // ⚠️ 模式名（速览 / 标准 / 便签 / 看板 / 动作台）**不收进这份字典**：
      // 模式选择是 SPA 自己的事（桌面端那段下拉 2026-09-29 删了），两个界面各念各的。
      '列表': 'List',
      '网页': 'Web',
      '桌面输入框': 'Desktop input',
      // ⚠️ 输入区上边缘那条拖拽带的悬停提示（2026-09-29）。
      '拖动调整输入区高度': 'Drag to resize the input area',

      // ══════════ 设置窗口：标题与左侧导航 ══════════
      '设置': 'Settings',
      '连接': 'Connection',
      '🖧 服务端与房间': '🖧 Server & rooms',
      '同步': 'Sync',
      '↑↓ 方向与内容': '↑↓ Direction & content',
      '⏱ 监听与去重': '⏱ Watcher & dedup',
      '桌面': 'Desktop',
      '🖥 窗口与托盘': '🖥 Window & tray',
      '⌨ 快捷键': '⌨ Hotkeys',
      '🔔 通知': '🔔 Notifications',
      '本机': 'This machine',
      '🗄 本地服务端': '🗄 Local server',
      '⚙ 服务端配置': '⚙ Server config',
      // ⚠️ 2026-10-08 新增的那一项（版本号 + 检查更新）。
      '⬆ 关于与更新': '⬆ About & updates',
      '其它': 'Other',
      '≡ 日志': '≡ Log',
      // ⚠️ 原来叫「ⓘ 关于」—— 版本号与更新搬走之后这一页只剩只读的机器状态。
      'ⓘ 排障信息': 'ⓘ Troubleshooting',
      '关闭': 'Close',
      '保存': 'Save',

      // ── 页：服务端与房间 ────────────────────────────────────────
      '服务端与房间': 'Server & rooms',
      // ⚠️ 这一整句被 `<b>` 拆成两片（`index.html` 那行的注释里写了为什么），
      //   **空白带在片内**：拼起来是 `…clipboard (only one room globally).`
      '↑ 把本机剪贴板发到这个房间，↓ 把这个房间的内容收进本机剪贴板（': "↑ sends this machine's clipboard to the room, ↓ pulls the room's content into this machine's clipboard (",
      '全局只能一个）。': 'only one room globally).',
      '图标': 'Icon',
      '留空 = 自动挑一个不重样的': 'empty = pick a unique one automatically',
      '名字': 'Name',
      '服务端': 'Server',
      '凭据': 'Credential',
      '＋ 添加房间': '＋ Add room',

      // ── 页：方向与内容 ──────────────────────────────────────────
      '方向与内容': 'Direction & content',
      '↑ 发到房间（可多房间同时开）': '↑ Send to the room (several at once is fine)',
      '文本': 'Text',
      '默认开': 'on by default',
      '文件（图片走这条）': 'Files (images go through here)',
      '上限还不知道': 'limit unknown yet',
      '富文本 / HTML': 'Rich text / HTML',
      '本版按文本处理': 'treated as text for now',
      '本版不做富文本：服务端的存储（api.md 的 ReceiveBase）和渲染都没有这条路径（设计稿 §6）':
        'No rich text in this version: neither the server storage (ReceiveBase in api.md) nor the renderer has that path (design §6)',
      '↓ 收进剪贴板（全局只能一个房间）': '↓ Receive into the clipboard (one room globally)',
      '文件（含图片）': 'Files (images included)',
      '来源房间': 'Source room',
      '在左侧栏用 ↓ 选': 'pick one with ↓ in the sidebar',
      '收到的文件存哪（相对 = 数据目录下）': 'Where received files go (relative = under the data dir)',
      '装完两个方向都关着。连上时服务端会重放历史 ——':
        'Both directions start off. On connect the server replays history — ',
      '历史只进列表，不写剪贴板。': 'history only fills the list, it is never written to the clipboard.',

      // ── 页：监听与去重 ──────────────────────────────────────────
      '监听与去重': 'Watcher & dedup',
      '剪贴板是': 'The clipboard is ',
      '轮询': 'polled',
      '读的（系统没有「剪贴板变了」这个通知）。间隔 = 多快同步过去 / 空转多少。':
        ' (the OS gives no "clipboard changed" event). The interval decides how fast a change syncs over, and how much idle work there is.',
      '监听间隔（毫秒）': 'Watch interval (ms)',
      '改完点「保存」才生效 —— 它会重启监听线程。': 'Applies after you press "Save" — it restarts the watcher thread.',
      '什么时候在读你的剪贴板': 'When your clipboard is being read',
      '有房间开着': 'While a room has its ',
      '才读；一个都没开就把轮询线程':
        ' on the watcher reads it; with none of them on, the polling thread is ',
      '停掉。': 'stopped. ',
      '↓ 与此无关，': '↓ has nothing to do with it: ',
      '连接照常': 'the connection stays up',
      '—— 设备、延迟、别人发来的内容都不受影响。': ' — devices, latency and incoming content are all unaffected.',
      '去重': 'Dedup',
      '同一份内容连着出现不会发两遍（按类型记指纹）。':
        'The same content appearing twice in a row is not sent twice (fingerprinted per type). ',
      '没有开关。': 'there is no switch.',

      // ── 页：窗口与托盘 ──────────────────────────────────────────
      '窗口与托盘': 'Window & tray',
      '开机自动启动': 'Start at login',
      '勾的是': 'The tick shows ',
      '系统里的真相': 'what the system really says',
      '（启动项在不在），不是我们「想要」的值。装完默认不开。':
        ' (whether the login item exists), not what we "want". Off by default after install.',
      '托盘': 'Tray',
      '菜单：打开主窗口 / 开机自动启动 / 切换房间 / 退出。':
        'Menu: open the main window / start at login / switch rooms / quit. ',
      '关掉窗口只是': 'Closing the window only ',
      '藏起来': 'hides it',
      '—— 同步照常跑，要退出得走托盘。': ' — syncing keeps running; quitting goes through the tray.',

      // ── 页：快捷键 ──────────────────────────────────────────────
      // ⚠️ 中间那一行被 `<b id="sc-hotkey-key">` 拆成两片（那个组合键的写法**由壳算**），
      //   所以**空白带在片内**：英文拼起来是 `Press ⌘⇧V to show / …`（少一个空格就是 `Press⌘⇧V`）。
      '快捷键': 'Hotkeys',
      '按一下': 'Press ',
      '显示 / 隐藏主窗口 —— 再按一下换回来。':
        ' to show / hide the main window — press again to switch back.',
      '全局快捷键': 'Global shortcut',
      '关掉就不占这个组合键': 'off = the combination is released',
      // ⚠️ 下面两条是**系统里的真相**那一行的两个分支（`refreshHotkeyState`）——
      //   它们说的是「现在这个键按下去有没有用」，所以都带「现在」。
      '占上了 —— 现在按这个键有效。': 'Held — the key works right now.',
      '⚠️ 没占上（多半是别的程序占着它）—— 现在按这个键没反应。':
        '⚠️ Not held (another program probably owns it) — pressing the key does nothing right now.',
      '⚠️ 问不到系统里的快捷键状态：{error}':
        '⚠️ Could not ask the system about the shortcut: {error}',

      // ── 页：通知 ────────────────────────────────────────────────
      '通知': 'Notifications',
      '剪贴板上那两件事发生时你多半不在这个窗口里，所以走':
        'When either clipboard event happens you are probably not looking at this window, so these go through ',
      '系统通知。': 'system notifications.',
      '剪贴板的系统通知': 'Clipboard system notifications',
      '本机剪贴板': "This machine's clipboard ",
      '没发出去': 'could not be sent',
      '时通知我': ' — notify me ',
      '成功不通知': 'silent on success',
      '房间的内容': "The room's content ",
      '写进本机剪贴板': 'was written to this machine',
      '第一条': 'The first ',
      '只在没发出去时': 'rings only when sending failed',
      '响（「已发送」是噪音）；第二条': ' ("sent" is noise); the second ',
      '每次写成都': 'rings on every write',
      '响（剪贴板被改你看不见）。': ' (you cannot see your clipboard being changed).',

      // ── 页：本地服务端 ──────────────────────────────────────────
      '本地服务端': 'Local server',
      '版本': 'Version',
      '客户端版本': 'Client version',
      '项目地址': 'Project URL',
      '监听': 'Listening',
      '本机访问': 'Local access',
      '数据目录': 'Data dir',
      '房间 / 条目': 'Rooms / entries',
      '运行时长': 'Uptime',
      '重启': 'Restart',
      '停止': 'Stop',
      '🌐 打开网页版': '🌐 Open the web UI',
      '运行方式': 'How it runs',
      '随客户端启动（推荐）': 'Start with the client (recommended)',
      '客户端退出时一并停止。数据目录在「服务端配置」里改。':
        'Stops together with the client. Change the data dir under "Server config".',
      '连别人的服务端（本机不起）': "Use someone else's server (none started here)",
      '只做客户端。适合已有服务器 / Docker / OpenWrt 的场景。':
        'Client only. For when you already have a server / Docker / OpenWrt.',

      // ── 页：日志 ────────────────────────────────────────────────
      '日志': 'Log',
      '内嵌服务端的日志。客户端自己的提示在':
        "The embedded server's log. The client's own notices flash at the ",
      '主界面顶部': 'top of the main window ',
      '闪一次，不在这儿。': 'and are not here.',
      '文件': 'File',
      '刷新': 'Refresh',

      // ── 页：关于与更新（2026-10-08 从「关于」拆出来）─────────────────
      '关于与更新': 'About & updates',
      '看看现在装的是哪一版，以及要不要换一版。':
        'See which version you are running, and whether there is a newer one.',

      // ── 页：排障信息（原「关于」，2026-10-08 改名）───────────────────
      '排障信息': 'Troubleshooting',
      '出问题时先看这里。': 'Look here first when something breaks.',
      '客户端配置': 'Client config',
      '本机保留': 'Kept on this machine',
      '本房间正文': 'Body text in this room',

      // ══════════ 服务端配置窗口 ══════════
      '服务端配置': 'Server config',
      '只读原始 JSON': 'read-only raw JSON',
      '网络': 'Network',
      '监听地址（0.0.0.0 = 局域网可访问）': 'Listen address (0.0.0.0 = reachable on the LAN)',
      '端口': 'Port',
      '子路径前缀（反代到 /clip 时填）': 'Sub-path prefix (set when reverse-proxying to /clip)',
      '证书（空 = 不用 HTTPS）': 'Certificate (empty = no HTTPS)',
      '私钥': 'Private key',
      '访问控制': 'Access control',
      '全局密码（空 = 不设）': 'Global password (empty = none)',
      '逐房间凭据（roomAuth）': 'Per-room credentials (roomAuth)',
      '密码': 'Password',
      '文件过期': 'File expiry',
      '定时任务': 'Scheduled tier',
      '开放': 'Open',
      '＋ 添加': '＋ Add',
      '定时任务档位：留空 = 跟随房间鉴权；或':
        'Scheduled tier: empty = follow the room auth; or ',
      '。⚠️ 「文件过期」留空 =': '. ⚠️ "File expiry" empty = ',
      '不改。': 'leave it unchanged.',
      '容量与限额': 'Capacity & limits',
      '历史条数': 'History entries',
      '文本上限（字节）': 'Text limit (bytes)',
      '⚠️ 按': '⚠️ Judged in ',
      '字节': 'bytes',
      '判：一个汉字 3 字节，所以填 4096 时中文大约只能发 1365 个字。填':
        ': one CJK character is 3 bytes, so with 4096 you can send about 1365 Chinese characters. Fill in ',
      '（服务端就不判了）。能生效的最大值：':
        ' (the server stops checking). The largest value that still works: ',
      '不限': 'unlimited',
      '，比它大的正文在服务端': ', and anything longer than that ',
      '收不到': 'never gets through',
      '（超出的部分不是「被拒」，而是': ' (the excess is not "rejected" — it simply ',
      '根本到不了': 'never arrives at',
      '那条判定）。': ' that check).',
      '文件过期（秒）': 'File expiry (s)',
      '分片大小（字节）': 'Chunk size (bytes)',
      '单文件上限（字节）': 'Per-file limit (bytes)',
      '数据': 'Data',
      '库文件（相对 = 服务端数据目录下）': 'Database file (relative = under the server data dir)',
      '上传文件目录': 'Upload directory',
      '定时自动化': 'Scheduled automation',
      '启用定时自动化': 'Enable scheduled automation',
      '调度间隔（秒）': 'Tick interval (s)',
      '补发窗口（秒）': 'Grace window (s)',
      '默认时区': 'Default time zone',
      '房间与内务': 'Rooms & housekeeping',
      '启用房间列表': 'Enable the room list',
      '房间清理间隔（秒，0 = 不清理）': 'Room cleanup interval (s, 0 = never)',
      '文件清理间隔（秒，0 = 不清理）': 'File cleanup interval (s, 0 = never)',
      '⚠️ 保存后': '⚠️ Takes effect only after ',
      '需要重启服务端才生效': 'the server is restarted',
      '（配置只在启动时读一次）': ' (the config is read once at startup)',
      '保存并重启': 'Save & restart',

      // ══════════ app.js：壳拿不到东西时的兜底页 ══════════
      // ⚠️ 这一条与下一条在 `app.js` 里是用 `+` 拼的（没有 `data-i18n` 那份的拆法），
      //    所以**空白同样要带在片内**：中文不需要，英文少了就是 `….desktop).Opening it…`。
      '这个页面要在桌面壳里打开（cargo run -p clip9-desktop）。':
        'This page has to be opened inside the desktop shell (cargo run -p clip9-desktop). ',
      '直接用浏览器打开它拿不到剪贴板，也连不上服务端。':
        'Opening it straight in a browser gets you no clipboard and no server connection.',

      // ══════════ app.js：侧栏 / 主区动态文案 ══════════
      '(没有文件名)': '(no file name)',
      '未知设备': 'Unknown device',
      // ⚠️ 它**只在**「本机剪贴板复制过去的那一条」上画（`entry.mine && entry.fromClipboard`）：
      //   说的是「不是我在这里敲的，是剪贴板同步过去的」（见 `EntryView::from_clipboard`）。
      // ⚠️ 原来与它并列还有一条「我发的」（`entry.mine` 就画）—— 2026-09-29 删了
      //   （Jonny：「把桌面客户端列表页的「我发的」删掉」）：脚注第一格已经写着客户端名，
      //   那一格没有任何信息量。
      '剪贴板同步': 'Clipboard sync',
      '自动·补发': 'Scheduled · late',
      '自动': 'Scheduled',
      // ⚠️ 定时那条的**预定时刻**（搬到卡片上那个标签的 `title` 里，见 `renderEntry`）：
      //    它填的是 `timeLabel()`（本地时间），所以两种语种里都没有时区说明。
      '预定 {time}': 'Scheduled for {time}',
      '收起': 'Collapse',
      '展开全文（共 {size}）': 'Show full text ({size})',
      '展开': 'Expand',
      '取全文中…': 'Loading the full text…',
      '取不到全文：{error}': 'Could not load the full text: {error}',
      '这条连接的往返延迟（最近几次的中位数）。⚠️ 只量得到正在收的那个房间。':
        'Round-trip latency of this connection (median of the last few). ⚠️ Only measurable for the room currently receiving.',
      '超时': 'timeout',
      'ping 没有回来：这条连接其实已经坏了，客户端会自己重连。':
        'No ping came back: this connection is already broken and the client will reconnect on its own.',
      '还没测到延迟（刚连上，第一次 ping 还没回来）。':
        'No latency yet (just connected; the first ping has not come back).',
      '配置里一个房间都没有。\n去配置里加一个（数据目录下的 client.json）。':
        'No rooms in the config.\nAdd one there (client.json in the data dir).',
      '发送本地剪贴板到远程房间': "Send this machine's clipboard to the room",
      '获取远程房间最新消息写入本地剪贴板':
        "Pull the room's latest message into this machine's clipboard",
      '{name} · {count} 条 · 延迟 {latency}': '{name} · {count} entries · latency {latency}',
      '没有房间。': 'No rooms.',
      '这个房间还没有内容。': 'This room has nothing in it yet.',
      '正在取这个房间的历史…': "Loading this room's history…",
      '这个房间的历史取不到（多半是连不上服务端）—— 点一下这个房间再试一次。':
        "Could not load this room's history (the server is probably unreachable) -- click the room again to retry.",
      '{bytes} / 不限': '{bytes} / unlimited',
      '上限还不知道（还没连上）': 'limit unknown yet (not connected)',
      // 文件的那条界（发送框与设置页共用一句 —— 见 `app.js` 的 `fileLimitText`）。
      // ⚠️ "≤" 是 U+2264，不是 "<="：那排本身就很窄，两个字符写成三个会把它挤到换行。
      '文件 ≤ {size}': 'file ≤ {size}',
      '文件不限大小': 'file size unlimited',
      '文件大小上限还不知道（还没连上）': 'file size limit unknown yet (not connected)',
      '超过这个大小的文件发不出去': 'Files bigger than this never leave this machine',
      // ⚠️ 这三个是 `share-config.js` 里 `formatShareDuration` 要的键。键里**没有中文**，
      // 所以 `zh` 也必须各有一条（在那边）—— 这里是 `en` 那一份。
      // ⚠️「什么时候用小时、什么时候用分钟」的判断在 `share-config.js`，字典只管怎么说。
      'shareDurationHoursMinutes': '{hours} h {minutes} min',
      'shareDurationHours': '{hours} h',
      'shareDurationMinutes': '{minutes} min',
      '分享链接设置': 'Share link settings',
      '这条内容会被做成一个网页链接，拿到的人打开就能看。有效期、次数、密码在这一屏定。':
        'This becomes a web page link anyone can open. Set its expiry, visit limit and password here.',
      '有效期': 'Expires in',
      '最多能被打开几次（0 = 不限）': 'Opens allowed (0 = unlimited)',
      '用完之后链接就打不开了，已经看过的那些人不受影响。':
        'After that the link stops opening. People who already read it are unaffected.',
      '密码（可留空）': 'Password (may be empty)',
      '留空的话，链接被贴进聊天工具时会显示内容摘要，而那份摘要进了别人的缓存就删不掉。':
        'Leave it empty and the link shows a preview of the content in whatever chat you paste it into -- that preview lands in other people\'s caches for good.',
      '生成并复制': 'Create and copy',
      '分享链接': 'Share link',
      '再复制一次': 'Copy again',
      '分享用不上：{error}': 'Cannot share: {error}',
      '那一屏的常量没加载起来': 'its shared constants did not load',
      '正在找服务端签发…': 'Asking the server to issue it…',
      '还能打开 {count} 次': '{count} opens left',
      '次数不限': 'unlimited opens',
      '已经打开过 {count} 次': 'opened {count} times',
      '有效期 {duration}': 'expires in {duration}',
      '链接已复制。': 'Link copied.',
      '链接已复制（没设密码）——贴进聊天工具会显示内容摘要，别贴到公开的地方。':
        'Link copied (no password) -- pasting it into a chat will show a preview of the content, so keep it off public channels.',

      '还没连上': 'not connected yet',
      '没有房间': 'no room',
      '{name}（本机）': '{name} (this machine)',
      '{n} 台在线': '{n} online',
      '· {n} 条': '· {n} entries',
      ' / 正文 {size}': ' / body {size}',
      '最多留最近 {n} 条{bytes}': 'Keeps the latest {n} entries{bytes}',
      '配置有毛病：{list}': 'Config problems: {list}',

      // ══════════ app.js：提示条 / 动作 ══════════
      '取不到状态：{error}': 'Could not fetch the state: {error}',
      '发不出去：{error}': 'Could not send: {error}',
      '打不开文件选择框：{error}': 'Could not open the file picker: {error}',
      // ⚠️ 2026-09-29：右键菜单整块删了，菜单专属的几条文案（复制内容 / 复制链接 /
      // 复制失败…）一并下掉 —— 时间线右键现在交给 WebView 自己的默认菜单。

      // ══════════ app.js：本地服务端 ══════════
      '不到 1 分钟': 'under a minute',
      '{n} 分钟': '{n} min',
      '{hours} 小时 {rest} 分': '{hours} h {rest} min',
      '{hours} 小时': '{hours} h',
      '读不到本地服务端的状态：{error}': 'Could not read the local server state: {error}',
      '没有自带服务端（找不到 clip9-server）': 'No bundled server (clip9-server not found)',
      '本地服务端运行中': 'The local server is running',
      '本地服务端没在跑': 'The local server is not running',
      '端口上是别的服务端（不是这个客户端起的）':
        'Something else is serving on that port (this client did not start it)',
      '本地服务端：端口上那个不是这个客户端起的':
        'Local server: the one on the port was not started by this client',
      '不是本客户端起的': 'not started by this client',
      '本地服务端：这个客户端没有自带（找不到 clip9-server）':
        'Local server: this client has no bundled one (clip9-server not found)',
      '本地服务端：运行中': 'Local server: running',
      '本地服务端：没在跑': 'Local server: not running',
      '没有自带': 'not bundled',
      '运行中': 'running',
      '没在跑': 'not running',
      '{label}失败：{error}': '{label} failed: {error}',
      '打不开网页版：{error}': 'Could not open the web UI: {error}',
      '切到「随客户端启动」': 'Switch to "start with the client"',
      '切到「连别人的服务端」': 'Switch to "use someone else\'s server"',

      // ══════════ app.js：服务端配置 / 房间表 ══════════
      '{size}（{n} 字节）': '{size} ({n} bytes)',
      '读不到配置：{error}': 'Could not read the config: {error}',
      '已保存 —— 重启服务端后生效': 'Saved — takes effect after the server restarts',
      '没保存：{error}': 'Not saved: {error}',
      '正在重启…': 'Restarting…',
      '已保存并重启': 'Saved and restarted',
      '保存了，但重启失败：{error}': 'Saved, but the restart failed: {error}',
      // ⚠️★ 房间图标那一格现在是**点选**（`<select>`，见 `cellEmoji`），
      //    所以这一条说的是「点开之后那个下拉里有什么」，不再是「往框里填什么」。
      //    ⚠️ 改原文要**同时改这里**：键就是中文原文，改了一半等于这一句没有译文
      //    （判据 14 会红，而它红得对）。
      '房间图标：不选就是自动挑一个不重样的（侧栏那个就是）':
        'Room icon: pick one, or leave it on Auto to get a unique one (that is the one in the sidebar)',
      // ⚠️ 与 `zh` 那份**同一个键**（符号键，两份都要有）—— 见那一条的注释：
      //    它与卡片上那个定时的 `'自动'` 是**两个意思**，所以不能共用中文原文当键。
      'room.iconAuto': 'Auto',
      '还没有房间。点下面的「添加房间」—— 服务端留空就是本机那个。':
        'No rooms yet. Use "Add room" below — leaving the server empty means this machine\'s own.',
      '（空 = 无密码）': '(empty = no password)',
      // ⚠️ 凭据那一格旁边那个 👁 的提示（`cellSecret`）。两条**互为反义**，
      //   说的是「按下去会发生什么」：掩着时写「看一眼」、露着时写「藏起来」。
      //   按完必须换一条 —— 不换的话它写的是**上一个状态**。
      '看一眼': 'Reveal',
      '藏起来': 'Hide',
      '删': 'Delete',
      '没有': 'none',
      '没开：哪个房间的内容都收不到': 'off: content from no room is received',
      '（还没有日志 —— 服务端起来之后才会有）': '(no log yet — there will be one once the server is up)',
      '读日志失败：{error}': 'Could not read the log: {error}',
      // ⚠️ `'上限 {size}'` 从这里删掉了：那一句现在由 `app.js` 的 `fileLimitText` 算，
      // 发送框右边与设置页下行那一段用的是同一句 —— 这里再留一条就是第三份定义。
      '读不到设置：{error}': 'Could not read the settings: {error}',
      '已保存': 'Saved',
      '没有逐房间的凭据 —— 所有房间都用上面的全局密码（或都不需要密码）。':
        'No per-room credentials — every room uses the global password above (or none of them needs one).',
      '（留空 = 不改）': '(empty = leave unchanged)',
      '（留空 = 跟随）': '(empty = follow)',
      '这个房间是公开的（不需要密码）': 'This room is public (no password needed)',
      '新房间': 'New room',
      '新房间{n}': 'New room {n}',

      // ── 侧栏：按钮的悬停提示（句子随状态变，`data-i18n-title` 表达不了二选一）──
      'side.theme.tip.dark': 'Switch to dark mode',
      'side.theme.tip.light': 'Switch to light mode',
      'spaProbeBadAddress': 'That room server address is not http(s): nothing can be embedded',
      'spaProbeUnreachable': 'Cannot reach that server (timed out or unreachable)',
      'spaProbeNotClip9': 'That server has no embeddable web UI — please update it to clip9',
      '正在检查这个站点…': 'Checking this site…',
      '把它更新到 clip9 的新版本之后，这里就能直接看网页版。':
        'Update it to a newer clip9 and its web UI will show up right here.',
      '去 clip9 项目': 'Open the clip9 project',
      'side.collapse.tip': 'Collapse the sidebar',
      'side.expand.tip': 'Expand the sidebar',
      'side.lang.tip': 'Switch the interface language (currently English)',
      'EN': 'EN',
      '中': '中',
      // ⚠️ 分隔符在英文里要**多一个空格**：`A;B` 挤在一起，`A; B` 才读得下去。
      'problem.sep': '; ',
      '{label}…': '{label}…',

      'list.sep': ', ',
      'verbatim': '{text}',
      'configNoRooms': 'No rooms in the config',
      'configRoomNoServer': 'Room "{room}" has no server address',
      'configRoomBadServer': 'Room "{room}" has a bad server address: {reason}',
      'configRoomBadScheme': 'Room "{room}" uses {scheme}; only http/https is supported',
      'configRoomDuplicate':
        'Room "{room}" points at the same room on the same server as another room (the addresses differ only in case or a trailing slash), so one of them will never update',
      'configRoomEmojiIgnored': 'Room "{room}" has an icon "{emoji}" that does not look like an emoji, so it was ignored',
      'configMultipleDownloads': '{count} rooms download at once: {rooms}',
      'configNotSaved': 'The config was not saved: {reason}',
      'configUnreadable': 'Could not read the config file ({path}): {reason}',
      'configFileBroken': 'The config file is not valid JSON ({path}): {reason}',
      'configDirCreateFailed': 'Could not create the directory ({path}): {reason}',
      'configWriteFailed': 'Could not write the config ({path}): {reason}',
      'configTempWriteFailed': 'Could not write the temporary file ({path}): {reason}',
      'configRenameFailed': 'Could not replace the config ({from} → {to}): {reason}',
      'configSerializeFailed': 'Could not serialize the config: {reason}',
      'downloadDirNeedsDataDir': '"{path}" is relative, but the data dir is unavailable',
      'downloadDirCreateFailed': 'Could not create the download dir ({path}): {reason}',
      'serverAddressEmpty': 'No server address yet',
      'serverAddressUnparsable': '"{url}" is not a usable server address: {reason}',
      'schemeChangeFailed': 'Could not switch this address to {scheme}',
      'fileNameEmpty': 'The file name is empty',
      'credentialHeaderInvalid': 'Credentials cannot contain newlines and the like: {reason}',
      'localNetworkSettingsUnsupported': 'Only macOS has the Local Network permission setting',
      '重试': 'Retry',
      '打开本地网络设置': 'Open Local Network settings',
      '已停止自动重试': 'Automatic retry stopped',
      '如果 macOS 的本地网络授权被拒绝，请到 系统设置 → 隐私与安全性 → 本地网络 打开 clip9 的权限，然后点重试。': 'If macOS denied the Local Network permission, open System Settings → Privacy & Security → Local Network, turn clip9 on, then click Retry.',
      '重试失败：{error}': 'Retry failed: {error}',
      '打不开系统设置：{error}': 'Could not open System Settings: {error}',
      'notConnectedToServer': 'Not connected to the server yet',
      'connectingTo': 'Connecting to {room}…',
      'connected': 'Connected',
      'serverTooOldNoWatermark': 'Connected, but the server is too old (no watermark)',
      'connectedButHistoryFailed': 'Connected, but history could not be fetched: {reason}',
      'disconnectedWithReason': 'Disconnected: {reason}',
      'connectFailed': 'Could not connect: {reason}',
      'connectTimedOut': 'Timed out connecting ({seconds}s without a handshake)',
      'connectNeedsCredentials': 'The server wants credentials, but none are set (or they are wrong): {detail}',
      'connectRejected': 'The server refused the connection: {detail}',
      'httpClientFailed': 'Could not create the HTTP client: {reason}',
      'requestFailed': 'Request failed: {reason}',
      'historyFailed': 'Could not fetch history: {reason}',
      'historyNotJson': 'History is not valid JSON: {reason}',
      'wsHandshakeBuildFailed': 'Could not build the WebSocket handshake: {reason}',
      'wsReadFailed': 'Could not read from the WebSocket: {reason}',
      'wsPingFailed': 'No ping came back',
      'wsIdleTimeout': 'No heartbeat for {seconds} s',
      'clipboardUnavailable': 'The system clipboard is unavailable: {reason}',
      'clipboardWriteTextFailed': 'Could not write text to the clipboard: {reason}',
      'clipboardWriteFilesFailed': 'Could not write files to the clipboard: {reason}',
      'clipboardNoFiles': 'There are no files on the clipboard',
      'downloadFailed': 'Download failed: {reason}',
      'downloadReadFailed': 'Could not read the download: {reason}',
      'downloadWriteFailed': 'Could not write the file ({path}): {reason}',
      'revealFailed': 'It is saved, but it could not be shown in the file manager ({path}): {reason}',
      'uploadChunkNoUuid': 'The server did not hand back a chunk upload id -- this one never started',
      'fileEntryNoCache': 'This file entry has no cache field',
      'uploadTextEmpty': 'The clipboard text is empty',
      'uploadImageEmpty': 'This image is empty',
      'uploadFileListEmpty': 'There are no files to send',
      'uploadBadFileName': 'This path has no file name, so it cannot be sent: {path}',
      'uploadFileUnreadable': 'Could not read this file ({path}): {reason}',
      'uploadFileTooLarge': 'The file is {size}, over the {limit} limit',
      'uploadSkippedContentKind': 'This kind of content is off in the config (turn it on under "↑ Direction & content")',
      'uploadSkippedNoRoom': 'No room has "↑" on (turn one on in the sidebar)',
      'uploadNothingSent': 'Nothing was sent',
      'uploadSentToRooms': 'Sent to {count} rooms',
      'uploadSomeFailed': '{failed} of {payloads} payloads failed: {reasons}',
      'uploadAllRoomsFailed': 'All {count} rooms failed: {reasons}',
      'roomScopedFailure': '{room}: {text}',
      'payloadText': 'text "{text}"',
      'payloadFile': 'file "{name}" ({bytes} bytes)',
      'trayOpen': 'Open the main window',
      'trayCheckUpdate': 'Check for updates',
      'CPU': 'CPU',
      'updateCheckFailed': 'Could not check for updates: {reason}',
      'updateInstallFailed': 'Update failed: {reason}',
      'updateRolledBack': 'v{version} failed to start repeatedly — staying on the previous version',
      'updateNothingToInstall': 'No update to install',
      'trayAutostart': 'Start at login',
      'trayRooms': 'Switch rooms',
      'trayQuit': 'Quit',
      'trayUnknownItem': 'The tray has an item this version does not recognise (clicking it does nothing)',
      'trayMenuStale': 'The tray menu could not follow the language change (it may still be in the old one)',
      'noMainWindow': 'The main window is gone -- that action did nothing; restart the client',
      'notifyUploadFailed': 'This machine\'s clipboard could not be sent',
      'notifyWroteToClipboard': 'The room\'s content was written to this machine',
      'notifyEmptyText': '(empty text)',
      'notifyFilePreview': 'file {name} ({size})',
      'pickFilesTitle': 'Choose files to send to the room',
      'pickImagesTitle': 'Choose images to send to the room',
      'imageFilterName': 'Images',
      'noRoomToSend': 'No room has "↑" on, so there is nowhere to send it',
      'noRoomsConfigured': 'No rooms at all — add one under "Server & rooms" first',
      'entryGone': 'This entry is gone (the room changed, or it was pushed out by the local entry / byte limit)',
      'entryGoneCannotCopy': 'This entry is gone and cannot be copied',
      'deleteFailed': 'Delete failed: {reason}',
      'shareFailed': 'Share failed: {reason}',
      'shareNoURL': 'the server returned no link',
      'previewUrlFailed': 'No preview address for this one (it may have left the list)',
      'serverRejectedAuth': 'the server rejected the credentials (wrong room password, or the room needs one and none is set)',
      'serverRejectedStatus': 'the server answered HTTP {status}',
      '给这条跑个动作': 'Run an action on this entry',
      '动作': 'Actions',
      // ⚠️ 2026-10-03：markdown / 代码高亮 / 查找替换 / 拼音这 7 条已经能跑了
      //（实现打进了 `actions-impl.js`），所以这句现在只对**简繁**那两条成立，措辞跟着改。
      '这条要网页视图才能跑': 'Needs the web view (its library is not bundled with the desktop UI)',
      // ⚠️★ 桌面端现在**有**参数表单了（`app.js` 的 `openActionForm`，照目录画的），
      // 所以「要先填参数」不再是「跑不了」的理由 —— 这条跟着一起删。
      '取消': 'Cancel',
      '更新': 'Update',
      // ⚠️★ 与「已是最新」**不是一句**（2026-10-08）：这一态是**一次都没查过**，
      // 那是客户端替用户下结论 —— 见 `UpdatePhase` 的注释。
      '还没检查过': 'Not checked yet',
      '装不上，或者想自己挑一个包？': 'Cannot install, or want to pick a package yourself?',
      '去发布页下载': 'Download from the release page',
      '检查更新': 'Check for updates',
      // 侧栏那一行在有新版时的 `title`（2026-10-08）。
      '有新版可用': 'An update is available',
      '下载并重启': 'Download and restart',
      '跳过这一版': 'Skip this version',
      '已是最新': 'Up to date',
      '正在检查…': 'Checking…',
      '发现新版本 {version}': 'Version {version} is available',
      '正在下载 {percent}%': 'Downloading {percent}%',
      '正在下载…': 'Downloading…',
      '已下载 v{version}，重启后生效': 'v{version} downloaded — restart to apply',
      '已跳过 v{version}': 'Skipped v{version}',
      '检查更新失败：{error}': 'Could not check for updates: {error}',
      '更新失败：{error}': 'Update failed: {error}',
      '跳过失败：{error}': 'Could not skip this version: {error}',
      // 「关于」页的资源占用（2026-10-07）。
      '资源占用': 'Resource usage',
      '内存': 'Memory',
      '客户端': 'Client',
      '跑': 'Run',
      '还原': 'Revert',
      '复制动作的结果': 'Copy the action result',
      '动作库没加载起来：{error}': 'The action library did not load: {error}',
      '这个动作没跑成：{error}': 'That action failed: {error}',
      '这个动作跑出来是空的 —— 这条本来就是这个样子。': 'That action produced nothing — this entry already looks like that.',
      '复制这条': 'Copy this entry',
      '生成分享链接并复制': 'Create a share link and copy it',
      '删除这条': 'Delete this entry',
      '复制不了：{error}': 'Could not copy: {error}',
      '分享不了：{error}': 'Could not share: {error}',
      '点开看大图（原始大小）': 'Click to see it at full size',
      '点开存到下载目录，并在文件管理器里选中它': 'Click to save it to the download folder and select it in the file manager',
      '已存到 {path}': 'Saved to {path}',
      '存不下来：{error}': 'Could not save it: {error}',
      '存到下载目录，并在文件管理器里选中它': 'Save it into the download folder and select it in the file manager',
      // ── 文件过期（2026-10-04）─────────────────────────────────────
      // ⚠️★ 过期**时间和状态**都要显示（Jonny：「显示文件的过期时间和状态，
      // 并且过期文件的下载按钮置灰」）。三句分别对应：状态、时刻、禁用后的提示。
      '已过期': 'Expired',
      '{time} 过期': 'Expires {time}',
      '已过期，存不下来了': 'Expired — it can no longer be saved',
      '打开大号预览': 'Open the large preview',
      '缩小': 'Zoom out',
      '放大': 'Zoom in',
      '复位：恰好放得下（100%）': 'Reset to fit (100%)',
      '↓ {n} 条新消息': '↓ {n} new messages',
      '取不到预览地址：{error}': 'Could not get a preview address: {error}',
      '正在载入…': 'Loading…',
      '正在发送…': 'Sending…',
      // ⚠️ 键里带中文 → 判据 14 只要求 `en` 有（`zh` 回落到键本身）。
      '已发 {sent} / 共 {total}（{pct}%）': 'Sent {sent} of {total} ({pct}%)',
      '这一条取不回来（可能已经被删了）': 'This one could not be fetched (it may have been deleted)',
      '读不出粘进来的这个文件': 'Could not read the file that was pasted',
      '删不掉：{error}': 'Could not delete: {error}',
      '已从房间里删掉。': 'Deleted from the room.',
      '分享链接已复制（没设密码）——贴进聊天工具会显示内容摘要，别贴到公开的地方。': 'Share link copied (no password) — pasting it into a chat app puts a summary of the content in the preview, so do not paste it anywhere public.',
      'noSuchRoom': 'There is no room #{index} (there are {count} in total)',
      'serverTaskFailed': '{label} failed: {reason}',
      'serverStart': 'Start',
      'serverStop': 'Stop',
      'serverRestart': 'Restart',
      'serverTakeover': 'Take over the port',
      '接管端口': 'Take over the port',
      'takeoverNotFound': 'No clip9-server process found on port {port} — something else holds it, or it already exited; refresh the state and try again',
      'takeoverAmbiguous': 'There are {count} clip9-server processes on port {port}, so there is no way to tell which one to end — nothing was touched',
      'takeoverKillFailed': 'Could not end process {pid} (permission denied, most likely) — end it by hand',
      'serverStatusTaskFailed': 'Could not read the local server state: {reason}',
      'localServerNotRunning': 'The local server is not running — switch the choice above to "start with the client" first',
      'serverUrlEmpty': 'The address is empty',
      'serverUrlNotHttp': 'Only http/https is supported: {url}',
      'openWebTaskFailed': 'Could not open the web UI: {reason}',
      'openLinkFailed': 'Could not open the link: {reason}',
      'openBrowserFailed': 'Could not open {url} in the system browser: {reason}',
      'noBundledServer': 'This client has no bundled server (clip9-server not found)',
      'entryPreviewUnavailable': 'There is no original file to open for this one (it left the list, or there is no server address)',
      'pastedNotBase64': 'What was pasted is not one complete base64 payload: {reason}',
      'pastedEmpty': 'What was pasted is empty (no bytes)',
      'pastedTooBig': 'The pasted file is {size} bytes, over the server limit of {limit} bytes -- nothing was sent',
      'pastedWriteFailed': 'Could not write the temporary file ({path}): {reason}',
      'hotkeyRegisterFailed': 'Could not grab {shortcut} (another program probably holds it): {reason}',
      'hotkeyUnregisterFailed': 'Could not release the global shortcut: {reason}',
      'hotkeyUnparsable': 'The shortcut {shortcut} cannot be parsed: {reason}',
      'logUnreadable': 'Could not read the log ({path}): {reason}',
      'logSeekFailed': 'The log is too long and seeking to its tail failed ({path})',
      'logReadFailed': 'Could not read the log ({path}): {reason}',
      'serverConfigUnreadable': 'Could not read the server config ({path}): {reason}',
      'serverConfigBroken': 'The server config is not valid JSON ({path}): {reason}. The file was left untouched — fix it, then reopen this page',
      'serverConfigInvalid': 'The server cannot read this config, so nothing was saved: {reason}',
      'textLimitUnreachable': 'A text limit of {limit} bytes never reaches the server, so nothing was saved. The largest value that works is {max} bytes ({mib} MiB); 0 = unlimited. For bigger content use files (chunked upload) instead of raising the message limit.',
      'serverStartTimeout': 'The local server did not answer within {seconds} s (port {port}). Last log line: {reason}\nFull log: {log}',
      'serverStartTimeoutNoLog': 'The local server did not answer within {seconds} s (port {port}) and wrote not a single log line. Log: {log}',
      'foreignServerNotStopped': 'Something is serving on port {port}, but this client did not start it, so it will not be stopped for you',
      'serverPortTaken': 'Something is already serving on port {port}, but this client did not start it, so it will not be reused (an old server serves an old front end, so the UI would look like it lost features). It is serving front end {build}. To use the bundled server, stop that one first.',
      'serverPortTakenUnknown': 'Something answers on port {port}, but it will not say which front end it serves — most likely not the bundled server of this client. It will not be reused. To use the bundled server, stop that one first.',
      'serverStopFailed': 'Could not stop the local server: {reason}',
      'serverLogCreateFailed': 'Could not create the log file ({path}): {reason}',
      'serverLogCloneFailed': 'Could not duplicate the log handle: {reason}',
      'serverSpawnFailed': 'Could not start the local server ({path}): {reason}',
      'binaryPathUnavailable': 'Could not determine my own path: {reason}',
      'binaryNoParent': '{path} has no parent directory',
      'binaryNotFound': 'Local server not found: {path} (it should sit next to the client)',
      'noticeForMissingRoom': '{room}: {text}',
    },
  };

  /** 当前语种。
   *
   * ⚠️★ 与主题、侧栏同一条规矩：**以 DOM 为准**（`boot.js` 在第一次绘制之前就贴好了
   * `data-locale`），不在这里再读一遍存储 —— 那就等于立第二份定义。
   */
  function locale() {
    const now = document.documentElement.dataset.locale;
    return LOCALES.includes(now) ? now : SOURCE;
  }

  /** 取一句译文（三级回落，见文件头）。 */
  function t(key, params) {
    const raw = DICTS[locale()]?.[key] ?? DICTS[SOURCE]?.[key] ?? key;
    return fill(raw, params);
  }

  /** 参数替换。⚠️ `{名字}` 只替换**已知**的：没给的值原样留着（同样是为了看得见）。 */
  function fill(template, params) {
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (whole, name) =>
      Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole
    );
  }

  /** 一个**壳下发的句子**（`{key, params}`）→ 成文的文本。
   *
   * ⚠️★ 它和 `t()` 只差**参数那一步**：`t()` 的参数是页面自己拼好的字符串，
   * 而壳递过来的参数可能是三种形状（见 `clip9_client::ParamValue`）：
   *
   * | JSON | 有哪几种 | 怎么渲染 |
   * |---|---|---|
   * | `"reason": "HTTP 401"` | 字符串 | 原样 |
   * | `"rooms": ["默认","工作"]` | **一整份列表** | 按**译文里的**分隔符拼（`list.sep`） |
   * | `"text": {"key":…,"params":…}` | **另一句话** | 递归 `say` |
   *
   * ⚠️★ 规则**与壳那边是同一条**（`rust/crates/desktop/src/shell_text.rs` 的 `render_param`）：
   * 系统通知 / 托盘菜单 / 文件对话框标题那几处**页面渲染不了**（操作系统画的），
   * 所以壳自己也有一份渲染器。两份一定会漂 —— 钉住它们的是**同一份夹具**
   * （`rust/crates/desktop/tests/fixtures/say-cases.json`：壳侧一条测试 + 判据 18）。
   *
   * ⚠️ 返回值是**纯文本**（调用方走 `textContent`）：参数里可能是用户的东西
   * （房间名、路径、服务端原话），所以这条路**不碰 `innerHTML`**。
   */
  function say(msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.key !== 'string') return '';
    const params = {};
    for (const [name, value] of Object.entries(msg.params ?? {})) {
      params[name] = renderParam(value);
    }
    return t(msg.key, params);
  }

  /** 一个占位符的值 → 文本。三种形状见 [`say`]。 */
  function renderParam(value) {
    // ⚠️ 数组要**整份**拼，分隔符从字典拿：`A、B` 与 `A, B` 是两件事。
    if (Array.isArray(value)) return value.map(renderParam).join(t('list.sep'));
    // ⚠️ 认「是不是一句话」看的是 `key`：`ParamValue` 三种形状里只有 `Msg` 有 `key`
    //（`Many` 是数组，`One` 是字符串），而 `untagged` 的序列化形状就是这个。
    if (value && typeof value === 'object' && typeof value.key === 'string') return say(value);
    return String(value);
  }

  /** 转义 `&<>`。⚠️★ 只给 `html()` 用，`t()` 那条路走 `textContent`、不需要转义。
   *  ⚠️ 为什么要转：`html()` 会把整句塞进 `innerHTML`（句子里有 `<b>`），
   *  而参数里可能带用户的东西（房间名、路径）。 */
  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  /** 带内联标记（`<b>`）的译文。**只给句子里有标记的那几处用** —— 参数会先转义。 */
  function html(key, params) {
    const safe = {};
    for (const [name, value] of Object.entries(params ?? {})) safe[name] = escapeHtml(value);
    return t(key, safe);
  }

  /** 换语种：贴属性 + 存下来。
   *
   * ⚠️ 语种**不认识就不动**（返回 `false`）—— 贴一个没定义过的 `data-locale` 会让
   * 「当前是哪个语种」变成一团糊，而界面还得照常画。调用方只在返回 `true` 时重画。
   */
  function setLocale(next) {
    if (!LOCALES.includes(next) || next === locale()) return false;
    document.documentElement.dataset.locale = next;
    // ⚠️ `lang` 是给**系统**看的（字体回退 / 断行规则 / 读屏），不只是装饰：
    // 中文和日文的字形在同一个 Unicode 段里，只能靠它区分。
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : next;
    try {
      localStorage.setItem(LOCALE_KEY, next);
    } catch (error) {
      // ⚠️ 与主题、侧栏同一条：存不上**照样换**（这一次点的就得生效），只是下次启动记不住。
    }
    return true;
  }

  const TEXT = '[data-i18n]';
  const TITLE = '[data-i18n-title]';
  const PLACEHOLDER = '[data-i18n-placeholder]';
  const RICH = '[data-i18n-html]';

  /** 把 `root` 底下所有挂过 key 的地方刷一遍。**整份重刷**，不做增量。
   *
   * ⚠️★ 整份重刷是**故意**的：增量要记住「上一次是哪个语种、哪些节点动过」，
   * 那就是又一份会漂的状态；这个页面只有几百个节点，重刷一次是微秒级。
   * ⚠️ 四个属性各刷各的：一个元素上可以同时挂 `data-i18n` 与 `data-i18n-title`。
   */
  function apply(root) {
    const scope = root ?? document;
    for (const node of scope.querySelectorAll(TEXT)) {
      // ⚠️ 用 `textContent`：字典是**我们自己**的字面量，但这条规矩不因为「是我们写的」
      // 就松掉 —— 将来有人把动态值拼进字典就是一个注入点。带标记的走 `html()`。
      node.textContent = t(node.dataset.i18n);
    }
    for (const node of scope.querySelectorAll(TITLE)) {
      node.title = t(node.dataset.i18nTitle);
    }
    for (const node of scope.querySelectorAll(PLACEHOLDER)) {
      node.placeholder = t(node.dataset.i18nPlaceholder);
    }
    for (const node of scope.querySelectorAll(RICH)) {
      node.innerHTML = html(node.dataset.i18nHtml);
    }
  }

  /** 摘掉「还没刷完」那块遮布。
   *  ⚠️★ 只有 `boot.js` 在**非源语言**上贴过它；中文用户这条路径上什么都没发生。 */
  function ready() {
    delete document.documentElement.dataset.i18n;
  }

  window.I18N = {
    LOCALE_KEY,
    SOURCE,
    LOCALES,
    DICTS,
    locale,
    setLocale,
    t,
    fill,
    say,
    html,
    apply,
    ready,
  };
})();
