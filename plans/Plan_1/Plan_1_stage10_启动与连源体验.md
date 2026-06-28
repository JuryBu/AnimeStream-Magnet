# Plan_1 · Stage 10 · 启动体验 + 连源增强 + 播放诚实化

> **接力说明**：本 Stage 是从 CC（claude-code）对话 `ce6a557f` 的**轮次30** 接力而来。
> 那一轮用户提了三块反馈，AI 做到一半时撞上 `API Error: 400 This organization has been disabled` 被硬切断，
> 转到 WSF（Windsurf）端继续。轮次30 的工作**一行都没 commit**，半成品散落在工作区（见下）。
> 本 Stage 的使命：把这三块收尾干净、验证、提交。

---

## 一、目标（做完达到什么可见效果）

1. **启动更快、更好看**：双击 `StartApp.bat` 时命令行有清爽 LOGO、分步进度提示；electron 直连启动（不再走 npx 二次解析）；退出时只清理本项目进程，**不再误杀其它项目的 node**。
2. **「暂无连接源」肉眼可见地改善**：解析/播放时能连上的 tracker 变多——尤其补上 **HTTPS(443/TCP) tracker**，绕开「用户网络对 UDP 有 QoS 限制、写死的 12 个 tracker 几乎全超时」这个老问题。tracker 列表能**运行时拉最新榜单**，不再写死过期。
3. **死种播放不再傻等**：播放真死种（全网 0 做种者）时，**立刻**诚实告知「该资源无人做种、无法播放」，不再转圈傻等 6 次重试 × 4 秒 = 24 秒。有人做种只是慢的，仍正常缓冲重试。

> ⚠️ 范围声明：本 Stage **不碰** debrid（付费/梯子/隐私三重不匹配，已在 Stage 9.1 调研定论搁置）、**不碰** 真死种的数据获取（信息论无解）。只做「连接性增强」+「体验诚实化」+「启动收尾」这三件**零风险、直击痛点**的事。

---

## 二、接力断点：半成品现状（逐一核实）

### 2.1 启动脚本 ✅ 代码已完成，未提交
- `StartApp.bat`：已是纯 ASCII 版（git 状态 `M`）。
  - LOGO（ASCII 边框）+ `[1/3]/[2/3]/[3/3]` 分步检查（node / 依赖 / vite 就绪）。
  - 第47行 `".\node_modules\electron\dist\electron.exe" .` —— 直连 electron.exe，绕过 npx 二次解析提速。
  - 第49-56行 退出清理：**只**杀 `electron.exe` + netstat 找 `:5173` 端口的 node，**修掉**旧脚本 `taskkill /f /im node.exe` 误杀所有项目 node 的隐患。
- **待办**：真机验证启动效果（速度 / LOGO 不乱码 / 退出清理）+ commit。

### 2.2 tracker 换血 🔄 半成品**且坏**，未提交
- `electron/trackerSource.mjs`（git 状态 `??`，未追踪）：已写 `fetchBestTrackers()`（https 拉多榜单 → 正则筛 udp/https → 合并 `UDP_TRACKERS` 去重 → 失败静默回退）。
- **坏点**：它第9行 `import { TRACKER_LIST_URLS, TRACKER_FETCH_TIMEOUT_MS, UDP_TRACKERS } from './torrentConfig.mjs'`，但 `torrentConfig.mjs` **只有 `UDP_TRACKERS`**，缺 `TRACKER_LIST_URLS` 和 `TRACKER_FETCH_TIMEOUT_MS` → 一调用 `TRACKER_LIST_URLS.map` 就 `TypeError`。
- **断点根因**：AI 写完模块，正要回 config 补这两个常量时被 API 400 劈断，**停在两文件中间**。
- **还没接线**：`torrentManager.mjs` 第2行的 import **没有** trackerSource；第84行 `client.add` 用的仍是写死的 `ADD_OPTIONS.announce`。

### 2.3 播放诚实提示 ❌ 未开始
- `streamServer.mjs:189-192`：probe 失败统一回 `sendError(503, 'STREAM_NOT_READY', '...缓冲...', {numPeers})` —— **已经带 numPeers 了**，但没区分「0 源死种」和「有源在缓冲」。
- `VideoPlayer.jsx:79`：收 503 且 `retryRef < MAX_RETRY(6)` 就无脑 `setTimeout(probe, 4000)` 重试，**没读 body 的 code**。死种也要等满 6 次。

---

## 三、子任务 A：tracker 换血（连源增强）

### 3.1 背景事实（Stage 9.1 已实测）
- 用户网络**对 UDP 有 QoS 限制**：写死的 12 个 tracker（10 udp + 2 http(s)）实测几乎全超时，解析全靠 DHT 撑；DHT 冷门种人少时 → 「暂无连接源」。
- `itorrents` 缓存站国内**直连可达**（Stage 9 已用）。
- ngosang 榜单可达，但内容**多是 UDP**（对本用户帮助有限）→ **必须额外抓 HTTPS 榜**。

### 3.2 方案
**核心思路**：HTTPS tracker 优先（走 443/TCP 不受 UDP QoS 影响）+ 运行时拉最新榜 + 写死兜底 + 限制总数。

**Step A1 — `torrentConfig.mjs` 补常量**（修好 trackerSource 的 import）：
```js
// 运行时拉取的公共 tracker 榜单（jsdelivr CDN 国内相对可达，raw.githubusercontent 兜底）
// 重点抓 HTTPS 榜：用户网络 UDP 受限，HTTPS(443/TCP) 才是「暂无连接源」实在解药。
export const TRACKER_LIST_URLS = [
    'https://cdn.jsdelivr.net/gh/ngosang/trackerslist@master/trackers_best.txt',
    'https://cdn.jsdelivr.net/gh/ngosang/trackerslist@master/trackers_all_https.txt',
    'https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_best.txt',
    'https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_all_https.txt',
]
export const TRACKER_FETCH_TIMEOUT_MS = 8000
// 单次解析 announce 的 tracker 上限（过多会拖慢握手，HTTPS 优先填充）
export const MAX_ANNOUNCE_TRACKERS = 30
```
并在 `UDP_TRACKERS` 之外，**补几个写死的 HTTPS/HTTP tracker** 作为「拉榜失败也有」的即时兜底（实现时实测可达性后定，候选：`https://tracker.gbitt.info:443/announce`、`https://tracker.tamersunion.org:443/announce`(已有)、`http://tracker.openbittorrent.com:80/announce`(已有) 等）。

**Step A2 — 完善 `trackerSource.mjs`**（现有实现基本可用，做三点增强）：
1. 去掉对 jsdelivr/raw 同内容的重复（按 tracker URL 去重已覆盖）。
2. **HTTPS 优先排序 + 限流**：合并后把 `https://` 排前面，截断到 `MAX_ANNOUNCE_TRACKERS`，避免 announce 列表过长拖慢解析。
3. 失败回退保持：全失败只返回写死列表（绝不抛错阻塞解析）。

**Step A3 — 接进 `torrentManager.mjs`**：
- 第2行 import 补 `fetchBestTrackers`（注意：trackerSource import config，config 不能反向 import trackerSource，避免循环依赖；torrentManager 同时 import 两者即可）。
- 构造函数里启动**异步拉榜（不阻塞构造）**，结果缓存到 `this.announceList`（初始 = 写死的 `ADD_OPTIONS.announce`）：
  ```js
  this.announceList = [...ADD_OPTIONS.announce]
  fetchBestTrackers().then(list => { if (list?.length) this.announceList = list })
                     .catch(() => {})
  ```
- 第84行 `client.add` 的 announce 改用 `this.announceList`：
  ```js
  const torrent = this.client.add(magnetUri, { ...ADD_OPTIONS, announce: this.announceList, path: CACHE_DIR })
  ```
  （缓存赛道 `addFromBuffer` 第194行的 `client.add(buffer, ...)` 同样换上 `this.announceList`。）

**Step A4 — mock 同步**（`server/mockApi.mjs`）：可选。Task 小本本里「mock 接缓存赛道」本就挂着，tracker 这块**一并暂缓**到「mock 收敛」时统一做，不在本 Stage 强求（mock 仅调试用，Electron 是生产路径）。本 Stage 只保证 Electron 路径换血到位。

### 3.3 决策点（已按自主准则定，实现时实测校准）
- **CDN 选择**：jsdelivr 优先、raw.githubusercontent 兜底，`Promise.allSettled` 各拉各的、任一成功即用。实现时用 sandbox 实测国内可达性，不可达的从列表剔除。
- **announce 上限 30**：经验值，HTTPS 优先填充。实测若 HTTPS 可用 tracker 很少（公网 HTTPS tracker 本就稀少），就有几个用几个，UDP 补位。

---

## 四、子任务 B：播放诚实提示（体验诚实化）

### 4.1 方案
**后端 `streamServer.mjs`**（`handleRequest` probe 失败分支，约 :189-192）：
- probe 失败且 `reason === 'buffering-timeout'` 时，按 `torrent.numPeers` 分流：
  - `numPeers === 0` → `sendError(res, 503, 'NO_SOURCE', '该资源当前无人做种（死种），无法获取视频数据', { numPeers: 0 })`
  - `numPeers > 0` → 保持 `sendError(res, 503, 'STREAM_NOT_READY', '视频数据正在缓冲，请稍候重试', { numPeers })`
- HTTP 状态码都用 503（语义「暂不可用」通用），**前端靠 body 的 `code` 区分**，不用新造 HTTP 码。

**前端 `VideoPlayer.jsx`**（probe 函数，约 :79）：
- 把「503 直接重试」改为「503 先读 body 拿 code 再决定」：
  ```js
  } else if (res.status === 503) {
      const data = await res.json().catch(() => ({}))
      if (data.code === 'NO_SOURCE') {           // 死种：立即诚实告知，不重试
          setErrorMessage(data.error || '该资源无人做种，无法播放')
          setShowWarning(true); setPlayerState('failed')
      } else if (retryRef.current < MAX_RETRY) {  // 有源在缓冲：维持重试
          retryRef.current += 1; setRetryCount(retryRef.current)
          setPlayerState('buffering'); timer = setTimeout(probe, RETRY_INTERVAL)
      } else { /* 重试耗尽 → failed（沿用现有兜底）*/ }
  }
  ```
- 失败提示文案区分「死种」vs「格式不支持」（死种不该建议「用 VLC 打开」——VLC 也下不到，文案应是「换一个磁链」）。

### 4.2 注意点
- 死种第一次 probe 仍需等 `STREAM_PROBE_MS`(8s) 才超时返回——这是给「刚解析完 peer 还没连上」留的机会窗口，合理。8s 后 0 peer 才判死。**总耗时从 ~32s 降到 ~8s**。
- `res.json()` 流只能读一次：重构后 503 分支统一先读一次 body，避免「重试分支没读、失败分支读」的割裂。

---

## 四·补、弱种快速失败（用户追加 · 治「有 peer 却传不动」的傻等）

**背景**：真机验证用户提供的死种磁链时发现——tracker 换血后「死种」常连上 1-2 个 peer，但这些 peer 在 NAT 后**连得上却传不动数据**（probe 8s 拿到 0 字节）。因 `numPeers>0` 走 `STREAM_NOT_READY` 缓冲重试 6 次，每轮 `probe 8s + 间隔 4s`，**要傻等 ~72s** 才失败——这才是用户「播放不稳定」最常见的情况（比纯死种更普遍）。

**方案**：
- 后端 `streamServer.mjs`：`STREAM_NOT_READY` 响应体加 `downloaded`（`file.downloaded` 已下载字节）。
- 前端 `VideoPlayer.jsx`：加 `STALL_LIMIT=3` + `lastDownloadedRef`/`stalledRef`。每次 `STREAM_NOT_READY`：`downloaded` 比上次大 → 数据在涨，重置停滞计数继续等；连续 `STALL_LIMIT` 次零增长 → 判「传输停滞」提前失败（文案区别于死种：有 peer，黄色 + 仍可试外部播放器）。
- 死种中央副文案按 `isDeadTorrent` 区分（死种「建议换一个磁链试试」，非死种「请使用系统播放器观看」）。

**效果**：纯 0 源 → `NO_SOURCE`(~8s)；有 peer 传不动 → 3 次零增长后失败(~36s，省一半)；真在缓冲(数据在涨) → 不误杀，继续等到 ready 或耗尽。

## 五、子任务 C：启动脚本收尾

- `StartApp.bat` 代码已完成（见 2.1）。本 Stage 只需：
  1. **真机验证**：实际跑一遍，确认 LOGO 不乱码、3 步检查正常、electron 起得来、退出只清本项目进程。
  2. 复核 vite 就绪探测（`curl :5173` 轮询）在首次冷启动（依赖刚装完）下不会死循环。
  3. commit。

---

## 六、验收标准（顶级挑剔视角）

**静态**：
- [ ] `trackerSource.mjs` import 不再报错；`node -e` 单独 import 跑通 `fetchBestTrackers()` 返回非空数组。
- [ ] `npm run build` 绿（前端 VideoPlayer 改动无语法错）。
- [ ] 无裸写死 announce 残留（torrentManager 两处 add 都用 `this.announceList`）。

**引擎级实测（sandbox）**：
- [ ] 实测 4 个榜单 URL 国内可达性，确认至少 1 个 jsdelivr/raw 能拉到；解析出 HTTPS tracker ≥ 1 个。
- [ ] `fetchBestTrackers()` 返回列表 HTTPS 在前、总数 ≤ 30、含写死兜底。

**Electron 实机（CDP，CC 记录的标准法）**：
- [ ] 起 `electron . --remote-debugging-port=9223` + `desktop_connect_cdp`（`desktop_launch` 对该 app 报 Unable to connect，用此法绕过）。
- [ ] 解析一个**正常磁链**：日志能看到 announce 用了更多/HTTPS tracker；能连上源（numPeers > 0 的概率较换血前提升）。
- [ ] 播放**死种**（用户测试死种磁链 或随机 40hex hash）：~8s 内出「无人做种」诚实提示，**不再转圈 24s**；外部播放器按钮文案对死种合理。
- [ ] 播放**活种**（Sintel）：正常缓冲 → ready 播放，诚实提示逻辑不误伤。

**启动脚本**：
- [ ] 双击/命令行跑 `StartApp.bat`：LOGO 正常、启动到 electron 出窗、退出后 `tasklist` 确认本项目 electron + 5173 node 已清、**其它 node 进程未被误杀**。

---

## 七、风险与回退

- **拉榜 URL 国内不可达**：已 4 URL 冗余（jsdelivr×2 + raw×2）+ 写死兜底 + 失败静默回退，最坏退化为「和换血前一样用写死列表」，绝不阻塞解析。
- **announce 列表过长拖慢握手**：用 `MAX_ANNOUNCE_TRACKERS=30` 限流 + HTTPS 优先。
- **HTTPS tracker 公网稀少**：现实限制，有几个用几个；DHT + 缓存赛道（Stage 9）仍是主力，tracker 换血是增量改善不是银弹。
- **诚实提示误判**：8s probe 窗口给慢连接留机会，仅在 8s 后仍 0 peer 才判死，误伤概率低。

---

## 八、提交计划

- 子任务 A / B / C 可分 2-3 个 commit（tracker 换血 / 播放诚实 / 启动脚本），或合并为一个 `feat(stage10)`。
- 全部验收通过后，更新 `Task_1.md` 勾选 + `index.md` 进度速览 + memory-store 执行进度，push 到 `main`。
