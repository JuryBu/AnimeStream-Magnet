# Plan_1 · Stage 1 · 磁链解析可靠性内核 + 抽共享配置模块

> 本 Stage 是整条「观看优先于下载」链路的地基。解析这一步不稳，后面的边下边播、保存全是空中楼阁。所以这一 Stage 只盯一件事：**让磁链解析在 Electron 生产后端真正能连上做种者、能区分失败原因、能并发、能中止**，并顺手根除「两套后端参数漂移」这个长期隐患。

---

## 一、目标（做完达到什么可见效果）

做完这个 Stage，应当能观察到下面这些**可见 / 可验证**的变化：

1. **解析成功率肉眼可见地上升**：以前在 Electron 里（StartApp.bat 启动的那套）贴一条正常的磁链，经常转圈 60 秒然后报「解析超时」；改完后，因为补上了一批公共 UDP tracker，常见磁链能在十几秒内出卡片。
2. **失败有「人话」原因**：超时不再是一句冷冰冰的「解析超时 (60秒)」。会根据当时连上的做种者数量（`numPeers`）区分成两类：
   - 一类是「**全网找不到做种者**」（peers 一直是 0）—— 提示用户这资源可能死种了，换一个；
   - 一类是「**找到了人但下载元数据慢**」（peers > 0 但 metadata 没下完）—— 提示用户网络慢，可以再等等或重试。
3. **空白卡片 bug 消失**：以前解析软失败时，前端会渲染一张什么都没有的空卡片（因为把 `{success:false}` 当成功用了）。改完后软失败会走错误提示通道，不再冒空卡片。
4. **两套后端不再「各写各的」**：Electron 后端和 mock 调试后端从此 `import` 同一份 `electron/torrentConfig.mjs`，tracker 列表、WebTorrent 选项、超时时长全部来自同一处，改一个地方两边同步生效，杜绝「mock 能连、Electron 连不上」这种诡异分裂。
5. **解析过程有详细日志**：控制台能看到「开始解析 → 拿到 metadata 用时 X 秒 → ready，文件 N 个」或者「超时，当时 peers=K」，方便日后排障和我们自己验收。

> ⚠️ 范围声明：本 Stage **只动「解析可靠性内核 + 共享配置」**。Electron 端的并发/可中止解析需要补 IPC（`CANCEL_PENDING` 等），这部分作为本 Stage 的「内核能力」一并落地（因为它和解析超时逻辑是同一段代码，拆开反而更乱）；但前端取消按钮的 UI 接线、保存按钮、流媒体 Range、标题栏、侧栏配色等都**不在本 Stage**，留给后续 Stage。

---

## 二、背景与依据（现状代码定位 + 根因）

### 2.1 现状逐行核实（已 Read 确认行号准确）

**Electron 生产后端 `electron/torrentManager.mjs`（StartApp.bat 日常跑的就是这套）：**

- `:21` `this.client = new WebTorrent()` —— **裸 new**，没传任何选项。既没禁 uTP，也没显式声明 dht。在 Windows 上 uTP 实现不稳，是已知的崩溃/卡死诱因。
- `:65-68` `this.client.add(magnetUri, { path: CACHE_DIR, skipVerify: true })` —— **`announce` 字段完全缺失**，等于一个 tracker 都不给。纯靠磁链自带的 `tr=` 参数和 DHT 去找人，碰上 tracker 少的磁链就极易找不到做种者。
- `:71-75` `setTimeout(... 60000)` —— **60 秒一刀切硬超时**，到点直接 `torrent.destroy()` + reject，不区分「压根没连上人」还是「连上了正在下 metadata」。
- `:67` `skipVerify: true` —— 与 mock 端的 `skipVerify: false`（`mockApi.mjs:163`）**取值相反**，这就是「参数漂移」的一个活样本。

**mock 调试后端 `server/mockApi.mjs`（只在调试模式 :3001 跑）：**

- `:51-55` `new WebTorrent({ utp: false, dht: true, tracker: true })` —— **反而配对了**：禁了 uTP、显式开 dht。
- `:144-156` 定义了 `publicTrackers` 数组，**10 个公共 tracker**（3 个 wss + 7 个 udp）。
- `:160-166` `client.add(magnetUri, { path: CACHE_DIR, skipVerify: false, announce: publicTrackers })` —— 正确把 tracker 传进去了。
- `:169-173` 超时 30 秒（注意：mock 是 30s，Electron 是 60s，**又一处漂移**）。
- `:58 / :169-176 / :184-200 / :202-206` —— mock 用 `pendingMagnets` Map 跟踪「解析中」的磁链，存了 `{torrent, timeoutId, reject}`，配合 `:240`(列表)、`:253`(中止单个)、`:279`(中止全部) 三个端点，**已经有一套并发 + 可中止的雏形**。

**这套雏形在 Electron 端完全不存在**（已逐行核实）：

- `electron/main.mjs:96-132` 的 `ADD_MAGNET` handler 里是 `const torrent = await torrentManager.addMagnet(magnetUri)` —— **同步阻塞 await**，单个 Promise，既没有 pending 跟踪 Map，也没有中止入口。
- `electron/preload.cjs:6` 只暴露了 `addMagnet`，**没有 `getPendingMagnets / cancelPending / cancelAllPending`**。
- `main.mjs` 全文搜不到 `CANCEL_PENDING` / `GET_PENDING` 之类的 handler。

但前端 `src/api/index.js:39-60` 和 `src/hooks/useParse.jsx:80-99` **已经在调用** `getPendingMagnets / cancelPending / cancelAllPending` 了。看 `src/api/index.js:41/49/57` 用的是可选链 `window.electronAPI.cancelPending?.(...)` —— 在 Electron 下这些方法是 `undefined`，可选链调用直接返回 `undefined`，**取消按钮是个假按钮，点了什么都不会发生**（这正是任务描述里说的「Electron 端是假按钮」）。

**前端空卡片 bug `src/hooks/useParse.jsx:48-57`：**

```js
const result = await api.addMagnet(link)
if (result) {                       // ← :49 只判断 result 真值
    setParsedTorrents(prev => {     //   {success:false, error:'...'} 也是真值！
        if (prev.some(t => t.torrentId === result.torrentId)) {
            return prev             //   result.torrentId 是 undefined
        }
        return [result, ...prev]   //   于是把一个没有 name/files 的对象塞进卡片列表
    })
}
```

`main.mjs:129-131` 和 `mockApi.mjs:235` 解析失败时返回的都是 `{ success: false, error: ... }`（HTTP 侧虽然是 500 但 body 仍是这个对象，`response.json()` 照样拿到）。前端只判 `if (result)`，于是失败对象被当成功渲染成空卡片。**正确判断应是 `if (result && result.success)`**。

### 2.2 根因一句话总结

> Electron 这套「主力后端」是早期裸写的，**该有的可靠性配置（tracker / uTP 开关 / 分级超时 / pending 跟踪）全在 mock 那套里试验过了，却从没移植回来**；同时两套各写一份常量导致漂移。本 Stage 就是把 mock 里验证过的好东西抽成共享模块、补齐到 Electron，并修掉前端那个把失败当成功的判断。

### 2.3 关于 wss tracker 的重要技术说明（写进模块注释，避免后人踩坑）

mock 的 `publicTrackers` 里前三个是 `wss://`（WebSocket tracker）。**`wss://` tracker 只在浏览器 / WebRTC 环境有意义**，因为它走的是 WebTorrent 的 WebRTC 对等连接。**在 Node.js 主进程里（Electron 主进程、mock Express 进程都属于 Node 环境），`wss://` tracker 基本无效**——Node 端 WebTorrent 靠的是 TCP/uTP + UDP tracker + DHT。所以共享模块里要把「Node 端真正起作用的 UDP tracker」和「仅 Web 端有效的 WSS tracker」**分成两个数组**，Node 后端只 announce UDP 那批（带上 wss 也不报错，但纯属噪音，还可能拖慢初始化）。这点在 mock 里是糊在一起的，抽模块时正好理清。

---

## 三、详细方案（分步骤）

### 步骤 1：新建共享配置模块 `electron/torrentConfig.mjs`

**为什么放 `electron/` 目录**：两套后端都能 `import`——`torrentManager.mjs` 同目录直接 `./torrentConfig.mjs`；`mockApi.mjs` 在 `server/` 下，用相对路径 `../electron/torrentConfig.mjs`。都是纯 ESM、无 Electron API 依赖，mock 在普通 Node 里也能 import，安全。

新建文件，设计草案如下：

```js
// electron/torrentConfig.mjs
// 两套后端（Electron 生产 / mock 调试）共享的 WebTorrent 配置单一真相源。
// 改这里，两边同步生效，根除参数漂移。

// ─────────────────────────────────────────────
// Tracker 列表
// ⚠️ Node 端（Electron 主进程 / mock Express）只有 UDP/HTTP tracker 真正生效。
//    wss:// 是 WebRTC tracker，仅浏览器 WebTorrent 有效，Node 端 announce 它属于噪音。
//    所以拆成两个数组，Node 后端只用 UDP_TRACKERS。
// ─────────────────────────────────────────────

// Node 端有效：公共 UDP tracker（这是提升解析成功率的关键）
export const UDP_TRACKERS = [
    'udp://tracker.opentrackr.org:1337/announce',
    'udp://open.stealth.si:80/announce',
    'udp://tracker.openbittorrent.com:6969/announce',
    'udp://open.demonii.com:1337/announce',
    'udp://tracker.torrent.eu.org:451/announce',
    'udp://exodus.desync.com:6969/announce',
    'udp://tracker.moeking.me:6969/announce',
    // 可继续补充活跃的公共 tracker；保持「UDP 优先」
    'udp://tracker.dler.org:6969/announce',
    'udp://opentracker.i2p.rocks:6969/announce',
    'udp://explodie.org:6969/announce',
]

// 仅 Web/WebRTC 端有效，Node 端不用（保留以便将来若做网页版直接复用）
export const WSS_TRACKERS = [
    'wss://tracker.openwebtorrent.com',
    'wss://tracker.btorrent.xyz',
    'wss://tracker.fastcast.nz',
]

// Node 后端实际 announce 用这个（语义清晰的别名）
export const NODE_TRACKERS = UDP_TRACKERS

// ─────────────────────────────────────────────
// WebTorrent 客户端构造选项
// utp:false —— Windows 上 uTP 实现不稳，是已知崩溃源，禁用
// dht:true  —— 开 DHT，磁链找人主力之一
// ─────────────────────────────────────────────
export const WT_OPTIONS = {
    utp: false,
    dht: true,
    tracker: true,
}

// add() 时附加的选项（path 由各后端自己的 CACHE_DIR 传入，这里只给通用项）
export const ADD_OPTIONS = {
    announce: NODE_TRACKERS,
    // skipVerify 统一为 false：确保数据真正落盘（解析后边下边播/保存都依赖磁盘文件）
    // 注意：这会修正 torrentManager.mjs 原本的 skipVerify:true 漂移
    skipVerify: false,
}

// ─────────────────────────────────────────────
// 分级超时策略（毫秒）
// 旧逻辑：60s 一刀切。新逻辑：给 metadata 阶段更长的窗口，
// 并在超时时按 numPeers 区分失败原因。
// ─────────────────────────────────────────────
export const TIMEOUTS = {
    // metadata（拿到种子文件结构）整体硬上限。比旧的 60s 放宽到 90s，
    // 给慢速但有人做种的资源留够下 metadata 的时间。
    METADATA_MS: 90_000,
    // 「连不上任何人」的早判窗口：到这个点若 numPeers 仍为 0，
    // 大概率死种，可提前判定失败（不必干等满 90s）。
    NO_PEERS_GRACE_MS: 25_000,
}

// 超时失败原因分类（给前端友好提示用）
export const PARSE_FAIL = {
    NO_PEERS: 'NO_PEERS',     // 全网找不到做种者
    SLOW: 'SLOW',             // 找到人了但 metadata 下载慢
}

// 根据超时那一刻的 peers 数，生成人话错误信息
export function classifyTimeout(numPeers) {
    if (numPeers > 0) {
        return {
            code: PARSE_FAIL.SLOW,
            message: `已连接到 ${numPeers} 个做种者，但元数据下载较慢，请检查网络后重试`,
        }
    }
    return {
        code: PARSE_FAIL.NO_PEERS,
        message: '找不到做种者，该资源可能已无人做种（死种），请换一个磁力链接',
    }
}
```

> 设计要点：`classifyTimeout` 放进共享模块，**两套后端超时分支都调它**，保证「失败话术」也不漂移。`TIMEOUTS` / `PARSE_FAIL` 用常量导出，未来想做「可配置超时」直接读这里即可。

### 步骤 2：改造 `electron/torrentManager.mjs` 用上共享配置 + 分级超时 + pending 跟踪

**2a. 顶部 import（`:1` 附近新增）：**

```js
import WebTorrent from 'webtorrent'
import { WT_OPTIONS, ADD_OPTIONS, NODE_TRACKERS, TIMEOUTS, classifyTimeout } from './torrentConfig.mjs'
// ... 原有 path/os/fs 保持
```

**2b. 构造客户端（`:21`）：**

```js
// 旧： this.client = new WebTorrent()
this.client = new WebTorrent(WT_OPTIONS)
```

**2c. 新增 pending 跟踪 Map（`:22` 的 `this.torrents = new Map()` 旁边）：**

```js
this.torrents = new Map()
// 跟踪解析中的磁链，支持并发解析 + 中止（移植自 mockApi 的雏形）
// key: magnetUri  value: { torrent, timeoutId, reject, startedAt }
this.pendingMagnets = new Map()
```

**2d. 重写 `addMagnet`（`:52-116`）—— 核心改动，分级超时 + 细日志 + pending：**

```js
addMagnet(magnetUri) {
    return new Promise((resolve, reject) => {
        const existing = this.client.get(magnetUri)
        if (existing && existing.files && existing.files.length > 0) {
            console.log(`✅ 种子已存在: ${existing.name}`)
            resolve(existing)
            return
        }

        const startedAt = Date.now()
        console.log(`📥 [解析开始] ${magnetUri.substring(0, 60)}...`)

        // 用共享 ADD_OPTIONS（含公共 tracker + skipVerify:false），path 用本后端的 CACHE_DIR
        const torrent = this.client.add(magnetUri, {
            ...ADD_OPTIONS,
            path: CACHE_DIR,
        })

        let settled = false
        const cleanup = () => {
            clearTimeout(noPeersTimer)
            clearTimeout(metadataTimer)
            this.pendingMagnets.delete(magnetUri)
        }

        // ① 早判：NO_PEERS_GRACE_MS 到点仍无 peer 且无 metadata → 判死种
        const noPeersTimer = setTimeout(() => {
            if (settled) return
            if (torrent.numPeers === 0 && !torrent.metadata) {
                settled = true
                const { message } = classifyTimeout(0)
                console.error(`❌ [解析失败·无做种者] ${Math.round((Date.now()-startedAt)/1000)}s, peers=0`)
                cleanup()
                torrent.destroy()
                reject(new Error(message))
            } else {
                console.log(`⏳ [解析进行中] ${Math.round((Date.now()-startedAt)/1000)}s, peers=${torrent.numPeers}, metadata=${!!torrent.metadata}`)
            }
        }, TIMEOUTS.NO_PEERS_GRACE_MS)

        // ② 元数据硬上限：METADATA_MS 到点仍没 ready → 按当时 peers 分类
        const metadataTimer = setTimeout(() => {
            if (settled) return
            settled = true
            const { message } = classifyTimeout(torrent.numPeers)
            console.error(`❌ [解析超时] ${Math.round((Date.now()-startedAt)/1000)}s, peers=${torrent.numPeers}`)
            cleanup()
            torrent.destroy()
            reject(new Error(message))
        }, TIMEOUTS.METADATA_MS)

        // 登记到 pending（供中止用）
        this.pendingMagnets.set(magnetUri, {
            torrent, timeoutId: metadataTimer, reject, startedAt,
        })

        torrent.on('metadata', () => {
            console.log(`📦 [Metadata] ${torrent.name} (用时 ${Math.round((Date.now()-startedAt)/1000)}s, peers=${torrent.numPeers})`)
        })

        torrent.on('ready', () => {
            if (settled) return
            settled = true
            cleanup()
            console.log(`✅ [解析就绪] ${torrent.name}, 文件数 ${torrent.files.length}, 用时 ${Math.round((Date.now()-startedAt)/1000)}s`)

            // 解析后不自动下载（保持观看优先理念）
            torrent.files.forEach(file => file.deselect())
            torrent.deselect(0, torrent.pieces.length - 1, false)

            this.torrents.set(torrent.infoHash, {
                torrent, isPaused: false, addedAt: Date.now(),
                status: 'parsed', downloadingFiles: new Set(),
            })
            this.streamServer.registerTorrent(torrent, {
                status: 'parsed', downloadingFiles: new Set(),
            })
            resolve(torrent)
        })

        torrent.on('error', (err) => {
            if (settled) return
            settled = true
            console.error(`❌ [解析错误] ${err.message}`)
            cleanup()
            reject(err)
        })
    })
}
```

> 注意几处细节：
> - `settled` 标志防止「早判 timer / 硬超时 timer / ready / error」四者竞态重复 settle。
> - `torrent.metadata` 是 WebTorrent 判断是否已拿到元数据的字段，用它做早判条件。
> - `cleanup()` 统一清两个 timer + 删 pending，避免泄漏。
> - 失败 reject 的是**人话 message**，`main.mjs:130` 的 `catch` 会把它放进 `{success:false, error}` 回前端。

**2e. 新增中止方法（`addMagnet` 之后插入）：**

```js
// 列出解析中的磁链
getPendingMagnets() {
    const list = []
    this.pendingMagnets.forEach((entry, magnetUri) => {
        list.push({
            magnetUri,
            infoHash: entry.torrent?.infoHash || null,
            name: entry.torrent?.name || null,
        })
    })
    return list
}

// 中止单个解析
cancelPending(magnetUri) {
    const entry = this.pendingMagnets.get(magnetUri)
    if (!entry) return { success: false, error: '该磁力链接未在解析中' }
    if (entry.timeoutId) clearTimeout(entry.timeoutId)
    if (entry.torrent) entry.torrent.destroy()
    if (entry.reject) entry.reject(new Error('用户已取消解析'))
    this.pendingMagnets.delete(magnetUri)
    console.log(`⏹️ [解析已中止] ${magnetUri.substring(0, 50)}...`)
    return { success: true, message: '已中止解析' }
}

// 中止全部解析
cancelAllPending() {
    const count = this.pendingMagnets.size
    this.pendingMagnets.forEach((entry) => {
        if (entry.timeoutId) clearTimeout(entry.timeoutId)
        if (entry.torrent) entry.torrent.destroy()
        if (entry.reject) entry.reject(new Error('用户已取消解析'))
    })
    this.pendingMagnets.clear()
    console.log(`⏹️ [全部中止] ${count} 个`)
    return { success: true, message: `已中止 ${count} 个解析` }
}
```

> ⚠️ `cancelPending` 里同时 `entry.reject(...)` 和上面 `addMagnet` 的 `settled` 标志要协调：中止时 `torrent.destroy()` 会触发 `error` 事件，但那时 reject 已被调用过。靠 `addMagnet` 里的 `settled` 守卫 + `cleanup()` 已删 pending，二次进来会被 `if (settled) return` 拦掉，不会重复 reject。落地时实测确认这条竞态被守住。

### 步骤 3：补齐 Electron IPC 链路（main.mjs + preload.cjs）

光有 manager 方法没用，得让前端能调到。

**3a. `electron/main.mjs` 的 `setupIpcHandlers()` 内新增三个 handler（`:132` 后）：**

```js
ipcMain.handle('GET_PENDING_MAGNETS', async () => {
    return torrentManager.getPendingMagnets()
})
ipcMain.handle('CANCEL_PENDING', async (event, magnetUri) => {
    return torrentManager.cancelPending(magnetUri)
})
ipcMain.handle('CANCEL_ALL_PENDING', async () => {
    return torrentManager.cancelAllPending()
})
```

**3b. `electron/preload.cjs` 暴露（`:6` 那组种子操作里加）：**

```js
getPendingMagnets: () => ipcRenderer.invoke('GET_PENDING_MAGNETS'),
cancelPending: (magnetUri) => ipcRenderer.invoke('CANCEL_PENDING', magnetUri),
cancelAllPending: () => ipcRenderer.invoke('CANCEL_ALL_PENDING'),
```

> 这样 `src/api/index.js:41/49/57` 那几个 `window.electronAPI.cancelPending?.(...)` 的可选链就**真正有东西可调**了，假按钮变真按钮。前端 UI 接线（按钮 disabled 态、列表渲染）留待对应前端 Stage，本 Stage 只保证「后端能力 + IPC 通道」到位。

> 📌 关于「并发」：`main.mjs:96` 的 `ADD_MAGNET` handler 本身就是 `async` + `await torrentManager.addMagnet(...)`，前端 `useParse.jsx:46` 是 `for...of` 串行 `await` 每条链接。要真正并发，前端那个 for 循环得改成并行 `Promise.allSettled`（属于前端 Stage 的优化）。**本 Stage 在后端层面已具备并发能力**（pendingMagnets 是 Map、addMagnet 互不阻塞），不改前端串行循环也不会出错，只是暂时还是一条条来——这是刻意的范围切分，避免本 Stage 摊太大。

### 步骤 4：改造 `server/mockApi.mjs` 消除漂移

**4a. 顶部 import（`:8` 后）：**

```js
import { WT_OPTIONS, ADD_OPTIONS, classifyTimeout, TIMEOUTS } from '../electron/torrentConfig.mjs'
```

**4b. 客户端构造（`:51-55`）改为：**

```js
// 旧： new WebTorrent({ utp:false, dht:true, tracker:true })
const client = new WebTorrent(WT_OPTIONS)
```

**4c. 删掉 `:145-156` 本地 `publicTrackers` 数组，`:160-166` 的 `client.add` 改为：**

```js
const t = client.add(magnetUri, {
    ...ADD_OPTIONS,
    path: CACHE_DIR,
})
```

> 注意：原 mock 是 `skipVerify: false`，`ADD_OPTIONS.skipVerify` 也是 `false`，行为一致；Electron 原来是 `true`，这次统一成 `false`（解析后要落盘供边下边播/保存，必须验证写盘）。

**4d. 超时逻辑（`:169-173`）对齐分级策略 + `classifyTimeout`：**

mock 是 HTTP 后端、`await new Promise` 包着，可以在 reject 时也带上人话 message：

```js
const timeoutId = setTimeout(() => {
    pendingMagnets.delete(magnetUri)
    const { message } = classifyTimeout(t.numPeers)
    t.destroy()
    reject(new Error(message))
}, TIMEOUTS.METADATA_MS)
```

> mock 这边为保持改动最小，可只接 `METADATA_MS` + `classifyTimeout`（早判 NO_PEERS_GRACE 那段是 Electron 端体验优化，mock 仅调试用，对齐核心常量即可，不强求把早判也搬过来——但若想完全一致也可照搬步骤 2d 的双 timer）。**决策：mock 至少要 import 同一份常量和 classify，确保「话术 + 超时时长」不漂移；早判 timer 选装。**

### 步骤 5：修前端空卡片 bug `src/hooks/useParse.jsx:49`

```js
// 旧：
const result = await api.addMagnet(link)
if (result) {

// 新：
const result = await api.addMagnet(link)
if (result && result.success) {
```

> 这样只有真正成功（带 `torrentId / name / files`）才进卡片列表。失败的 `{success:false, error}` 会落到 `else`——但当前代码 `:58` 的 `catch` 只接「抛异常」的失败，**软失败（返回 false 但不抛）不会进 catch**。所以要补一个 else 分支把软失败也喂给 `setError`：

```js
if (result && result.success) {
    setParsedTorrents(prev => {
        if (prev.some(t => t.torrentId === result.torrentId)) return prev
        return [result, ...prev]
    })
} else {
    const msg = result?.error || '解析失败：未知错误'
    setError(prev => prev ? `${prev}\n${msg}` : msg)
}
```

> 这是「修空卡片」的完整版——不光不渲染空卡片，还把后端给的人话原因（步骤 1 的 `classifyTimeout` 产物）显示给用户。两处改动（`:49` 判断 + 补 else）一起做才算根治。

---

## 四、为未来留的扩展口（呼应「扩展性之上·为未来留设计」准则）

1. **单一真相源已成型**：`torrentConfig.mjs` 一旦立住，后面所有「调 tracker、调超时、加 DHT bootstrap 节点、加 trackerless 配置」都只改这一处。将来若要做「网页版」，`WSS_TRACKERS` 已经备好直接拿去用——这就是当初把 wss/udp 拆两个数组的回报。
2. **失败分类可继续细化**：`PARSE_FAIL` 现在只有 `NO_PEERS / SLOW` 两类。未来可扩 `INVALID_MAGNET`（磁链格式错）、`TRACKER_DOWN`（tracker 全挂）等，前端按 `code` 渲染不同图标/重试策略，不用改后端调用点。`classifyTimeout` 是预留的扩展函数入口。
3. **超时可配置化预埋**：`TIMEOUTS` 是常量导出，下一步接到 SettingsPage 做成用户可调（「网络差的用户调长超时」）只需把常量读取改成读 store，调用点零改动。
4. **pending 跟踪是并发/队列的地基**：`pendingMagnets` Map 不只服务「中止」，未来要做「解析队列限流」（同时最多解析 N 条，多的排队）、「解析进度细化（显示当前 peers 数）」都靠它。本 Stage 把这个数据结构在 Electron 端立起来，是为后续前端并发优化铺路。
5. **细日志是可观测性起点**：统一的 `[解析开始]/[Metadata]/[解析就绪]/[解析失败·原因]` 日志格式，将来若要做「诊断面板」或上报，有现成结构化锚点。

---

## 五、边界情况与风险

1. **`torrent.metadata` 字段判定**：早判逻辑依赖 `!torrent.metadata` 判断「还没拿到元数据」。需实测确认当前 webtorrent 版本里这个字段在 metadata 到达前确为 falsy、到达后为 truthy（不同 major 版本字段可能是 `torrent.metadata` 或要看 `torrent.files.length`）。**落地前先 `console.log(typeof torrent.metadata)` 验一次。**
2. **双 timer + ready/error 四路竞态**：步骤 2d 已用 `settled` + `cleanup()` 守。重点实测：(a) 正常解析（ready 先到）；(b) 死种（25s 早判触发）；(c) 慢种（撑到 90s 硬超时）；(d) 中途用户取消（`cancelPending` 触发 destroy → error）。四条路径都不能重复 resolve/reject 或泄漏 timer。
3. **`cancelPending` 的 reject 与 addMagnet 守卫的配合**：中止时 manager 先 `entry.reject(...)`，紧接 `torrent.destroy()` 又会触发 addMagnet 内的 `error` 事件。务必确认 `settled`/`cleanup` 让第二次进来被拦——否则会对同一个 Promise reject 两次（虽然 JS 里二次 reject 被静默忽略，但日志会重复，要确认日志不乱）。
4. **UDP tracker 可用性会变**：公共 tracker 会死/会变。列表是「尽力而为」，多放几个冗余即可，单个挂掉不影响整体。**不要把成功率寄托在某一个 tracker 上。**
5. **mock 与 Electron 的 import 路径**：`mockApi.mjs` 用 `../electron/torrentConfig.mjs`。要确认 mock 的启动方式（`node server/mockApi.mjs`）下相对路径解析正确——ESM 里相对 import 基于文件自身位置，应没问题，但**实测跑一次 mock 确认不报 `ERR_MODULE_NOT_FOUND`**。
6. **`skipVerify: true → false` 的行为变化**：Electron 原本 `skipVerify:true`，改成 `false` 后会做分片校验，**首次解析可能略慢一点点**，但换来数据真正落盘正确（边下边播/保存的前提）。这是有意的权衡，不是 bug。
7. **`numPeers` 在超时那一刻的瞬时值**：`classifyTimeout` 读的是超时瞬间的 `numPeers`。理论上可能「刚连上人但还没下 metadata」就被判 SLOW，这没问题（SLOW 提示「可重试」，符合预期）；真正要避免的是「明明有人却报 NO_PEERS」——早判只在 `numPeers===0 && !metadata` 时才判 NO_PEERS，逻辑上互斥，安全。
8. **不破坏现有成功路径**：所有改动要保证「一条正常磁链」的解析结果对象结构（`{success, torrentId, name, files:[...]}`）和改前完全一致，否则 `FileList`/卡片渲染会崩。`main.mjs:117-128` 的返回结构不动。

---

## 六、验收标准（含 web-fetcher 调 Electron 的具体验证步骤）

### 6.1 静态验收

- [ ] `electron/torrentConfig.mjs` 存在，导出 `UDP_TRACKERS / WSS_TRACKERS / NODE_TRACKERS / WT_OPTIONS / ADD_OPTIONS / TIMEOUTS / PARSE_FAIL / classifyTimeout`。
- [ ] `torrentManager.mjs` 不再有裸 `new WebTorrent()`，`add` 不再缺 `announce`，不再有 `60000` 硬编码超时；新增 `pendingMagnets / getPendingMagnets / cancelPending / cancelAllPending`。
- [ ] `mockApi.mjs` 不再有本地 `publicTrackers` 数组、不再硬编码 `30000`，改为 import 共享模块。
- [ ] `main.mjs` 有 `GET_PENDING_MAGNETS / CANCEL_PENDING / CANCEL_ALL_PENDING` 三个 handler；`preload.cjs` 暴露对应三个方法。
- [ ] `useParse.jsx:49` 判断改为 `if (result && result.success)` 且补了 else 错误分支。
- [ ] 全局搜索确认无残留漂移：`Grep "new WebTorrent()"`(应 0 处)、`Grep "60000"`/`"30000"` 在解析超时处应消失。

### 6.2 运行时验收（Electron 实跑 + web-fetcher 看界面）

> Electron 用 StartApp.bat 那套（前端 5173 + 主进程 + 流媒体 9999）。验证分「看终端日志」和「web-fetcher 截图看界面」两条线。

**A. 启动并连 CDP：**
1. 用 `desktop_launch` 启动 Electron（或先跑 StartApp.bat，再 `desktop_list_windows` 找到窗口）。
2. `desktop_connect_cdp` 连上，`desktop_register_window` 注册主窗口。

**B. 正常磁链解析（成功路径）：**
3. `desktop_screenshot` 截解析页初始态。
4. `desktop_interact` 在磁链输入框填一条**已知活跃**的磁链（验收前自己先找一条当下有人做种的，比如某 Linux 发行版 ISO 的官方磁链），点解析。
5. 轮询 `desktop_screenshot`，预期十几秒内出现一张**带种子名 + 文件列表**的卡片（不是空卡片）。
6. 看主进程终端日志，应有 `[解析开始] → [Metadata]...用时 Xs → [解析就绪]...文件数 N`。**记录 metadata 用时和最终 peers 数作为证据。**

**C. 死种磁链（NO_PEERS 路径）：**
7. 填一条**确定死种**的磁链（随便改几位 infohash 制造一条没人做种的），点解析。
8. 预期约 25s（`NO_PEERS_GRACE_MS`）后，界面出现错误提示「找不到做种者…死种…换一个」，**且没有空白卡片冒出来**（这是空卡片 bug 修复的关键验收点）。
9. 终端应有 `[解析失败·无做种者] ...s, peers=0`。

**D. 取消解析（中止路径，验证假按钮变真）：**
10. 填一条解析中的磁链（用 C 的死种链，趁 25s 内），点取消/中止。
11. 终端应立刻打 `[解析已中止]`，pending 清空。截图确认「解析中」状态消失。

**E. 对比验证「漂移已消除」：**
12. 单独 `node server/mockApi.mjs` 起 mock，对同一条正常磁链请求 `POST :3001/api/magnet`（可用浏览器/脚本），确认 mock 和 Electron 拿到**一致的 tracker 行为和超时话术**（都来自共享模块）。

> 截图证据统一存到 scratchpad，命名 `stage1_成功卡片.png / stage1_死种提示.png / stage1_取消.png`，附终端日志关键行。

### 6.3 验收通过判据

成功路径出真卡片、死种路径出人话提示且无空卡片、取消路径真生效、终端有分级日志、两套后端话术一致——六条全绿才算本 Stage 至臻。任一不过则回到对应步骤排查。

---

## 七、涉及文件清单

### 新增

| 文件 | 作用 |
|---|---|
| `electron/torrentConfig.mjs` | 共享配置单一真相源：tracker（UDP/WSS 分组）、WT_OPTIONS、ADD_OPTIONS、TIMEOUTS、PARSE_FAIL、classifyTimeout |

### 改动

| 文件 | 改动点（行号为改前定位） |
|---|---|
| `electron/torrentManager.mjs` | `:1` 加 import；`:21` `new WebTorrent(WT_OPTIONS)`；`:22` 旁加 `pendingMagnets`；`:52-116` 重写 `addMagnet`（共享 ADD_OPTIONS + 分级双 timer + 细日志 + pending 登记）；新增 `getPendingMagnets/cancelPending/cancelAllPending` |
| `server/mockApi.mjs` | `:8` 后加 import；`:51-55` 用 `WT_OPTIONS`；删 `:145-156` 本地 trackers；`:160-166` 用 `ADD_OPTIONS`；`:169-173` 超时用 `TIMEOUTS.METADATA_MS + classifyTimeout` |
| `electron/main.mjs` | `setupIpcHandlers()` 内（`:132` 后）加 `GET_PENDING_MAGNETS/CANCEL_PENDING/CANCEL_ALL_PENDING` 三个 handler |
| `electron/preload.cjs` | `:6` 种子操作组加 `getPendingMagnets/cancelPending/cancelAllPending` 三个暴露 |
| `src/hooks/useParse.jsx` | `:49` 改 `if (result && result.success)` 并补 else 错误分支（软失败喂 setError） |

### 不在本 Stage（明确划界，避免摊大）

- 前端取消按钮 UI 接线、`useParse` 串行 `for` 改并行 `Promise.allSettled`（前端 Stage）
- saveFile 多文件路径错位修复、前端保存按钮（保存 Stage）
- 流媒体 MP4 后缀 Range / `bytes=-N` 处理（流媒体 Stage）
- 标题栏 `frame:true`、Sidebar/glass 配色、字体离线化（UI Stage）
