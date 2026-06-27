# Plan_1 Stage 9 · 解析能力增强 + 输入框体验修复 + 根目录整洁

> 第二轮用户反馈（2026-06-27）。用户实机使用后提了 4 个具体问题，本 Stage 逐一根治。
> 决策准则照旧：**扩展性之上 · 为未来留设计 · 能优化体验都做 · 解决根本不治表面 · 不怕麻烦**。

---

## 背景：用户的 4 个反馈（原话归档）

1. 「输入框的链接符号和文本重合了」
2. 「输入框的文本始终是白色，不会随着背景变化变化，导致亮色背景就看不见」
3. 「网上不少磁链我在别的解析器（如蟒蛇下载）能解析到内容，咱们这边就不行。咱们目前解析逻辑是什么？能不能和 GitHub 开源项目对比一下 fetch 资源的不足？」
4. 「根文件夹一堆零散文件，应该只有必要文件（bat、gitignore 等）」

---

## 问题 1：输入框图标与文本重合

### 根因
- `ParsePage.jsx` 输入框用 `className="input-glass pl-12 pr-4"`：图标 `absolute left-4`，靠 `pl-12`(48px) 给文本让位。
- 但 `src/index.css` 的 `.input-glass` 写了 `padding: 0.875rem 1rem`（左右各 16px）。
- **它是普通 CSS（不在任何 `@layer` 内），优先级高于 Tailwind 的 `@layer utilities`**，于是 `pl-12` 被压掉，文本实际只缩进 16px，正好钻进图标底下。

### 修复
把 `.input-glass`（含 `:focus`、`::placeholder`）整体包进 `@layer components { }`。Tailwind 层级是 base < components < utilities，进了 components 层后，utilities 的 `pl-12 / pr-4` 就能正常覆盖其 padding。这是符合 Tailwind 设计的根治，而非 `!important` hack。

### 验证
真机 Electron 截图：占位符 `magnet:?xt=urn:btih:...` 与图标间距正常，无重合。

---

## 问题 2：输入框文本恒为白色，亮背景看不见

### 根因
- `.input-glass { color: #f3f3f7 }` 写死近白色。
- `<input>` 默认 **不继承** 父级 `color`（UA 样式 `color: fieldtext`），所以即便父容器 `.content-surface` 设了主题字色，input 也无视，恒白。
- 用户主诉「不随背景变化」——期望文字跟随明暗自动反色。

### 修复
- `color: var(--surface-text, #f3f3f7)` —— 跟随主题变量。`useTheme.jsx` 注入：dark→`rgba(240,240,248,0.92)`(浅)、light→`#2a2a3a`(深)、wallpaper→按壁纸明暗自适应。
- `::placeholder` 改 `color-mix(in srgb, var(--surface-text) 50%, transparent)`，亮暗主题都半透可读（Chromium 111+ 支持 color-mix，Electron 28=Chromium 120 OK）。

### 验证（硬证据）
真机切到「浅色玻璃」主题后 evaluate 读取：
```
dataTheme=light, --surface-text=#2a2a3a, inputColor=rgb(42, 42, 58)
```
inputColor 完全等于 --surface-text，证明绑定成功、随主题变化。
（注：evaluate 内「同步改 --surface-text 立即读 color」会得到旧值，是 getComputedStyle 对 custom property 解析的时序假象，真实切主题不受影响。）

### 顺手
磁链输入框加 `spellCheck={false} autoComplete="off" autoCorrect="off"`，去掉浏览器把磁链当单词的红色拼写波浪线。

---

## 问题 3：解析能力增强（本 Stage 核心）★

### 现状逻辑（增强前）
纯 P2P：`client.add(magnet)` → 靠 UDP/HTTP tracker(12个) + DHT + BEP9(ut_metadata) 找 peer 要 metadata。
**天花板：死种（无 peer）= 必然失败**，因为 metadata 只存在于 peer 身上。这正是「很多磁链解析不出」的根因。

### 调研结论（对比开源项目，exa 检索）
- aria2 `--bt-metadata-only`、torrust/hash2torrent(rqbit)、bep9-metadata-dl 等——本质都还是「靠 DHT/peer 拿 BEP9 metadata」，死种同样无解。
- **真正的能力差距在「.torrent 缓存站」**：把 infohash 直接 HTTP 查公共缓存站，拿到 .torrent 文件 → 内含完整文件列表，**完全不依赖能否连上 peer**。蟒蛇下载等能解析死种，多半就靠这类兜底。
- `itorrents.org`：URL = `https://itorrents.org/torrent/{HEX大写}.torrent`。2026 实测它是**唯一稳定可用**的公共缓存站（来源：N4rr34n6/Torrent-Search-Tool 的 2026 实测注释）。常用自签证书，需忽略 SSL 校验。
- 缓存站**只对「曾被缓存过」的种子有效**，不是万能，故只作 P2P 的兜底/提速赛道，不替代 P2P。

### 可行性实测（动代码前先验证）
- `curl itorrents.org/.../{Sintel大写hash}.torrent` → **HTTP 200, 23415 字节, 3.8s**，国内网络直连可达。
- 拉来的 .torrent buffer 喂 `client.add(buffer)`（dht/tracker 全关）→ **403ms ready，列出 Sintel 全 11 文件**。证明「有完整 metadata 就能秒就绪，零网络依赖」。
- `metadataFetcher` 自身：命中 1595ms（并发双域名取最快），未命中正确返回 null 不抛。

### 实现：双赛道竞速

**新增 `electron/metadataFetcher.mjs`**（纯 Node 内置模块，无新依赖，两后端可复用）：
- `fetchOne(url)`：https/http + 忽略自签证书(`rejectUnauthorized:false`) + 重定向跟随 + gzip/deflate 自适应解码 + 超时 + bencode 合法性校验（首字节 `d`，挡 HTML 错误页）+ 8MB 上限保护。
- `fetchTorrentFromCache(infoHashHex, timeoutMs)`：多站点 `Promise.any` 并发竞速，第一个成功者胜出，全失败归一为 `null`（不抛）。infohash 非 40hex 直接返回 null。

**`torrentConfig.mjs` 新增配置**：
- `TORRENT_CACHE_SITES`：`itorrents.org` + `itorrents.net`（`{HASH}` 占位，fetch 时换大写 HEX）。
- `CACHE_FETCH_TIMEOUT_MS = 12_000`：**刻意 < `NO_PEERS_GRACE_MS`(25s)**，保证死种早判前缓存赛道必有结论，两套超时逻辑不打架。

**`torrentManager.addMagnet` 改造为竞速**：
- 赛道A：原 `client.add(magnet)` P2P。
- 赛道B：`fetchTorrentFromCache(torrent.infoHash)` 并发拉缓存。
- `handleReady(t, via)`：统一就绪处理（deselect / torrents.set / registerTorrent / resolve），A 的 ready 和 B 的 add(buffer) ready 都走它，幂等（settled 互斥）。
- 缓存命中切换：同 infohash 不能在 client 内共存 → `torrent.destroy(回调)` 里再 `client.add(buffer)`，确保 infohash 释放后再 add，避免 duplicate。
- timer 容错：`numPeers/metadata` 读取用 try 包裹（torrent 可能已被缓存赛道销毁）；死种早判增加 `&& !cacheTorrent` 条件，缓存切换后不误判。
- 赛道A `error`：仅当连 infohash 都没有（缓存无从启动）才立即 reject，否则交给缓存赛道 / timer，避免误杀。

### 竞速收益
- 死种但缓存有 → 救活（能出文件列表、能收藏，虽无 peer 下不了内容）。
- 慢种 → 缓存通常 1-4s，比 P2P 的 BEP9 握手快，顺带提速。
- 成功的常规资源 → 两赛道取最快，体验只增不减。

### 真机验证
输入 Sintel magnet → 秒级解析 → `📦 Sintel · 🟢 源充足 8 peers · 文件数 11`，Sintel.mp4 + 10 字幕全列出。

---

## 问题 4：根目录整洁

- `git rm test-magnet.mjs test-webtorrent-simple.mjs`（开发期验证脚本，已无用；git 历史可恢复）。
- 物理删 `server.log / server_err.log / server_output.log`（运行日志，本就 gitignore）。
- 保留的必要文件：`.gitignore / README.md / StartApp.bat / index.html / package*.json / postcss.config.js / tailwind.config.js / vite.config.js`。
- 数据目录 `Sintel/`、`test-download/`（均 gitignore，不入仓库）+ 系统临时缓存里的二月成人测试残留 → **列给用户定夺，不擅自删大数据**。

---

## ★ Stage 9.1：缓存赛道从未触发的 bug + 死种深度调研定论（第二轮反馈）

> 用户实测「死种/无 peer 资源仍解析不出列表」。7 子代理 workflow 深度调研 + 本机实测，定位真凶并修复。

### 真凶：缓存赛道一次都没真正跑过
- `addMagnet` 里 `const infoHash = torrent.infoHash` 同步取值，但 **webtorrent 在 `add()` 后 infoHash 要到下一 tick 才就绪**（同步取是 `undefined`，已写脚本实测坐实）。
- 于是 `if(infoHash)` 判空 → 缓存赛道根本不启动 → 只剩死掉的 P2P → 25s 判死种 reject。
- Stage 9 当初只用 P2P 本身能成的 Sintel 验证，把这个 bug 完全盖住了。
- **修复**：infohash 改从 magnet URI 正则提取（`/xt=urn:btih:([0-9a-fA-F]{40})/`，立即可用）+ base32 磁链用 `setImmediate` 兜底下一 tick 的 `torrent.infoHash`。
- **验证**：FC2 测试磁链（itorrents 缓存有 30743B、但全网 0 peer、DHT 仅 1 节点）从「25s 判死种失败」→「2s 出 35 文件」；单元测试（真实 `addMagnet`）+ 真机 Electron（CDP 绕过坏掉的 desktop_launch）端到端双验证 PARSED/35 文件/无死种错误。

### 死种能解析/播放的真相（调研定论）
- **在线工具「秒播死种」≠ 客户端更强，而是服务端架构**：开源标杆 webtor.io = 机房集群下载 + 永久缓存(S3/Vault) + FFmpeg 转码 HLS，用户播的是服务器副本；debrid(Real-Debrid/TorBox) = 全球共享缓存。真·0 seeder 内容物理不存在于网络，纯客户端信息论上无解（webtor 官方博客自己承认）。
- **三类死种**：真死种(谁都救不了) / 假死种(还有 peer 只是家用 NAT/限速连不上，客户端可优化) / 已缓存死种(只有 debrid 能救)。
- **蟒蛇「瞬间出列表」靠自建 DHT 爬虫种子库**(常年挂 DHT 节点被动收 infohash + BEP9 抓 metadata 存库，查询毫秒返回)，不是实时解析。它也播不了真死种(用户实测蟒蛇同样 0B/s)。
- **我们的对应能力**：`.torrent` 缓存站(itorrents) 就是我们的「种子库」——**修复后只要缓存站有，就能秒出列表**。播放真死种仍无解。

### debrid 路线结论（用户选「先免费验证」，结果路堵）
- TorBox **免费层不给 API key**（API 在付费墙后，需 Upgrade to Access API）→ 免费验证不可行。
- 但实测 itorrents 对 FC2 + 二月成人测试组**都命中**(30743B)，说明缓存兜底修好后已能出这些列表，**不必非走 debrid**。
- debrid 三重不匹配本项目（国内要梯子 / 付费 / 隐私从匿名变留痕），暂缓，留作未来可选赛道 C。

### 实测发现的次要短板（未改，进小本本）
- **tracker 几乎全超时**（实测 9 种告警），解析全靠 DHT；冷门种 DHT 人少时无 tracker 兜底 → 该换国内可达的 HTTPS tracker / 运行时拉 ngosang best 榜。
- DHT 偶发只 1 节点（FC2 诊断时）→ bootstrap 健康度 / 预热可优化。
- uTP 禁用、无 UPnP 端口映射 → 对真死种无效（CGNAT 用户占比高），按对抗验证建议**搁置**。

---

## 待复核 / 留给未来的设计

- mock 后端接入缓存赛道（当前只 Electron 接了；metadataFetcher 已做成共享模块，可直接复用）。
- 缓存 fetch 加 `AbortController`：cancel 解析时同步中止在途 HTTP（当前 cancel 后靠 settled 丢弃结果，fetch 仍在后台跑到超时，无害但不优雅）。
- 更多缓存源 / 国内可达镜像调研（itorrents 万一失效的冗余）。
- 缓存命中切换策略可更聪明：A 已有 peer 且快 ready 时，是否值得为缓存 destroy A（当前一律缓存优先，简单但偶尔浪费 A 的握手）。
- `client.get` 去重命中分支仍未 registerTorrent（沿用旧逻辑，见 Task 小本本）。
