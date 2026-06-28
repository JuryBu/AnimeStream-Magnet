# Task_1 · AnimeStream-Magnet 执行清单

> 对应 [Plan_1.md](Plan_1.md)。每个 Stage 完成后自主核验（顶级挑剔视角），通过再勾。
> 发现「之后 Stage 可改进」记到文末「待复核/小本本」；发现「之前 Stage 可改进」直接回头改。
> 验证统一用 web-fetcher 调 Electron（`npm run dev` 起 5173 + electron）。

---

## Stage 0：接手准备（已完成）

- 目标：摸清现状、复原意图、去敏感、建 git 与 Plan
- 执行清单：
  - [x] 全子系统逆向测绘 + 磁链失败根因诊断（workflow）
  - [x] 去敏感深度审核（workflow）；成人磁链换 Sintel
  - [x] `.gitignore` + 本地 git init + baseline commit `62988a7`@master + 切 `dev` 分支
  - [x] 关键背景写入 memory-store（5 条）
  - [x] 建 plans/ 体系（index + Plan_1 总纲 + Task + 各 Stage 细化）
- 证据：commit 62988a7；memory workspace 已建

---

## Stage 1：磁链解析可靠性内核（后端）

- 目标：把 Electron 生产路径解析成功率拉到可日常用；根治参数漂移
- 依据：`Plan_1_stage1_解析可靠性.md`、根因表 #1/#2/#3/#4
- 执行清单：
  - [x] 新建 `electron/torrentConfig.mjs`：共享 tracker 列表（12 个 udp/http，wss 分离）、WT_OPTIONS `{dht:true,utp:false}`、ADD_OPTIONS、TIMEOUTS、classifyTimeout
  - [x] `torrentManager.mjs`：`new WebTorrent(WT_OPTIONS)` + `client.add(uri,{...ADD_OPTIONS})` + 分级双 timer + pending 跟踪 + getPendingMagnets/cancelPending/cancelAllPending
  - [x] `mockApi.mjs` 改为 import 同一份 `torrentConfig`（删本地 publicTrackers，消除漂移）
  - [x] 解析超时改分级：25s 死种早判 + 90s metadata 硬上限 + classifyTimeout 区分「无 peer」/「连接慢」
  - [x] 修 `useParse.jsx:49` 空卡片 bug：`if(result && result.success)` + 补 else 喂 setError
  - [x] 解析细日志：`[解析开始]/[Metadata]/[解析就绪]/[解析失败·原因]` 结构化日志
  - [x] 补 Electron IPC：main.mjs 三 handler + preload.cjs 三暴露（GET_PENDING/CANCEL_PENDING/CANCEL_ALL）
- 验收：
  - [x] 静态：5 文件语法 OK；无裸 `new WebTorrent()`、无残留解析超时漂移
  - [x] 引擎级实测：共享配置自检全对；真实解析 Sintel **2.6s/3peers/11文件**（证明 tracker+dht 生效）
  - [x] **Electron 实机验证**（desktop_launch + CDP）：真 app 跑 Sintel → 真文件卡「Sintel 文件数11」，**空卡片消失确认**（死种/取消 UI 留 Stage 2/3 接线后验）
- 证据/产物：commit（见下）；引擎验证输出 2.6s 解析成功

---

## Stage 2：主题一致性与可读性（前端）

- 目标：界面顺眼、任何壁纸下都看得清、切页流畅
- 依据：`Plan_1_stage2_主题可读性.md`、用户实机截图反馈
- 执行清单：
  - [x] `main.mjs`：`frame:false` + `Menu.setApplicationMenu(null)` + 最大化状态推送
  - [x] 新建 `src/components/TitleBar.jsx`：玻璃标题栏（图标+标题 + 最小化/最大化/关闭，drag/no-drag，订阅最大化态）
  - [x] preload + main + api 适配层 补窗口控制 IPC（minimize/toggleMaximize/close/isMaximized/onMaximizeState）
  - [x] `Sidebar.jsx`：未选中 `text-gray-600→text-white/85` + `nav-label` 阴影；`.glass-dark` 0.4→0.62
  - [x] `App.jsx` 重排为 flex-col + `min-h-0`；内容区换 `<ContentSurface>`（深玻璃 + 受壁纸 opacity 联动的 `--veil` 蒙版 + 文字阴影）
  - [x] 流畅度：useTorrent 轮询签名去抖（值不变不 setState）；`.card`/`.input-glass` 去嵌套 backdrop-filter
  - [x] 深底化连带：集中 CSS 重映射 `.content-surface .text-gray-X / .bg-gray-X`（类级根治 56 处深灰文字 + 浅灰按钮底，覆盖全部页面）
- 验收：
  - [x] 静态：`npm run build` 通过（431 模块零错）
  - [x] 视觉（web-fetcher 截 vite preview 生产包）：解析页 + 设置页确认——标题栏自绘成功、侧边栏白字清晰、内容区深玻璃下标题/副标题/空状态/输入/按钮/分区文字全部可读
  - [x] **Electron 实机验证**（desktop_launch + CDP）：frame:false 无边框✓、最大化(铺满+图标变还原)✓、还原✓、关闭✓、用户真实壁纸下文字全清晰✓
- 证据/产物：commit（见下）；preview 截图 解析页/设置页
- 注：切页动画 mode 调整（步骤9c）暂缓——静态截图难验且改 mode 有重叠风险，ROI 低，记入小本本

---

## Stage 3：并发解析 + 真·可中止（后端）

- 目标：多磁链并发解析（高速且稳定）、卡住的能真中止
- 依据：`Plan_1_stage3_并发与取消.md`
- 执行清单：
  - [x] `pendingMagnets` 机制 + IPC（Stage 1 已建，Stage 3 精修）：addMagnet 加去重 + 统一 `finish()` 收尾（修双 timer 取消空转）+ `CANCELLED` 哨兵；getPendingMagnets 补 `elapsed`/回填 name
  - [x] preload + main 的 GET_PENDING_MAGNETS/CANCEL_PENDING/CANCEL_ALL_PENDING IPC（Stage 1 已通）
  - [x] `useParse.jsx`：串行 for-await 改 **worker 池受控并发**（上限 4）；加 `cancelledRef` 让取消对未开始队列项也生效；CANCELLED 静默不弹错
  - [x] 验证 ParsePage 取消单个/全部按钮桌面端真生效
- 验收（**Electron 实机** desktop_launch+CDP）：
  - [x] 并发：4 个磁链同时进 pending 台账（池上限4）✓
  - [x] pending 面板「正在后台解析 N 个」+ getPendingMagnets 返回 elapsed ✓
  - [x] 全部中止：台账 4→0、面板消失、**无 CANCELLED 误报红条** ✓
  - [x] 死种 → 「找不到做种者」人话提示、不出空卡片 ✓
- 证据/产物：commit（见下）；实机截图（pending面板 / 中止后干净空状态）

---

## Stage 4：临时下载 / 永久保存 打通（全栈）

- 目标：三合一的「存」真正可用，临时(缓存)/永久(下载目录)二分
- 依据：`Plan_1_stage4_保存.md`
- 执行清单：
  - [x] 新建 `electron/torrentPaths.mjs`：`resolveCacheFilePath`（=join(CACHE_DIR,file.path)，逐行核实 fs-chunk-store addUID=false）+ `isCacheFileComplete`（磁盘真实大小）+ 文件名保留字符清洗
  - [x] `saveFile` 校准源路径（根除多文件 ENOENT）+ 磁盘大小校验 + 异步拷贝 + 拷后字节复核 + alreadyExists 短路
  - [x] FileList 加「临时下载/永久保存」双按钮 + 三态（pending转圈/done✓/error✗）；ParsePage 拆 download/save 状态机 + handleSave + 文件级进度轮询驱动 canSave + 本地 saveError
  - [x] mock 同步用共享 torrentPaths（save srcPath + stream 4候选→单条）保持调试一致
  - [x] skipVerify 决策：保持 true，但保存完整性改用磁盘真实大小双保险（不信任虚高 progress）
- 验收（**Electron 实机** + 字节比对）：
  - [x] 路径单测：单/多文件/含空格/含保留字符 resolveCacheFilePath 全正确
  - [x] 多文件种子 Sintel：解析→临时下载 Sintel.de.srt→进度100%自动点亮保存→永久保存→**下载目录文件 1652字节，与缓存源 cmp 逐字节一致** ✓（正是旧代码 ENOENT 的失败用例）
  - [x] 三态 UI：下载✓绿 + 保存✓粉 双按钮可见；进度显示(·100%/·0.5%)；未下完文件保存按钮置灰
- 证据/产物：commit（见下）；实机截图 + cmp 字节比对输出

---

## Stage 5：边下边播就绪探测（后端）

- 目标：减少「点播放转圈最后失败」，缓冲 vs 失败可区分
- 依据：`Plan_1_stage5_流媒体.md`
- 执行清单：
  - [x] `streamServer` 重写：`probeStreamReady`（窗口内 readable 才放行，超时回503，复用已就绪流）杜绝空206
  - [x] `sendError` 结构化错误（404/503/500 带 code）；handleRequest 改 async + try/catch + req.close 释放流
  - [x] `parseRange` 修 MP4 后缀 Range `bytes=-N`（旧版 NaN）
  - [x] VideoPlayer 改状态机（probing/buffering/ready/failed）+ 探测fetch + 503自动重试（替代15秒死等）
  - [x] 磁盘直读：复用 Stage4 的 torrentPaths（单条确定路径，比 mock 4候选更准）；torrentConfig 加 CACHE_DIR/STREAM_PROBE_MS 共享常量
  - [x] mock 同步修两个假成功坑（waitForReady「有peer就放行」→false；streamReady 3s `resolve(true)`→8s `resolve(false)`）
- 验收（**Electron 实机 curl + 截图** + 单测）：
  - [x] parseRange 单测：bytes=-50000→{950000,999999}（MP4尾修复）、非法→null 全对
  - [x] curl streamServer：磁盘直读 206 Content-Range `0-99/1652`；后缀 `bytes=-50`→`1602-1651/1652`；死种→`{code:TORRENT_NOT_FOUND}` 结构化404
  - [x] VideoPlayer 实机：点 Sintel.mp4 播放→探测206→ready 态 Plyr 完整渲染（状态机正常）
- 证据/产物：commit（见下）；curl 输出 + 播放器截图

---

## Stage 6：主题自适应开关 + 种子健康度（前端）

- 目标：主题可选跟随壁纸；解析结果显示种子健康度帮判断
- 依据：`Plan_1_stage6_主题自适应.md`
- 执行清单：
  - [x] **6a 健康度**：main ADD_MAGNET 补 numPeers/length；新增 utils/health.js（getHealth→等级/色/可播性，诚实「连接源」）；ParsePage 卡片健康度徽章+轮询拿peers；FileList 视频可播性圆点（commit 47c6fbd）
  - [x] **6b 主题开关**：设置加「外观主题」三选一（深色玻璃/跟随壁纸/浅色玻璃）+ electron-store 持久化(GET/SET_THEME_MODE/SET_WINDOW_BG IPC)
  - [x] 壁纸主色采样：新增 useThemeColor.js（canvas 32×32 均值+亮度,零依赖,跨域污染兜底）+ useTheme.jsx（注入 CSS 变量+data-theme+回写窗口色）
  - [x] Stage2 玻璃面token化：.glass-dark/.content-surface 吃 --surface-*；灰字remap 限 [data-theme=dark]（浅色主题灰字保持深色）；Sidebar 文字吃 --sidebar-text
- 验收（**Electron 实机**）：
  - [x] 健康度：Sintel 解析→🟢源充足·14 peers·可以流畅预览 + 视频绿色可播性圆点 ✓
  - [x] 主题切换：浅色玻璃→内容区转浅+文字转深+灰字remap关闭仍可读+active高亮 ✓；跟随壁纸→采样明亮壁纸→data-theme=light、surface浅、**无 SecurityError** ✓
- 证据/产物：commit 47c6fbd(6a) + 见下(6b)；健康度/浅色/跟随壁纸截图

---

## Stage 7：功能增强（增强）

- 目标：补做高价值自用功能
- 依据：`Plan_1_stage7_增强.md`
- 执行清单：
  - [x] **7-A 历史一键重解析**：HistoryPage 重解析按钮真调 useParse.addMagnet+跳转（修「刷新图标实则只复制」）；复制拆独立按钮（commit 439e485）
  - [x] **7-B 收藏夹**：main store favorites + GET/ADD/REMOVE/UPDATE_FAVORITE IPC；preload/api（浏览器 localStorage 降级,免补 mock）；useFavorites.jsx Provider（全局星标同步）；FavoritesPage 页 + 侧边栏 ⭐入口 + 路由；ParsePage 卡片收藏星标；main ADD_MAGNET 返回 magnetUri（供收藏）
  - [x] **7-C 下载队列**：DownloadPage 加排序(添加时间/进度/名称/状态) + 多选 checkbox + 批量暂停/恢复/删除(前端循环单条IPC,零后端改动,build验证)。优先级暂缓(投机,留未来带宽调度)
- 验收（**Electron 实机**）：
  - [x] 收藏：解析 Sintel→点卡片星标→收藏夹台账1条(name+magnetUri正确)→收藏页渲染+侧边栏⭐入口 ✓
  - [x] 顺带证明 electron-store 跨启动持久化（新进程主题仍为上次所设浅色）
- 证据/产物：commit 439e485(7-A) + 见下(7-B)；收藏页截图。**7-C 留待后续**

---

## Stage 8：收尾 + 生产打包 + push

- 目标：从「dev 能跑」到「双击 exe 就能日常用」并推上 GitHub
- 依据：`Plan_1_stage8_收尾.md`
- 执行清单：
  - [x] 字体本地化：@fontsource/nunito **latin 子集**（4 woff2 打进 dist，离线零回退）；删 Google Fonts CDN+CSP收敛；M PLUS 不打包（日文上百子集、中文回退系统字体）（commit 5b2c838）
  - [x] 清死代码：showInFolder 重复定义已删（downloadingStatus 在 Stage 4 已改为真用的 download/saveStatus，非死代码）
  - [x] 加 remote + push：**线上抽查全绿**（成人hash从未入历史/无绝对路径/无>5MB/敏感目录全未追踪）→ 合并 dev→**main** → push 到 https://github.com/JuryBu/AnimeStream-Magnet ✓（远端 main = 本地 5b2c838）
  - [ ] electron-builder 打 exe —— **用户决定暂缓**（StartApp.bat 够用，自用不需分发 exe；缺 public/icon.ico 留待打包时补）
  - [ ] 设计令牌收敛（index.css vs tailwind glass 值微差）—— 小事，留小本本（Stage2/6 已用 CSS 变量重做玻璃主题，旧 --glass-white 漂移已基本不影响）
- 验收：去敏感扫描全绿；push 成功，本地=远端一致
- 证据/产物：commit 5b2c838；远端 main ref 5b2c838；仓库 https://github.com/JuryBu/AnimeStream-Magnet

---

## Stage 9：解析能力增强 + 输入框体验修复 + 根目录整洁（用户第二轮反馈）

- 目标：根治用户实机反馈的 4 问题（图标重合 / 文字恒白 / 解析能力弱 / 根目录乱）
- 依据：`Plan_1_stage9_解析增强与体验修复.md`
- 执行清单：
  - [x] 问题1 图标重合：`.input-glass` 移入 `@layer components`，让 Tailwind `pl-12` 能覆盖其 padding（根因=普通 CSS 优先级高于 @layer utilities）；真机验证间距正常
  - [x] 问题2 文字恒白：color 改 `var(--surface-text)` 跟随主题、placeholder 用 color-mix；真机切 light 主题 evaluate 实测 inputColor=rgb(42,42,58)=#2a2a3a；顺手关 spellcheck/autocomplete
  - [x] 问题3 解析增强：双赛道竞速（P2P + .torrent 缓存兜底）。新增 `metadataFetcher.mjs`（https/gzip/忽略SSL/重定向/Promise.any 多站竞速）；`torrentConfig` 加 TORRENT_CACHE_SITES(itorrents.org/.net)+CACHE_FETCH_TIMEOUT_MS(12s<NO_PEERS 25s)；`addMagnet` 抽 handleReady 统一就绪 + 竞速切换。itorrents 实测 200/3.8s、buffer→ready 403ms；真机 Sintel 秒解析
  - [x] 问题4 根目录整洁：git rm test-magnet.mjs/test-webtorrent-simple.mjs；删 server*.log；数据目录(Sintel/、test-download/、缓存成人残留)列给用户定夺
  - [x] **★ Stage 9.1 关键修复（缓存赛道从未触发的 bug）**：用户实测「死种/无 peer 资源仍解析不出列表」。深度调研(7子代理workflow)+实测定位真凶——`addMagnet` 里 `const infoHash = torrent.infoHash` 同步取是 **undefined**（webtorrent 的 infoHash 要【下一 tick】才就绪），导致 `if(infoHash)` 判空、缓存赛道根本没启动；Stage 9 当初只测 P2P 能成的 Sintel，把这 bug 盖住了。修复：infohash 改从 magnet URI 正则提取(立即可用) + base32 用 setImmediate 兜底。验证：FC2 磁链(itorrents 有缓存30743B 但全网0 peer/DHT仅1节点)从「25s 判死种失败」→「2s 出 35 文件」；单元测试(真实 addMagnet)+ 真机 Electron(CDP绕过坏掉的desktop_launch)端到端双验证
- 验收：vite build 绿；真机 Electron 四问题逐一验证通过；缓存赛道修复后 FC2 真机端到端 PARSED/35文件/无死种错误
- 证据/产物：commit 00ca1d0(功能) + 0d7aaeb(缓存赛道修复)；新增 electron/metadataFetcher.mjs；改 torrentConfig/torrentManager/index.css/ParsePage

---

## Stage 10：启动体验 + 连源增强 + 播放诚实化（接力自 CC 对话轮次30）

- 目标：启动脚本收尾 + tracker 换血(补 HTTPS 连源) + 死种播放诚实提示
- 依据：`Plan_1_stage10_启动与连源体验.md`；接力自 CC 对话 `ce6a557f` 轮次30（AI 做到一半撞 API 400「organization disabled」中断，转 WSF）
- 接力断点：StartApp.bat 改完未提交；trackerSource.mjs 半成品且坏（缺 config 常量会崩）；播放诚实提示未动
- 执行清单：
  - [x] **A tracker 换血**
    - [x] `torrentConfig.mjs` 补 `TRACKER_LIST_URLS`(all_https+best 榜, jsdelivr+raw 冗余) / `TRACKER_FETCH_TIMEOUT_MS=8s` / `MAX_ANNOUNCE_TRACKERS=30` + `HTTPS_TRACKERS` 写死兜底；`NODE_TRACKERS` 改 HTTPS 优先合并去重
    - [x] `trackerSource.mjs` 修好(import 换 `NODE_TRACKERS`/`MAX_ANNOUNCE_TRACKERS`) + `prioritizeAndCap` HTTPS 优先排序 + 限流 30 + 全失败兜底回 `NODE_TRACKERS`
    - [x] `torrentManager.mjs` 接线：import `fetchBestTrackers`；构造异步拉榜缓存 `this.announceList`(初始=写死兜底,不阻塞)；赛道A + 缓存赛道两处 `client.add` 用 `announce: this.announceList`
    - [x] sandbox 实测：4 URL 国内全可达 200(438ms~1.4s)；all_https=14 条 HTTPS；`fetchBestTrackers()` 返回 30 条(HTTPS 15 全排最前+http2+udp13)、限流准、HTTPS 优先=true
  - [x] **B 播放诚实提示**
    - [x] `streamServer.mjs` probe 超时按 `numPeers` 分流：0→`NO_SOURCE`(该资源无人做种)，>0→`STREAM_NOT_READY`(缓冲中)
    - [x] `VideoPlayer.jsx` 加 `isDeadTorrent` 态；503 先读 `code`：`NO_SOURCE` 立即 failed 不重试 + 红色「换磁链」文案(不显示 VLC 按钮)；有源维持重试
    - [x] **弱种快速失败**(用户追加)：streamServer `STREAM_NOT_READY` 返 `downloaded`；VideoPlayer 加 `STALL_LIMIT=3` + lastDownloaded/stalled，连续 3 次零增长即判「传输停滞」失败(治「有 peer 传不动」的傻等 ~72s)；死种中央副文案改「建议换一个磁链」
  - [x] **C 启动脚本**：代码完成(纯 ASCII LOGO + 直连 electron.exe + 退出只杀本项目 electron/5173 node)；真机 electron 直连启动验证 OK；LOGO/前半段 CC 已验
- 验收：
  - [x] 静态：trackerSource import 跑通(sandbox)；`npm run build` 绿(440 模块/7.15s)；后端 4 mjs `node --check` ALL_SYNTAX_OK；两处 add 均用 announceList
  - [x] 引擎实测：榜单 4/4 可达；HTTPS 15 条；列表 HTTPS 在前、总数=30、含兜底
  - [x] Electron 实机(CDP 9223)：主进程日志「🔗 tracker 换血完成：30 个（HTTPS 15）」；解析 Sintel 3s/11文件、健康度「源充足 8 peers」(连源真改善)；UI/标题栏/健康度徽章/下载保存正常
  - [x] **死种 NO_SOURCE 端到端**(用户提供的死种磁链)：后端 fetch 未缓存视频文件 → **8.4s 返 NO_SOURCE/numPeers=0**；前端点播放 → 红色死种框「无人做种(死种)」+「换用 VLC 也无效,建议换磁链」+ 无外部播放器按钮，**真机截图确认**
  - [~] 弱种 stalled 端到端：逻辑+静态已验(build 绿)、STREAM_NOT_READY 基础分支真机过；「有 peer 传不动→3 次停滞失败」因 peer 数动态不可控未端到端复现
  - [~] StartApp.bat 完整退出清理：代码审查确认(taskkill electron + netstat 5173 node，不误杀其它 node)；完整双击流程建议用户体验
- 证据/产物：commit `17c78bc`+`1b2c15f`（**已 push main**，`ed244a6..1b2c15f`，去敏感审查通过）；真机日志 tracker 换血 30/HTTPS15 + Sintel 3s/11文件/8peers + 死种 8.4s NO_SOURCE；sandbox fetchBestTrackers 30 条 HTTPS 优先

---

## 待复核 / 小本本

- [ ] `saveFile` 路径在多文件种子下的真实行为待 Stage 4 实测确认（别照搬 mock 的 4 候选路径试探，要收敛成确定逻辑）
- [ ] `skipVerify` true/false 对边下边播与保存的影响，Stage 1/4 一并定论
- [ ] `client.get` 去重命中分支未 `registerTorrent`，可能「种子在但播放 404」（torrentManager.mjs:55-60），Stage 1 或 5 顺手加幂等注册
- [ ] CORS `*` + stream 端点无鉴权：本机服务问题不大，但若未来考虑可加 token
- [ ] mock 与 Electron 收敛后，评估 mock 是否长期保留（当前留作调试）
- [ ] （Stage9）mock 后端接入缓存赛道（metadataFetcher 已是共享模块，可直接复用）
- [ ] （Stage9）缓存 fetch 加 AbortController：cancel 解析时同步中止在途 HTTP（当前靠 settled 丢弃，fetch 仍后台跑到超时，无害但不优雅）
- [ ] （Stage9）缓存命中切换可更聪明：A 已有 peer 且将 ready 时是否值得为缓存 destroy A（当前一律缓存优先）
- [ ] （Stage9）调研 itorrents 失效时的冗余缓存源 / 国内镜像
- [x] ⭐（Stage9.1 实测 → **Stage 10 已实现**）tracker 换血：实测 12 个写死 tracker 几乎全超时（解析全靠 DHT）→ Stage 10 改运行时拉 ngosang `trackers_all_https` 榜（HTTPS 优先 + 限流 30 + 写死兜底），真机换血 30 个(HTTPS 15)、连源 8 peers
- [ ] （Stage9.1 实测）DHT bootstrap 健康度 + 预热（FC2 诊断时 DHT 偶发仅 1 节点，热门 Sintel 时 65 节点）
- [ ] （Stage9.1 调研）真死种播放：纯客户端信息论无解；要追平在线工具需 debrid(国内梯子/付费/隐私留痕三重不匹配，暂缓) 或服务端缓存(脱离单机定位)。可选低成本兜底：检测到无源时给 webtor.io 外链跳转
