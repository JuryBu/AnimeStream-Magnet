# Plan_1 · Stage 7 · 增强：历史一键重解析 + 收藏夹 + 下载队列管理

> 本 Stage 是「锦上添花」层，建立在 Stage 1（共享 torrentConfig）、Stage 2/3（解析可靠性 + 软失败修复）、Stage 5/6（前端可见性/保存按钮）之上。三个子功能彼此独立、可分批落地，但共享同一套「electron-store 持久化 + IPC + 适配层 + Hook + 页面」纵向链路，所以放在同一 Stage 统一设计，避免三套数据模型各自漂移。

---

## 一、目标（这个 Stage 做完达到什么可见效果）

做完后，主人在三个地方能直观看到变化：

1. **历史页「一键重解析」真正可用**
   现在历史页那个看起来像「刷新/重解析」的按钮（`HiOutlineRefresh` 图标）点下去其实只是**复制磁链到剪贴板**（`HistoryPage.jsx:203` onClick 绑的是 `copyMagnet`），名不副实。改造后：点它会直接把该条历史的磁链丢回解析流程（调 `useParse.addMagnet`）并自动跳转到解析页，看到卡片重新解析——「想再看一眼这个种子」一步到位，不用复制→切页→粘贴。复制功能拆成独立按钮保留。

2. **新增「收藏夹」页面（侧边栏多一个 ⭐ 入口）**
   解析页/下载页/历史页的每个磁链或种子，旁边都能点一个「收藏」星标；收藏的条目落进 electron-store 持久化（关掉 App 再开还在），在新的「收藏」页集中展示。收藏项可以：一键重解析、复制磁链、取消收藏、加备注/标签（标签为未来分类预留）。这是「观看优先」理念的延伸——看过觉得想长期留着的，先收藏起来，真正要下载时再从收藏夹发起。

3. **下载页升级为「下载队列管理」**
   现在下载页只是把所有活跃种子平铺、每个单独暂停/删除。升级后支持：① 按状态/添加时间/进度**排序**；② 给种子设**优先级**（高/普通/低，高优先级排前 + 视觉标记，为未来「带宽调度」预留）；③ **批量操作**——多选后一键暂停/恢复/删除（含二次确认）。让管理一堆任务时不用挨个点。

整体验收口径：Electron 生产后端（StartApp.bat 这套）下三个功能都真实生效、数据真持久化、web-fetcher 截图视觉无异常。

---

## 二、背景与依据（现状代码定位 文件:行、为什么这么改、引用根因）

### 2.1 历史「重解析」是假按钮 + 历史数据模型偏薄

- **假按钮**：`src/pages/HistoryPage.jsx:202-208`，按钮用 `HiOutlineRefresh`（刷新图标，强烈暗示「重解析」），`title="复制磁力链接"`，但 `onClick={() => copyMagnet(item.magnetUri)}`（:203）。图标语义和行为对不上，主人极易误以为是重解析。删除按钮（:209-215）才是真删除。
- **数据模型偏薄**：Electron 端写历史在 `electron/main.mjs:111-116`，只存 `{type, magnetUri, name, timestamp}`，**没有 `torrentId`/`status`**。但 HistoryPage 渲染时却在读 `item.status`（`HistoryPage.jsx:172/176/180`）判断「已完成/下载中/播放中/仅解析」——Electron 下 `item.status` 永远 `undefined`，所以走到 :184 永远显示「📋 仅解析」。对比 mock 版（`server/mockApi.mjs:79-105`）有 `torrentId` 去重 + `updateHistoryStatus` 同步状态，**Electron 端缺这套**。
- **结论依据**：「一键重解析」只需复用现成的 `useParse.addMagnet`（`src/hooks/useParse.jsx:30`，已支持单条/数组、已有去重 `parsingRef`），不需要新后端接口，是性价比最高的增强。顺带把历史 `status` 写真（让标签准确）作为加分项。

### 2.2 收藏夹：electron-store 已具备承载结构，零基础设施成本

- `electron/main.mjs:15-27` 的 `Store` defaults 已经有 `history`/`maxHistoryItems`/`wallpapers` 等字段，**新增 `favorites: []` 完全同构**，照抄历史那套 `addToHistory`/`removeHistoryItem`/IPC handler（main.mjs:350-382, 401-416）即可。
- 适配层 `src/api/index.js` 的历史区块（:221-257）是标准模板：`isElectron()` 走 `window.electronAPI.xxx`，否则走 `httpRequest`。收藏夹照此扩展。
- preload 暴露面 `electron/preload.cjs:34-39` 历史那 5 个 invoke 是模板，收藏夹照加。
- 路由/侧边栏：`src/App.jsx:60-66` 五个 `<Route>` + `src/components/Sidebar.jsx:12-18` 五个 navItem，新增收藏页就是各加一行。`<AnimatePresence mode="wait">`（App.jsx:59）已处理切页动画，新页自动继承。

### 2.3 下载队列：现状是「无序平铺 + 仅单条操作」

- 列表来源 `src/hooks/useTorrent.js:10-23`，每秒全量轮询 `api.getProgress()`，返回数组直接 setState。**无排序、无优先级概念**。
- 渲染 `src/pages/DownloadPage.jsx:57-62` 用 `t.status` 过滤活跃任务后**按返回顺序直接 map**（:107），顺序取决于后端 Map 遍历序（`torrentManager.getAllProgress()` 遍历 `this.torrents` Map，torrentManager.mjs:163-194），不可控。
- 操作 `DownloadPage.jsx:64-77`：`handleTogglePause`/`handleDelete` 都是**单个种子**，对应 `useTorrent.js:47/58/69` 的单条 IPC。**无批量、无多选**。
- 后端 `electron/torrentManager.mjs`：`pause`(:229)/`resume`(:240)/`remove`(:251) 均单条；`getAllProgress` 输出里**没有 priority 字段**。优先级要新增持久化字段 + 排序输出。
- **为什么值得做**：符合「扩展性之上、为未来留设计」——优先级字段一旦落地，未来做「智能带宽分配 / 限速 / 自动暂停低优先级」都有抓手；批量操作是多任务场景刚需。

### 2.4 双后端一致性约束（重要）

项目以 Electron 为唯一标准，但 `server/mockApi.mjs` 仍是调试主力。本 Stage 新增的 IPC/接口**两套都要补齐**，否则浏览器调试模式下收藏夹/队列会白屏报错。Stage 1 若已抽出共享配置/数据层，则收藏与队列的「存储读写逻辑」也应尽量走共享模块，根除漂移（详见第四节）。

---

## 三、详细方案（分步骤，每步给具体 文件:行 + 改法/设计草案）

> 落地顺序建议：**子功能 A（重解析，最小改动、立竿见影）→ B（收藏夹，纵向打通一遍链路）→ C（队列管理，最重）**。每个子功能内部「后端→适配层→Hook→UI」自底向上。

---

### 子功能 A：历史一键重解析（+ 历史 status 写真）

#### A-1. 让重解析按钮名副其实（`src/pages/HistoryPage.jsx`）

`HistoryPage` 引入 `useParse` 和路由跳转，新增 `handleReparse`：

```jsx
// 顶部 import 追加
import { useNavigate } from 'react-router-dom'
import { useParse } from '../hooks/useParse'
import { HiOutlineRefresh, HiOutlineClipboardCopy, HiOutlineStar } from 'react-icons/hi'

// 组件内（紧邻第 39 行 useHistory 之后）
const navigate = useNavigate()
const { addMagnet } = useParse()

// 一键重解析：丢回解析流程并跳转到解析页
const handleReparse = async (magnetUri) => {
    if (!magnetUri) return
    await addMagnet(magnetUri)   // useParse 内部已去重(parsingRef)、已支持单条
    navigate('/')                // 跳到解析页看卡片重新解析
}
```

操作按钮区（现 `:200-216`）改成「重解析 + 复制 + 收藏 + 删除」四个：

```jsx
<div className="flex items-center gap-1">
    {/* 重解析（真功能） */}
    <button onClick={() => handleReparse(item.magnetUri)}
        className="p-2 rounded-lg hover:bg-white/30 text-gray-500 hover:text-purple-500 transition-colors"
        title="重新解析">
        <HiOutlineRefresh className="w-4 h-4" />
    </button>
    {/* 复制（从原按钮拆出，换成剪贴板图标） */}
    <button onClick={() => copyMagnet(item.magnetUri)}
        className="p-2 rounded-lg hover:bg-white/30 text-gray-500 hover:text-blue-500 transition-colors"
        title="复制磁力链接">
        <HiOutlineClipboardCopy className="w-4 h-4" />
    </button>
    {/* 收藏（子功能 B 落地后接上 toggleFavorite，先占位） */}
    <button onClick={() => toggleFavorite(item)}
        className="p-2 rounded-lg hover:bg-yellow-400/20 text-gray-500 hover:text-yellow-500 transition-colors"
        title={isFavorited(item.magnetUri) ? '取消收藏' : '收藏'}>
        <HiOutlineStar className={`w-4 h-4 ${isFavorited(item.magnetUri) ? 'fill-yellow-400 text-yellow-400' : ''}`} />
    </button>
    {/* 删除（不变） */}
    <button onClick={() => removeHistoryItem(item.timestamp)} ... >
        <HiOutlineTrash className="w-4 h-4" />
    </button>
</div>
```

> 注意：`copyMagnet`（`HistoryPage.jsx:59`）目前复制成功无任何反馈（注释里写「可以添加 toast」）。本 Stage 可顺带补一个轻量 toast（或按钮短暂变✓），属于体验加分，非阻塞。

#### A-2. （加分）历史 status 写真，让标签不再恒为「仅解析」

Electron 端历史只写 `{type, magnetUri, name, timestamp}`（`main.mjs:111-116`），导致 `HistoryPage.jsx:172` 的 status 判断恒为假。两步补齐：

1. `main.mjs:111` 的 `addToHistory(...)` 调用里补 `torrentId: torrent.infoHash, status: 'parsed'`。
2. 新增 IPC `UPDATE_HISTORY_STATUS`（仿 mock 的 `updateHistoryStatus`，mockApi.mjs:100-105），在种子状态变化时（torrentManager 的 streamServer 状态回调，torrentManager.mjs:41-48）回写历史项的 status。preload + api 适配层 + 一个 `api.updateHistoryStatus(torrentId, status)` 补齐。
   - 若想最小化改动，A-2 可推迟为「待复核/小本本」项，先只做 A-1（重解析按钮）即满足「一键重解析」核心诉求。

---

### 子功能 B：收藏夹

数据模型（一条收藏项）：

```js
{
    magnetUri,            // 主键去重依据
    name,                 // 种子名（解析过则有，未解析可空，显示「未知名称」）
    torrentId,            // infoHash，可空
    note: '',             // 备注（用户可编辑）
    tags: [],             // 标签数组 —— 为未来「分类」预留，本 Stage 先存不展示筛选
    createdAt,            // 收藏时间戳
}
```

#### B-1. electron-store + IPC（`electron/main.mjs`）

`Store` defaults（`main.mjs:15-27`）追加：

```js
favorites: [],
```

仿历史那套（main.mjs:350-416）新增 IPC handlers 和辅助函数：

```js
// === 收藏夹相关 ===
ipcMain.handle('GET_FAVORITES', async () => store.get('favorites', []))

ipcMain.handle('ADD_FAVORITE', async (event, item) => {
    const favorites = store.get('favorites', [])
    // 以 magnetUri 去重
    if (favorites.some(f => f.magnetUri === item.magnetUri)) return favorites
    favorites.unshift({
        magnetUri: item.magnetUri,
        name: item.name || '',
        torrentId: item.torrentId || null,
        note: item.note || '',
        tags: item.tags || [],
        createdAt: Date.now(),
    })
    store.set('favorites', favorites)
    return favorites
})

ipcMain.handle('REMOVE_FAVORITE', async (event, magnetUri) => {
    const favorites = store.get('favorites', []).filter(f => f.magnetUri !== magnetUri)
    store.set('favorites', favorites)
    return favorites
})

// 更新备注/标签（为未来标签分类预留）
ipcMain.handle('UPDATE_FAVORITE', async (event, magnetUri, patch) => {
    const favorites = store.get('favorites', []).map(f =>
        f.magnetUri === magnetUri ? { ...f, ...patch } : f)
    store.set('favorites', favorites)
    return favorites
})
```

#### B-2. preload 暴露（`electron/preload.cjs`，仿 :34-39）

```js
// 收藏夹
getFavorites: () => ipcRenderer.invoke('GET_FAVORITES'),
addFavorite: (item) => ipcRenderer.invoke('ADD_FAVORITE', item),
removeFavorite: (magnetUri) => ipcRenderer.invoke('REMOVE_FAVORITE', magnetUri),
updateFavorite: (magnetUri, patch) => ipcRenderer.invoke('UPDATE_FAVORITE', magnetUri, patch),
```

#### B-3. 适配层（`src/api/index.js`，仿历史区块 :221-257）

```js
// === 收藏夹操作 ===
async getFavorites() {
    if (isElectron()) return window.electronAPI.getFavorites()
    return httpRequest('GET', '/api/favorites')
},
async addFavorite(item) {
    if (isElectron()) return window.electronAPI.addFavorite(item)
    return httpRequest('POST', '/api/favorites', item)
},
async removeFavorite(magnetUri) {
    if (isElectron()) return window.electronAPI.removeFavorite(magnetUri)
    return httpRequest('DELETE', '/api/favorites', { magnetUri })
},
async updateFavorite(magnetUri, patch) {
    if (isElectron()) return window.electronAPI.updateFavorite(magnetUri, patch)
    return httpRequest('PUT', '/api/favorites', { magnetUri, patch })
},
```

mock 端（`server/mockApi.mjs`）对应补 `favorites: []` 到 store（:44 附近）+ 四个 Express 路由（仿历史 :632-652）。

#### B-4. Hook（新增 `src/hooks/useFavorites.js`，仿 useHistory.js 全文结构）

```js
import { useState, useEffect, useCallback } from 'react'
import api from '../api'

export function useFavorites() {
    const [favorites, setFavorites] = useState([])

    const load = useCallback(async () => {
        try {
            const data = await api.getFavorites()
            setFavorites(Array.isArray(data) ? data : [])
        } catch (err) { console.error('加载收藏失败:', err) }
    }, [])

    useEffect(() => { load() }, [load])

    const isFavorited = useCallback(
        (magnetUri) => favorites.some(f => f.magnetUri === magnetUri),
        [favorites]
    )

    const addFavorite = useCallback(async (item) => {
        const next = await api.addFavorite(item)
        setFavorites(Array.isArray(next) ? next : [])
    }, [])

    const removeFavorite = useCallback(async (magnetUri) => {
        const next = await api.removeFavorite(magnetUri)
        setFavorites(Array.isArray(next) ? next : [])
    }, [])

    const toggleFavorite = useCallback(async (item) => {
        if (favorites.some(f => f.magnetUri === item.magnetUri)) {
            await removeFavorite(item.magnetUri)
        } else {
            await addFavorite(item)
        }
    }, [favorites, addFavorite, removeFavorite])

    const updateFavorite = useCallback(async (magnetUri, patch) => {
        const next = await api.updateFavorite(magnetUri, patch)
        setFavorites(Array.isArray(next) ? next : [])
    }, [])

    return { favorites, isFavorited, addFavorite, removeFavorite, toggleFavorite, updateFavorite, reload: load }
}
```

> ⚠️ 多页面共享收藏态：解析页星标、历史页星标、收藏页都要读「是否已收藏」并保持同步。`useFavorites` 各自实例化会导致一处收藏另一处星标不亮。**推荐仿 `useParse.jsx` 的 Context 模式**（ParseProvider，useParse.jsx:8/124），建一个 `FavoritesProvider` 包在 `App.jsx` 的 `<ParseProvider>` 旁（App.jsx:45），全局单一收藏态。这点务必落实，否则星标会「各页不同步」。

#### B-5. 新页面 `src/pages/FavoritesPage.jsx`

骨架直接仿 `HistoryPage.jsx`（卡片列表 + 空状态 + framer-motion）。每条收藏卡片操作：重解析（复用 A-1 的 `handleReparse`）、复制、取消收藏、编辑备注（点开输入框，调 `updateFavorite(magnetUri, { note })`）。标签 `tags` 本 Stage 先**展示为小胶囊**（若有），筛选交互留待未来。空状态文案：「还没有收藏的种子，在解析/历史页点 ⭐ 收藏吧」。

#### B-6. 路由 + 侧边栏

- `src/App.jsx`：import `FavoritesPage`，在 `:63` 历史 Route 后加 `<Route path="/favorites" element={<FavoritesPage />} />`；并用 `<FavoritesProvider>` 包裹（见 B-4 注）。
- `src/components/Sidebar.jsx:12-18` navItems 数组插入一项（放历史后、存储前）：

```js
{ path: '/favorites', icon: HiOutlineStar, label: '收藏', emoji: '⭐' },
```

（`HiOutlineStar` 从 `react-icons/hi` 引入，加到 Sidebar.jsx:3-10 的 import 块。）

#### B-7. 在解析页/下载页接星标按钮

- 解析页卡片（ParsePage 渲染 parsedTorrents 处）和下载页种子头部（`DownloadPage.jsx:175-211` 操作按钮区）各加一个 `HiOutlineStar` 按钮，onClick 调 `toggleFavorite({ magnetUri, name, torrentId })`。
  - ⚠️ 下载页种子对象目前**不带 magnetUri**（`getAllProgress` 输出 torrentManager.mjs:167-191 没有 magnetUri 字段）。需在 `getAllProgress`/`getProgress` 输出里补 `magnetUri: torrent.magnetURI`（WebTorrent torrent 实例自带 `.magnetURI`），否则下载页无法收藏。这是个**易漏的坑**，记进验收。

---

### 子功能 C：下载队列管理（排序 / 优先级 / 批量）

#### C-1. 后端：优先级字段 + 排序输出（`electron/torrentManager.mjs`）

WebTorrent 本身无「优先级」概念，需在 `this.torrents` 的 entry 里自存。`addMagnet` 的 ready 回调（torrentManager.mjs:92-98）给 entry 加默认字段：

```js
this.torrents.set(torrent.infoHash, {
    torrent, isPaused: false, addedAt: Date.now(),
    status: 'parsed', downloadingFiles: new Set(),
    priority: 'normal',   // 'high' | 'normal' | 'low'  —— 新增
})
```

`getAllProgress`（:163-194）输出每项追加 `priority: data.priority` 和 `magnetUri: torrent.magnetURI`（后者也供 B-7 收藏用）。新增方法：

```js
setPriority(torrentId, priority) {
    const data = this.torrents.get(torrentId)
    if (data && ['high', 'normal', 'low'].includes(priority)) {
        data.priority = priority
        return true
    }
    return false
}

// 批量操作（容错：单条失败不影响其余）
pauseMany(ids)  { return ids.map(id => ({ id, ok: this.pause(id) })) }
resumeMany(ids) { return ids.map(id => ({ id, ok: this.resume(id) })) }
removeMany(ids, deleteFiles) { return ids.map(id => ({ id, ok: this.remove(id, deleteFiles) })) }
```

> 排序建议放**前端**（数据每秒轮询刷新，后端排序无意义且会让卡片每秒抖动重排）。后端只负责存 priority 并原样输出；排序在 Hook/页面层算。

#### C-2. IPC + preload + 适配层

- `main.mjs` 新增 handler：`SET_TORRENT_PRIORITY`、`PAUSE_MANY`、`RESUME_MANY`、`REMOVE_MANY`（仿 :144-157 单条版）。
- `preload.cjs:9-11` 后追加对应 invoke。
- `api/index.js`（仿 :76-95）追加 `setTorrentPriority(id, p)` / `pauseMany(ids)` / `resumeMany(ids)` / `removeMany(ids, deleteFiles)`；mock 端 mockApi.mjs（仿 :417-450）补 Express 路由。

#### C-3. Hook（`src/hooks/useTorrent.js`）

新增方法包裹（仿 :47-77）：`setPriority`、`pauseMany`、`resumeMany`、`removeMany`。`torrents` 数组保持原样返回，**排序在页面层做**（保持 Hook 纯粹）。

#### C-4. 页面（`src/pages/DownloadPage.jsx`）

新增三块 UI（都加在标题区 `:94-101` 下方的工具条里）：

1. **排序选择器**：`<select>` 选「优先级 / 添加时间 / 进度 / 名称」，state `sortBy`。`activeTorrents`（现 :57-62 filter）后接 `.sort()`：

```js
const PRIORITY_RANK = { high: 0, normal: 1, low: 2 }
const sorted = [...activeTorrents].sort((a, b) => {
    if (sortBy === 'priority') return PRIORITY_RANK[a.priority || 'normal'] - PRIORITY_RANK[b.priority || 'normal']
    if (sortBy === 'addedAt')  return (b.addedAt || 0) - (a.addedAt || 0)
    if (sortBy === 'progress') return (b.progress || 0) - (a.progress || 0)
    if (sortBy === 'name')     return (a.name || '').localeCompare(b.name || '')
    return 0
})
```

`map` 改成遍历 `sorted`（替换 :107 的 `activeTorrents.map`）。

2. **多选 + 批量工具条**：state `selectedIds`（Set）。每个种子卡片头部（`:117` 那行）加一个 checkbox。顶部出现批量条（仅 `selectedIds.size > 0` 时）：「已选 N 项 [批量暂停][批量恢复][批量删除][全选/取消]」，分别调 `pauseMany([...selectedIds])` 等。批量删除走二次确认（复用现有 confirmDelete 模式 :231-263，改成对选中集合确认）。

3. **优先级选择**：每个种子卡片操作区（`:176-211`）加一个小 `<select>` 或三档按钮（⬆高/普通/⬇低），onChange 调 `setPriority(torrent.infoHash, value)`。高优先级卡片左侧加一条醒目色条/角标（视觉区分）。

> ⚠️ 轮询重渲染与多选冲突：`useTorrent` 每秒 setState 全量替换 torrents（useTorrent.js:13-16）。`selectedIds` 用 infoHash（稳定主键）存，不受每秒刷新影响，**不要用数组下标**。同理 `sortBy`/`sort` 每秒重算无副作用（纯函数）。

---

## 四、为未来留的扩展口（呼应「扩展性之上·为未来留设计·解决根本」）

1. **收藏 `tags: []` 字段先落库**：本 Stage 只存不做筛选 UI，但数据结构、`updateFavorite(magnetUri, { tags })` 接口已就位。未来加「按标签分类/侧边栏标签树/智能合集」时，零迁移成本，老收藏项自动兼容（默认空数组）。
2. **下载 `priority` 字段是带宽调度的地基**：当前仅排序+视觉，但字段持久化后，未来可在 torrentManager 做「按优先级分配 `torrent.critical()` / 限速 / 自动暂停 low」——这是 WebTorrent 层能力，字段先备好，不用回头改数据模型。
3. **批量操作 API 返回逐条 `{id, ok}` 结果**（C-1），而非单个布尔。未来 UI 想做「批量操作结果汇总 toast（3 成功 1 失败）」时数据现成。
4. **重解析复用 `useParse.addMagnet`**：它已支持数组入参（useParse.jsx:34），所以「收藏夹批量重解析」「历史多选重解析」未来只需把多条磁链组数组传入，一行接通。
5. **收藏/历史/队列统一走 electron-store + 适配层 + Provider 三段式**：与 Stage 1 的「共享配置模块、根除双后端漂移」同构。新数据域照这个范式扩，未来加「观看进度续播记录」「评分」等新维度都有现成模板。
6. **侧边栏 navItems 数组驱动**（Sidebar.jsx:12-18）：加页只改数组，未来功能页继续按此扩展，不碰渲染逻辑。

---

## 五、边界情况与风险（容易踩的坑、需实测验证的点）

1. **下载页种子缺 magnetUri → 无法收藏**：`getAllProgress`/`getProgress`（torrentManager.mjs:167-191/202-224）当前输出无 `magnetUri`。必须补 `magnetURI` 字段，否则下载页星标 `toggleFavorite` 拿不到主键。**实测必查**。
2. **收藏态多页不同步**：若 `useFavorites` 不走 Provider 而各页独立实例化，A 页收藏后 B 页星标不亮。必须用 `FavoritesProvider` 全局单态（B-4 注）。实测：解析页收藏→切历史页看星标是否同步亮。
3. **重解析去重撞车**：`useParse.addMagnet` 用 `parsingRef`（useParse.jsx:37）过滤「正在解析」的链接；若该磁链已在解析队列里，重解析点了**无反应是正常的**（已在解析）。但用户会困惑「点了没动静」——建议重解析后 `navigate('/')` 跳过去让用户看到卡片（哪怕是已有的），避免「点了像没反应」。
4. **历史 status 恒为「仅解析」**（A-2）：若不做 A-2，重解析功能仍可用，但历史标签不准。这是既有 bug，标注清楚是否本 Stage 修。
5. **electron-store 写入并发**：`favorites`/`history` 都是「读全量→改→写全量」（main.mjs:402-406 模式）。快速连点收藏/取消可能读到旧值覆盖。单机自用低频场景风险小，但批量重解析时若并发写需留意。Hook 层用「await 后端返回的新数组」覆盖 state（B-4 各方法都 `setFavorites(next)`），以后端为准，可缓解。
6. **批量删除「删文件」误触**：批量删除如果带 `deleteFiles=true` 会一次删一堆缓存文件，不可逆。二次确认必须明确区分「仅删任务 / 删任务和文件」（复用 DownloadPage :242-253 的双按钮模式），别给批量留一键删文件的快捷路径。
7. **mock 端遗漏 → 浏览器调试白屏**：收藏/队列新接口若只补 Electron 没补 mock（mockApi.mjs），`npm run dev` 浏览器模式调用会 404/报错。两套必须同步补齐（第二节 2.4）。
8. **排序导致 framer-motion 重排闪动**：DownloadPage 卡片 `key={torrent.infoHash}`（:109，稳定 key，好），切换 sortBy 时 framer-motion 会做 reorder 动画，正常；但若误用 index 当 key 会乱跳。确认 key 仍是 infoHash。
9. **图标依赖**：`HiOutlineStar`/`HiOutlineClipboardCopy` 需确认 `react-icons/hi`（v1 Heroicons）有导出。若某图标在用的版本缺失，换 `HiStar`/`HiOutlineDocumentDuplicate` 等同义图标。实测 import 不报错即可。

---

## 六、验收标准（含用 web-fetcher 调 Electron 的具体验证步骤）

> 统一前置：`StartApp.bat` 启动 Electron 生产这套（main.mjs + torrentManager + streamServer），用 web-fetcher 的 `desktop_*` 系列连 Electron 窗口截图核验。流程：`desktop_launch` 启 exe →（必要时）`desktop_connect_cdp` 连 CDP → `desktop_list_windows`/`desktop_register_window` 认窗口 → `desktop_screenshot` 截图 + `desktop_inspect` 查结构 + `desktop_interact` 模拟点击。

**子功能 A（重解析）验收**
- [ ] 历史页操作区出现「重解析 / 复制 / 收藏 / 删除」四个按钮，图标语义正确（`desktop_screenshot` 截历史页核验）。
- [ ] `desktop_interact` 点某条历史的「重解析」→ 自动跳到解析页 → 该磁链卡片出现「解析中/解析完成」（截图核验跳转 + 卡片）。
- [ ] 点「复制」→ 剪贴板拿到磁链（可在解析页输入框粘贴验证），且有视觉反馈。
- [ ] （若做 A-2）历史标签随真实状态变化，不再恒为「仅解析」。

**子功能 B（收藏夹）验收**
- [ ] 侧边栏出现 ⭐「收藏」入口（截图核验，且浅色壁纸下文字可见——呼应 Stage 6 可见性修复，未选中态别用 text-gray-600 浅色）。
- [ ] 解析页/历史页点星标 → 切到收藏页能看到该条（`desktop_interact` 点星标 → 切页截图）。
- [ ] **持久化**：收藏后完全关闭 Electron（`desktop_close`）→ 重新 `desktop_launch` → 收藏页条目仍在（验证 electron-store 落盘）。
- [ ] 取消收藏 → 收藏页消失，且原页面星标变回空心（验证全局态同步）。
- [ ] 编辑某条收藏备注 → 关开 App 后备注仍在。
- [ ] 收藏页点「重解析」走通（同 A 的跳转链路）。

**子功能 C（队列管理）验收**
- [ ] 下载页出现排序选择器，切「优先级/添加时间/进度/名称」卡片顺序对应变化（需至少 2-3 个种子，截图对比顺序）。
- [ ] 给某种子设「高优先级」→ 选优先级排序时它排到最前 + 有视觉标记（截图核验角标/色条）。
- [ ] 多选 2 个种子 → 批量暂停 → 两者状态都变暂停（截图核验暂停图标）；批量恢复同理。
- [ ] 批量删除走二次确认，「仅删任务 / 删任务和文件」两选项都在，点「仅删任务」后任务消失、缓存文件仍在（去缓存目录核验）。
- [ ] 高频轮询下多选不丢（选中后等几秒让轮询刷新，选中态仍保留 → 验证用 infoHash 而非下标）。

**双后端一致性**
- [ ] `npm run dev` 浏览器调试模式（mock:3001）下，收藏/队列接口不 404、页面不白屏（控制台无报错）。

**回归**
- [ ] 原有解析/下载/历史/壁纸/存储功能不受影响（各页 `desktop_screenshot` 扫一遍无破样）。

---

## 七、涉及文件清单（改动/新增）

**改动**
- `electron/main.mjs` — Store defaults 加 `favorites`；新增收藏夹 IPC（GET/ADD/REMOVE/UPDATE_FAVORITE）、队列 IPC（SET_TORRENT_PRIORITY/PAUSE_MANY/RESUME_MANY/REMOVE_MANY）；（A-2）addToHistory 补 torrentId/status + UPDATE_HISTORY_STATUS。
- `electron/preload.cjs` — 暴露上述收藏夹 + 队列 invoke。
- `electron/torrentManager.mjs` — entry 加 `priority`；`getAllProgress`/`getProgress` 输出补 `priority` + `magnetUri`；新增 `setPriority`/`pauseMany`/`resumeMany`/`removeMany`。
- `src/api/index.js` — 适配层新增收藏夹 4 接口 + 队列 4 接口。
- `src/pages/HistoryPage.jsx` — 重解析按钮名副其实、拆复制按钮、加收藏星标、引 useParse + useNavigate。
- `src/pages/DownloadPage.jsx` — 排序选择器、多选 + 批量工具条、每卡优先级选择 + 视觉标记、收藏星标。
- `src/hooks/useTorrent.js` — 新增 `setPriority`/`pauseMany`/`resumeMany`/`removeMany` 包裹方法。
- `src/App.jsx` — 加 `/favorites` 路由、用 `FavoritesProvider` 包裹。
- `src/components/Sidebar.jsx` — navItems 加「收藏」项 + 引入 HiOutlineStar。
- `server/mockApi.mjs` — store 加 `favorites`；补收藏夹 4 路由 + 队列批量/优先级路由（保持双后端一致）。

**新增**
- `src/hooks/useFavorites.js`（或 `useFavorites.jsx`，若做 Context Provider 则用 .jsx 仿 useParse.jsx）— 收藏夹 Hook + FavoritesProvider。
- `src/pages/FavoritesPage.jsx` — 收藏夹页面（仿 HistoryPage 骨架）。

> 落地节奏建议：A（仅改 HistoryPage，最快见效）独立提交 → B（纵向一条链路，全套打通）→ C（最重，后端+前端联动）。每个子功能完成后单独用 web-fetcher 截 Electron 核验，再进下一个。
