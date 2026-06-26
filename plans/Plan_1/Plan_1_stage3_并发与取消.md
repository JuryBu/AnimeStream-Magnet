# Plan_1 · Stage 3 · 并发解析 + 真·可中止

> 本 Stage 把「解析」从「一次只能解一个、解了就甩不掉」改造成「同时解好几个、随时能掐断」。
> 核心两件事：① 后端 `torrentManager` 长出一套「正在解析中」的台账（pendingMagnets），并补齐三条 IPC 让前端能查、能单独取消、能一键全取消；② 前端把「排队挨个解」改成「受控并发（一次最多 3-5 个一起解）」。
> 依赖关系：本 Stage 假设 **Stage 1 已完成**（已抽出共享 `torrentConfig` 模块、`addMagnet` 内部 `client.add` 已经带上公共 tracker / `utp:false` / 显式 `dht` 等参数）。如果 Stage 1 尚未落地，本文档第三节「步骤 1」里给出的 `addMagnet` 改写要把 Stage 1 的配置一并带上，不要回退成裸 `client.add`。

---

## 一、目标（这个 Stage 做完达到什么可见效果）

做完之后，在 **Electron 桌面端**（StartApp.bat 启动的那套，不是调试用的 mock）能看到下面这些真实变化：

1. **一次粘贴多个磁链，它们是「一起解」而不是「排队一个个解」。** 比如粘 8 个链接，旧版是解完第 1 个才开始第 2 个；新版会同时开 3-5 个一起跑，肉眼能感觉到「批量解析快了一大截」，但又不会因为一口气全开几十个把 WebTorrent / 网络打爆（这就是「高速且稳定」的平衡点）。

2. **ParsePage 顶部「正在后台解析 N 个链接」面板里的取消按钮，桌面端真的能掐断解析。**
   - 点单条右边的 ✕ → 那一条立刻停止解析、从面板消失，后台对应的 WebTorrent 种子被 `destroy()` 释放掉，不再占网络和内存。
   - 点「全部中止」→ 所有还在解析中的链接一次性全停。
   - 在此之前桌面端这俩是**假按钮**：UI 点了有动画反应，但底层 `window.electronAPI.cancelPending` 是 `undefined`，啥也没真停（详见第二节根因）。

3. **新增「查询正在解析中列表」的能力打通到桌面端。** 前端 `api.getPendingMagnets()` 在 Electron 下能拿到真实的「正在解析中」清单（含 magnetUri / infoHash / name / 已等待时长），为后面做「解析进度可视化」「应用重启后恢复未完成解析」留好数据出口。

4. **解析超时不再是一刀切的硬等。** 取消机制铺好后，超时本质上变成「系统自动触发的一次取消」，和用户手动取消走同一条清理路径（destroy + 从台账移除 + reject），不会再出现「超时了但种子还赖在 client 里」的脏状态。

可量化验收点（详见第六节）：粘 5 个有效磁链，桌面端能观察到并发数被压在配置上限（默认 4）内逐批推进；点取消后 `GET_PENDING` 返回的列表里对应项立即消失。

---

## 二、背景与依据（现状代码定位 文件:行，为什么这么改，引用根因）

### 2.1 mock 后端早就做对了，Electron 后端却没移植（核心矛盾）

调试用的 `server/mockApi.mjs` 里，一套完整的「pending 台账 + 可中止」机制**已经实现并能用**：

- `mockApi.mjs:58` `const pendingMagnets = new Map()` —— 台账本体，结构是 `{ magnetUri: { torrent, timeoutId, reject } }`。
- `mockApi.mjs:169-176` 在 `client.add` 之后、`ready` 之前，把 `{ torrent: t, timeoutId, reject }` 塞进 `pendingMagnets`；超时回调里 `pendingMagnets.delete(magnetUri)` + `t.destroy()` + `reject(...)`。
- `mockApi.mjs:184-200` `ready` 事件里 `clearTimeout` + `pendingMagnets.delete(magnetUri)`，解析成功就出台账。
- `mockApi.mjs:202-206` `error` 事件里同样清理台账。
- `mockApi.mjs:240-250` `GET /api/pending` —— 遍历台账返回 `{ magnetUri, infoHash, name }` 列表。
- `mockApi.mjs:253-276` `DELETE /api/pending/:magnetUri` —— 单条中止：`clearTimeout(entry.timeoutId)` + `entry.torrent.destroy()` + `pendingMagnets.delete(...)`。
- `mockApi.mjs:279-289` `DELETE /api/pending` —— 全部中止：遍历清 timeout + destroy + `pendingMagnets.clear()`。

而生产用的 `electron/torrentManager.mjs` 里**这套机制完全缺失**：

- `torrentManager.mjs:21` 构造里只有 `this.torrents = new Map()`（已就绪的种子台账），**没有 pendingMagnets**。
- `torrentManager.mjs:52-116` `addMagnet` 里超时用的是闭包局部变量 `const timeout = setTimeout(...)`（`:71`），这个 `timeout` 句柄和 `reject` 都只活在这个 Promise 的闭包里，**外部任何代码都拿不到它们**，所以根本没法从外面 `clearTimeout` 或主动 `reject` 来中止。
- 整个文件没有 `getPending / cancelPending / cancelAllPending` 这三个方法。

**为什么这是「根本问题」而非表面**：决策准则是「以 Electron 为唯一标准」。mock 只在调试模式跑，用户日常用 StartApp.bat 走的是 Electron 这套。功能在「平时根本不跑的那套」上是好的、在「天天用的那套」上是缺的——等于没做。Stage 3 就是把 mock 验证过的正确机制，**移植**进 Electron 主路径。

### 2.2 IPC 通道三处断点（前端调了个寂寞）

前端适配层 `src/api/index.js` 其实**已经提前写好了** pending 相关的三个适配方法（说明设计时就预留了，只是 Electron 侧没接上）：

- `api/index.js:39-44` `getPendingMagnets()` —— Electron 分支 `return window.electronAPI.getPendingMagnets?.() || []`
- `api/index.js:47-52` `cancelPending(magnetUri)` —— Electron 分支 `return window.electronAPI.cancelPending?.(magnetUri)`
- `api/index.js:55-60` `cancelAllPending()` —— Electron 分支 `return window.electronAPI.cancelAllPending?.()`

注意这三处都用了**可选链 `?.`**：`window.electronAPI.cancelPending?.(...)`。意思是「如果 electronAPI 上没有 cancelPending 这个方法，就返回 undefined，不报错」。这是个善意的兜底，但副作用就是**让 bug 静默化**——点了取消，没报错，也没生效，用户一脸懵。

断点在哪：

1. **preload.cjs 没暴露**：`electron/preload.cjs:4-44` 的 `contextBridge.exposeInMainWorld('electronAPI', {...})` 里，列了 addMagnet / getProgress / ... 一大串，**唯独没有 getPendingMagnets / cancelPending / cancelAllPending**。所以 `window.electronAPI.cancelPending` 永远是 `undefined`。
2. **main.mjs 没有 handler**：`electron/main.mjs:94-399` 的 `setupIpcHandlers()` 里没有 `GET_PENDING / CANCEL_PENDING / CANCEL_ALL_PENDING` 这三个 `ipcMain.handle`。
3. **torrentManager 没有底层实现**：如 2.1 所述。

三处全断，所以前端 `useParse.jsx:80-99` 的 `cancelParsing / cancelAllParsing` 和 ParsePage 上绑定的取消按钮（`ParsePage.jsx:123` 全部中止、`:134` 单条 ✕），在桌面端就是纯 UI 动画，无实际效果。这就是「取消解析 Electron 端是假按钮」的完整链路。

### 2.3 前端串行解析，慢（体验问题）

`src/hooks/useParse.jsx:46-66` 的核心解析逻辑：

```js
// 逐个解析（在后台进行，不会被页面切换中断）
for (const link of magnetLinks) {
    try {
        const result = await api.addMagnet(link)   // ← 串行：上一个 await 完才解下一个
        if (result) { setParsedTorrents(...) }      // ← 顺带的软失败 bug，见下
    } catch (err) { ... }
    finally { parsingRef.current.delete(link); setParsingLinks(...) }
}
```

`for...of` + `await` 是**严格串行**：必须等 `addMagnet(link1)` 整个 Promise resolve（解析完或超时）才轮到 link2。一个磁链解析动辄十几秒到几十秒，粘 8 个就是几分钟的累加等待。但磁链解析是 I/O 密集（等 peers、等 metadata），CPU 基本闲着，完全可以并发——这正是改成「受控并发」的依据。

为什么不是「无限并发」而是「受控并发（上限 3-5）」：一口气把几十个种子全 `client.add` 进去，会瞬间打开大量 UDP/WS tracker 连接和 DHT 查询，Windows 下容易触发句柄/网络压力甚至崩溃（mockApi 头部注释 `:50` 留的「禁用 uTP 以防止 Windows 环境崩溃」就是同类教训）。所以要的是「高速且稳定」：用一个并发上限（默认建议 4，落在 3-5 区间）把同时在跑的解析数压住，跑完一个补一个，像一个固定宽度的流水线。

### 2.4 顺带修一个软失败渲染 bug（强相关，本 Stage 一并处理）

`useParse.jsx:49` 的 `if (result)` 判断有问题。后端解析**软失败**时返回的是 `{ success: false, error: '...' }`（见 `main.mjs:130` `return { success: false, error: error.message }`、`mockApi.mjs:235`），这个对象**是 truthy 的**，所以 `if (result)` 判定通过，会把一个没有 `name`、没有 `files` 的失败对象塞进 `parsedTorrents` 渲染成**空白卡片**。

正确判断应是 `if (result && result.success)`。这个 bug 和并发改造在同一段代码（`:46-66`），改并发时正好顺手根治，避免改了一半留个坑。改完后软失败应走 `setError` 分支提示用户，而不是渲染空卡片。

---

## 三、详细方案（分步骤，每步给具体 文件:行 + 改法 / 设计草案）

> 改动顺序建议：先后端（步骤 1-2，让能力真实存在）→ 再 IPC 桥（步骤 3-4，把能力暴露给前端）→ 最后前端（步骤 5-6，消费能力 + 并发）。这样每一层改完都能独立验证。

### 步骤 1：torrentManager 引入 pendingMagnets 台账，改写 addMagnet 为「可被外部中止」

文件：`electron/torrentManager.mjs`

**1a. 构造函数加台账**（`torrentManager.mjs:21-22` 附近，紧挨 `this.torrents = new Map()`）：

```js
this.torrents = new Map()
// 正在解析中（尚未 ready）的磁链台账
// 结构: magnetUri -> { torrent, timeoutId, reject, name, infoHash, addedAt }
this.pendingMagnets = new Map()
```

**1b. 把超时时间挪进可配置常量**（建议放文件顶部，或 Stage 1 的共享 `torrentConfig` 模块里，呼应「根除参数漂移」）：

```js
// 单条磁链解析超时（ms）。从 60s 收紧到 45s——配合并发，宁可快速失败重试也不要一条卡死整批
const PARSE_TIMEOUT_MS = 45000
```

> 说明：旧值 `torrentManager.mjs:71-75` 是 60s 硬超时。收紧到 45s 是因为有了并发和取消后，单条卡死的代价变小（不阻塞其他条、用户能手动掐），快速失败比死等更符合「观看优先、先瞄一眼」的理念。这个值若 Stage 1 已统一进 torrentConfig，则直接 import，不要在这里另立。

**1c. 改写 `addMagnet`**（`torrentManager.mjs:52-116` 整段替换），关键改动：把 `timeoutId` 和 `reject` 登记进 `pendingMagnets`，并在 ready/error/超时三个出口都做台账清理：

```js
addMagnet(magnetUri) {
    return new Promise((resolve, reject) => {
        // 检查是否已存在（已就绪的种子，:54-60 保持）
        const existing = this.client.get(magnetUri)
        if (existing && existing.files && existing.files.length > 0) {
            console.log(`✅ 种子已存在: ${existing.name}`)
            resolve(existing)
            return
        }

        // 检查是否已在解析中（去重，防同一磁链被并发提交两次各开一个种子）
        if (this.pendingMagnets.has(magnetUri)) {
            console.log(`⏳ 该磁链已在解析队列中，跳过重复添加`)
            return reject(new Error('该磁链已在解析中'))
        }

        console.log(`📥 开始解析磁力链接: ${magnetUri.substring(0, 60)}...`)

        // ⚠️ Stage 1 的配置在这里带上（tracker / utp:false / dht 等）。
        //    若 Stage 1 已抽 torrentConfig，则 this.client.add(magnetUri, buildAddOpts(CACHE_DIR))
        const torrent = this.client.add(magnetUri, {
            path: CACHE_DIR,
            skipVerify: true,
            announce: PUBLIC_TRACKERS,   // ← Stage 1 提供；切勿回退成裸 add
        })

        // 统一清理函数：从台账移除 + 清超时（destroy 由各出口按需调用）
        const cleanupPending = () => {
            const entry = this.pendingMagnets.get(magnetUri)
            if (entry && entry.timeoutId) clearTimeout(entry.timeoutId)
            this.pendingMagnets.delete(magnetUri)
        }

        // 超时出口：destroy 种子 + 出台账 + reject
        const timeoutId = setTimeout(() => {
            console.error(`❌ 解析超时 (${PARSE_TIMEOUT_MS / 1000}秒): ${magnetUri.substring(0, 40)}...`)
            cleanupPending()
            torrent.destroy()
            reject(new Error(`解析超时 (${PARSE_TIMEOUT_MS / 1000}秒)，请检查磁力链接或网络连接`))
        }, PARSE_TIMEOUT_MS)

        // 登记进台账——这是「可被外部中止」的关键：cancelPending 能拿到 torrent/timeoutId/reject
        this.pendingMagnets.set(magnetUri, {
            torrent,
            timeoutId,
            reject,
            name: null,
            infoHash: torrent.infoHash || null,
            addedAt: Date.now(),
        })

        torrent.on('metadata', () => {
            console.log(`📦 Metadata 已解析: ${torrent.name}`)
            // metadata 阶段就能拿到 name/infoHash，回填台账供 GET_PENDING 展示
            const entry = this.pendingMagnets.get(magnetUri)
            if (entry) { entry.name = torrent.name; entry.infoHash = torrent.infoHash }
        })

        torrent.on('ready', () => {
            cleanupPending()                       // ← 解析成功，出台账
            console.log(`✅ 种子已就绪: ${torrent.name}, 文件数: ${torrent.files.length}`)
            torrent.files.forEach(file => file.deselect())
            torrent.deselect(0, torrent.pieces.length - 1, false)
            this.torrents.set(torrent.infoHash, {
                torrent, isPaused: false, addedAt: Date.now(),
                status: 'parsed', downloadingFiles: new Set(),
            })
            this.streamServer.registerTorrent(torrent, { status: 'parsed', downloadingFiles: new Set() })
            resolve(torrent)
        })

        torrent.on('error', (err) => {
            cleanupPending()                       // ← 错误出口也要出台账
            console.error('❌ 种子错误:', err.message)
            try { torrent.destroy() } catch {}
            reject(err)
        })
    })
}
```

**关键点**：旧版 `:71` 的超时句柄是闭包局部、外部够不着；新版把 `{ torrent, timeoutId, reject }` 存进 `this.pendingMagnets`，于是 `cancelPending` 方法（步骤 2）就能拿到这三样东西去执行「掐断」。这是整个可中止机制的地基。

### 步骤 2：torrentManager 新增 getPending / cancelPending / cancelAllPending 三个方法

文件：`electron/torrentManager.mjs`，建议加在 `addMagnet`（`:116`）之后、`downloadFile`（`:119`）之前。

```js
// 获取正在解析中的磁链列表（供 UI 展示「正在后台解析…」面板）
getPending() {
    const list = []
    this.pendingMagnets.forEach((entry, magnetUri) => {
        list.push({
            magnetUri,
            infoHash: entry.infoHash || entry.torrent?.infoHash || null,
            name: entry.name || entry.torrent?.name || null,
            // 已等待时长（ms），UI 可据此显示「已等待 12s」或做超时进度条
            elapsed: Date.now() - (entry.addedAt || Date.now()),
        })
    })
    return list
}

// 中止单条解析：清超时 + destroy 种子 + reject 那个 pending 的 Promise + 出台账
cancelPending(magnetUri) {
    const entry = this.pendingMagnets.get(magnetUri)
    if (!entry) {
        return { success: false, error: '该磁链未在解析中' }
    }
    if (entry.timeoutId) clearTimeout(entry.timeoutId)
    try { entry.torrent?.destroy() } catch (e) { console.error('销毁种子失败:', e.message) }
    // 主动 reject，让 addMagnet 的 await 抛出（被 useParse 的 catch 吃掉，归类为「已取消」）
    if (entry.reject) {
        try { entry.reject(new Error('CANCELLED')) } catch {}
    }
    this.pendingMagnets.delete(magnetUri)
    console.log(`⏹️ 已中止解析: ${magnetUri.substring(0, 50)}...`)
    return { success: true, message: '已中止解析' }
}

// 中止全部解析
cancelAllPending() {
    const count = this.pendingMagnets.size
    this.pendingMagnets.forEach((entry) => {
        if (entry.timeoutId) clearTimeout(entry.timeoutId)
        try { entry.torrent?.destroy() } catch {}
        if (entry.reject) { try { entry.reject(new Error('CANCELLED')) } catch {} }
    })
    this.pendingMagnets.clear()
    console.log(`⏹️ 已中止所有解析 (${count}个)`)
    return { success: true, message: `已中止 ${count} 个解析`, count }
}
```

**和 mock 的对齐校验**：逻辑与 `mockApi.mjs:240-289` 一一对应——getPending↔`:240-250`、cancelPending↔`:253-276`、cancelAllPending↔`:279-289`。差异只有两点合理增强：① 增加了 `reject(new Error('CANCELLED'))` 主动结束那条 Promise（mock 是 HTTP 路径不需要，Electron 是 IPC + Promise 必须主动结束否则该 await 会一直挂到超时）；② getPending 多返回 `elapsed`，为未来「等待进度条」铺路。

> ⚠️ 关于 `CANCELLED` 这个哨兵错误：前端 `useParse` 的 catch 要识别它（`err.message === 'CANCELLED'`），归类为「用户主动取消」而非「解析失败」，**不要**把它 setError 弹红色错误提示（用户自己点的取消，弹错误很违和）。见步骤 5。

### 步骤 3：preload.cjs 暴露三个新方法

文件：`electron/preload.cjs`，在「种子操作」区块内（`:6-17` 之间，建议紧跟 `addMagnet` 下面）追加：

```js
addMagnet: (magnetUri) => ipcRenderer.invoke('ADD_MAGNET', magnetUri),
// ↓↓↓ Stage 3 新增：解析队列查询与中止 ↓↓↓
getPendingMagnets: () => ipcRenderer.invoke('GET_PENDING'),
cancelPending: (magnetUri) => ipcRenderer.invoke('CANCEL_PENDING', magnetUri),
cancelAllPending: () => ipcRenderer.invoke('CANCEL_ALL_PENDING'),
```

注意方法名要和 `api/index.js` 里调用的**完全一致**：`getPendingMagnets` / `cancelPending` / `cancelAllPending`（见 `api/index.js:41,49,57`）。一旦这里暴露了，`api/index.js` 里那三处可选链 `?.` 就不再短路成 undefined，自然接通——**前端 api 层一行都不用改**，这是预留可选链设计带来的红利。

### 步骤 4：main.mjs 注册三个 IPC handler

文件：`electron/main.mjs`，在 `ADD_MAGNET` handler（`:96-132`）之后追加：

```js
// 获取正在解析中的磁链列表
ipcMain.handle('GET_PENDING', async () => {
    return torrentManager.getPending()
})

// 中止单条解析
ipcMain.handle('CANCEL_PENDING', async (event, magnetUri) => {
    return torrentManager.cancelPending(magnetUri)
})

// 中止全部解析
ipcMain.handle('CANCEL_ALL_PENDING', async () => {
    return torrentManager.cancelAllPending()
})
```

至此「torrentManager 实现 → main IPC handler → preload 暴露 → api 适配层（已就绪）→ 前端调用」整条链路打通。

### 步骤 5：useParse.jsx 改受控并发 + 修软失败 bug + 识别取消

文件：`src/hooks/useParse.jsx`，替换 `:46-66` 那段 `for...of` 串行循环。

**5a. 顶部加并发上限常量**（建议放文件顶、import 之后）：

```js
// 解析并发上限：3-5 之间取折中，兼顾「批量快」和「不打爆网络/WebTorrent」
const PARSE_CONCURRENCY = 4
```

**5b. 用「固定宽度 worker 池」实现受控并发**，替换 `:46-66`：

```js
// 受控并发解析：维持最多 PARSE_CONCURRENCY 条同时在跑，跑完一条补一条
const queue = [...magnetLinks]

const runOne = async (link) => {
    try {
        const result = await api.addMagnet(link)
        // 🔑 软失败修复：必须 result && result.success，否则 {success:false} 会被当成功渲染空卡片
        if (result && result.success) {
            setParsedTorrents(prev => {
                if (prev.some(t => t.torrentId === result.torrentId)) return prev
                return [result, ...prev]
            })
        } else if (result && result.error) {
            // 软失败：后端返回 {success:false, error}，走错误提示而非渲染空卡
            setError(prev => prev ? `${prev}\n${result.error}` : result.error)
        }
    } catch (err) {
        // 用户主动取消（cancelPending reject 的哨兵）不算错误，静默吞掉
        if (err && err.message === 'CANCELLED') {
            console.log(`已取消解析: ${link}`)
        } else {
            console.error(`解析失败: ${link}`, err)
            setError(prev => prev ? `${prev}\n${err.message}` : err.message)
        }
    } finally {
        parsingRef.current.delete(link)
        setParsingLinks(prev => prev.filter(l => l !== link))
    }
}

// 启动 PARSE_CONCURRENCY 个 worker，每个 worker 不断从 queue 取下一条直到队列空
const worker = async () => {
    while (queue.length > 0) {
        const link = queue.shift()
        if (link === undefined) break
        await runOne(link)
    }
}
const workers = Array.from(
    { length: Math.min(PARSE_CONCURRENCY, magnetLinks.length) },
    () => worker()
)
await Promise.all(workers)
```

**为什么用 worker 池而不是 `Promise.all(map)` 一把梭**：`Promise.all(links.map(addMagnet))` 是「全部一起开」，粘 30 个就同时开 30 个种子，正是 2.3 说的「打爆网络」。worker 池是「最多 N 个同时在跑，空一个补一个」，并发数被硬性钳在 `PARSE_CONCURRENCY`，这才是「受控」。这两种写法的差别就是「稳定」二字的来源。

**5c.（强烈建议）取消时同步把任务从内存队列里剔除。** 当前 `cancelParsing`（`:80-88`）只调了后端 + 清了 `parsingRef`/`parsingLinks`，但**还没轮到的、躺在 worker 池 `queue` 里的链接**它管不到。理想做法是把待解队列也用一个 ref 暴露出来，取消时从 queue 里 splice 掉。最小可行版本：在 `runOne` 进入时先判断该 link 是否已被标记取消（用一个 `cancelledRef = useRef(new Set())`，`cancelParsing` 时 `cancelledRef.current.add(magnetUri)`，`runOne` 开头 `if (cancelledRef.current.has(link)) { cleanup; return }`）。这样「全部中止」时连还没开始的也不会再发起。

> 这条不做也能跑（后端 cancelAllPending 只能停已经 add 进去的），但会出现「点了全部中止，结果队列里剩下的几个又陆续蹦出来开始解析」的诡异现象，体验上必须做。

### 步骤 6：ParsePage 取消按钮——确认已接通，无需改 UI

`ParsePage.jsx` 的取消 UI **已经齐全**，本 Stage 不需要动它的结构，只是让它「真的生效」：

- `ParsePage.jsx:123` 「全部中止」按钮 → 已绑 `onClick={cancelAllParsing}`。
- `ParsePage.jsx:134` 每条右侧 ✕ → 已绑 `onClick={() => cancelParsing(link)}`。
- 这两个方法在 `useParse.jsx:80-99` 已实现，内部调 `api.cancelPending` / `api.cancelAllPending`。

前面步骤 1-5 做完后，这条调用链在桌面端首次「通电」。**唯一要顺手加的**是 5c 里的 `cancelledRef` 联动，让取消对「还没开始的队列项」也有效。

> 可选增强（留给本 Stage 末尾或下个 Stage）：把 `getPendingMagnets` 接进来做一个轻量轮询，让「正在后台解析」面板的内容来自后端真实台账（含 elapsed），而不是纯前端的 `parsingLinks`。这样即便前端状态和后端不同步（如刷新页面）也能对得上。本 Stage 可先不强制，但接口已备好（步骤 2 的 getPending 返回了 elapsed）。

---

## 四、为未来留的扩展口（呼应「扩展性之上·为未来留设计」）

1. **`PARSE_CONCURRENCY` 提成配置项**：当前是常量。预留思路是把它纳入 electron-store 设置（像 downloadPath 那样），SettingsPage 加个滑块「解析并发数 1-8」。网络好的用户调高、弱网调低。常量已独立成行，未来替换为 `store.get('parseConcurrency', 4)` 是一行的事。

2. **pendingMagnets 台账 = 解析可观测性的数据源**：getPending 已返回 `elapsed`，未来可以：① 在解析卡片上画「已等待 12s / 45s 超时」的进度条；② 应用启动时把上次未完成的 pending 持久化、重启后询问用户是否恢复解析；③ 做「解析中也能取消并立即换播放」的更激进的「观看优先」交互。台账结构（magnetUri/infoHash/name/addedAt/timeoutId/reject）已为这些预留字段。

3. **取消机制的统一出口**：超时、用户取消、错误三条路径现在都汇聚到「destroy + 出台账 + reject」同一套清理逻辑（cleanupPending / cancelPending）。未来任何「需要中止一个解析」的新场景（如「解析了但用户秒关」「批量导入时部分非法链接」）都能复用，不用再各写各的清理。

4. **worker 池可平移到「批量下载/批量保存」**：步骤 5b 的固定宽度 worker 池是个通用并发原语。Plan 后续若做「批量保存选中文件到下载目录」，同样需要「最多 N 个并发拷贝」，这段逻辑可抽成 `runWithConcurrency(items, n, fn)` 工具函数复用。本 Stage 可先内联，留意它具备被抽取的形态。

5. **`torrentConfig` 共享化的延续**：步骤 1 的 `PARSE_TIMEOUT_MS` 和 tracker 配置，若 Stage 1 已建共享模块，本 Stage 一并归入，彻底根除「mock 和 Electron 两套参数各写一份、改一处忘另一处」的漂移（这正是当初 mock 配了 tracker 而 Electron 没配的根因）。

---

## 五、边界情况与风险（容易踩的坑、需实测验证的点）

1. **同一磁链被并发提交两次**：用户飞快粘两遍同一个链接，或前端去重没拦住。步骤 1c 已加 `if (this.pendingMagnets.has(magnetUri)) reject` 防同一磁链开两个种子。但要注意 WebTorrent 的 `client.add` 对已存在 infoHash 本身也会报错或返回旧种子——实测确认去重在「magnetUri 字符串完全一致」和「infoHash 相同但 magnetUri 文本不同（如 tracker 参数顺序不同）」两种情况下的行为。前者已防住，后者依赖 `client.get` 的去重（`:55`）。

2. **取消时 destroy 的竞态**：如果一条解析「正好在 `ready` 回调执行到一半」时用户点了取消，可能 ready 已经 `this.torrents.set` 了、台账也 delete 了，此时 cancelPending 找不到 pending entry 返回 `{success:false}`——这其实是正确行为（它已经解析成功了，不在 pending 里了）。但要确认 destroy 不会被调用两次。`entry.torrent?.destroy()` 用了可选链 + try/catch 兜底，重复 destroy 在 WebTorrent 里一般是 no-op 或抛已捕获的错，需实测一次「ready 瞬间取消」不崩。

3. **`reject(new Error('CANCELLED'))` 必须被 catch 吃掉**：步骤 2 主动 reject 那条 Promise，如果前端 `useParse` 的 catch 没识别 CANCELLED 而是当普通错误，会弹一条红色「CANCELLED」错误提示，很丑。步骤 5b 已处理（`if (err.message === 'CANCELLED')` 静默）。务必实测：点单条取消后**不应**出现红色错误条。

4. **worker 数 > 任务数**：粘 1 个链接但 PARSE_CONCURRENCY=4，会启 4 个 worker 抢 1 个任务。步骤 5b 用 `Math.min(PARSE_CONCURRENCY, magnetLinks.length)` 防止空转 worker。验证粘 1 个链接时正常。

5. **并发下的 setState 批处理**：4 个解析几乎同时 resolve 时连续 `setParsedTorrents(prev => ...)`，React 18 会自动批处理，函数式更新 `prev => [result, ...prev]` 保证不丢。但要注意去重判断 `prev.some(t => t.torrentId === result.torrentId)` 依赖 prev 是最新值——函数式更新能拿到最新 prev，安全。实测粘多个不同链接，结果卡片数量正确、无重复无丢失。

6. **超时从 60s 收到 45s 的影响**：弱网下某些慢种子原本 50s 才 ready，现在 45s 就被判超时取消。这是有意的权衡（快速失败 + 可重试 + 不阻塞批次），但要确认 45s 不会误杀「正常但偏慢」的种子。若实测误杀率高，这个值放在常量里、一行可调。**这是需要真机弱网实测的关键点。**

7. **destroy 后 CACHE_DIR 残留**：cancelPending 调的是 `torrent.destroy()`（不带 `destroyStore`），半下载的临时分片可能残留在 CACHE_DIR。和 mock 行为一致（mock 也只 destroy）。这些残片会被后续 clearCache（`:278`）清掉，不算泄漏，但要意识到「取消 ≠ 立即清盘」。如需取消即清盘，改成 `destroy({ destroyStore: true })`——本 Stage 暂不改，记入小本本。

8. **Electron 重复注册 process 监听器**：`torrentManager.mjs:30-36` 在构造里注册了 `process.on('uncaughtException')`，main.mjs 若多次 new TorrentManager 会叠加监听器。当前单例（main.mjs:90 只 new 一次）没问题，但属已知隐患，不在本 Stage 范围，记入小本本。

---

## 六、验收标准（含用 web-fetcher 调 Electron 的具体验证步骤）

### 6.1 静态自检（改完先过一遍）

- [ ] `preload.cjs` 的 `electronAPI` 对象里确实有 `getPendingMagnets` / `cancelPending` / `cancelAllPending` 三个键，名字与 `api/index.js:41,49,57` 完全一致。
- [ ] `main.mjs` 有 `GET_PENDING` / `CANCEL_PENDING` / `CANCEL_ALL_PENDING` 三个 `ipcMain.handle`。
- [ ] `torrentManager.mjs` 有 `this.pendingMagnets` 和 `getPending/cancelPending/cancelAllPending` 三方法；`addMagnet` 的 ready/error/超时三出口都调用了 cleanupPending。
- [ ] `useParse.jsx` 的 `if (result)` 已改为 `if (result && result.success)`；串行 for 已换成 worker 池；CANCELLED 被静默处理。

### 6.2 启动应用

用 StartApp.bat 启动 Electron（生产路径），或开发模式 `npm run electron`（确认 vite :5173 已起）。等主窗口 ready-to-show 显示出来。

### 6.3 用 web-fetcher desktop 工具驱动验证

> Electron 调试走 `desktop_*` 系列：launch → connect_cdp → screenshot/inspect/interact。注意首次渲染可能慢，截图前留足时间。

1. **连上窗口**：`desktop_launch` 启动 exe（或对已运行实例用 `desktop_list_windows` + `desktop_register_window` 注册主窗口）→ `desktop_connect_cdp` 连 CDP。

2. **并发验证**：用 `desktop_interact` 在磁链输入框粘 5 个有效磁链（空格/换行分隔，可用公开的 Ubuntu/Debian 等合法测试种子的磁链），点「解析」。
   - `desktop_screenshot` 截图：顶部应出现「⏳ 正在后台解析 N 个链接」面板。
   - 隔几秒连续截图：观察解析结果卡片**分批**出现（不是一次冒 5 个，也不是 1 个 1 个慢慢挤），印证「最多 4 个并发、跑完补位」。
   - 可在 Electron 主进程控制台（`desktop` 工具或终端）看 `console.log` 的「开始解析」时间戳，确认同一时刻最多 4 条在跑。

3. **单条取消验证**：解析进行中，对「正在后台解析」面板里某一条点右侧 ✕（`desktop_interact` 定位该按钮点击）。
   - `desktop_screenshot`：该条立即从面板消失。
   - 验证后端真停了：调用 `api.getPendingMagnets()`（可在 DevTools console 里 `window.electronAPI.getPendingMagnets().then(console.log)`，用 `desktop_inspect`/CDP 执行）→ 返回列表里**不再包含**被取消的那条 magnetUri。
   - **关键**：截图确认**没有**弹出红色「CANCELLED」错误条（验证步骤 5b 的静默处理）。

4. **全部中止验证**：再粘几个链接开始解析，点「全部中止」（`ParsePage.jsx:123`）。
   - 面板整体消失。
   - `getPendingMagnets()` 返回**空数组**。
   - 若实现了 5c：确认队列里还没开始的链接**不会**在点了全部中止后又陆续冒出来解析。

5. **真停了的旁证**：取消后等几秒，调 `api.getProgress()`（`window.electronAPI.getProgress()`）确认被取消的种子**没有**进入已就绪 torrents 列表，且 Electron 控制台有 `⏹️ 已中止解析` 日志。

6. **软失败不再渲染空卡**：故意粘一个格式合法但解析必失败的磁链（如随机 infoHash 的死链），等其超时。
   - 截图确认：结果区**不出现**无标题/无文件的空白卡片；而是顶部错误提示区出现红色错误（来自步骤 5b 的 `setError`）。

### 6.4 通过标准

并发分批可见 + 单条取消/全部中止在 `getPendingMagnets()` 上得到后端确认 + 取消无误报错误条 + 软失败走错误提示而非空卡 + 控制台有对应中止日志，全部满足即 Stage 3 通过。建议截图留档作为「证据/产物」。

---

## 七、涉及文件清单（改动 / 新增）

| 文件 | 改动类型 | 关键改动 |
|---|---|---|
| `electron/torrentManager.mjs` | 改动 | 构造加 `this.pendingMagnets`（:21 后）；新增 `PARSE_TIMEOUT_MS` 常量；重写 `addMagnet`（:52-116）登记台账 + 三出口清理；新增 `getPending` / `cancelPending` / `cancelAllPending` 三方法（:116 后） |
| `electron/main.mjs` | 改动 | `setupIpcHandlers` 内 `ADD_MAGNET`（:132）后新增 `GET_PENDING` / `CANCEL_PENDING` / `CANCEL_ALL_PENDING` 三个 `ipcMain.handle` |
| `electron/preload.cjs` | 改动 | `electronAPI` 内（:6 后）暴露 `getPendingMagnets` / `cancelPending` / `cancelAllPending` |
| `src/hooks/useParse.jsx` | 改动 | 加 `PARSE_CONCURRENCY` 常量；`:46-66` 串行 for 改 worker 池受控并发；`:49` 软失败判断改 `result && result.success`；catch 识别 `CANCELLED` 静默；建议加 `cancelledRef` 让取消对未开始队列项生效（步骤 5c） |
| `src/api/index.js` | **不改** | `:39-60` 的 getPendingMagnets/cancelPending/cancelAllPending 适配（含可选链）已就绪，preload 暴露后自动接通 |
| `src/pages/ParsePage.jsx` | **不改**（结构） | `:123` 全部中止、`:134` 单条 ✕ 已绑定 useParse 方法，本 Stage 后首次真实生效 |
| `electron/torrentConfig.*`（若 Stage 1 已建） | 沿用 | `PARSE_TIMEOUT_MS` / `PUBLIC_TRACKERS` 归入共享模块，避免参数漂移 |

> 备注：本 Stage 不触碰 `server/mockApi.mjs`——它本就是移植的「源」，已正确，保持不动作为对照基准。
