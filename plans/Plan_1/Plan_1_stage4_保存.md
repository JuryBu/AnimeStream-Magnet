# Plan_1 · Stage 4 · 临时下载 / 永久保存 全链路打通

> 灵魂理念回顾：本工具是「观看优先于下载」——先在线瞄一眼是不是想要的，**确定了再决定怎么留下来**。Stage 4 就是把「决定留下来」这一步做扎实：边下边播缓存的临时文件能可靠地永久落盘，且单/多文件种子都不出错。

---

## 一、目标（这个 Stage 做完达到什么可见效果）

做完后，在「解析」页每个文件条目上，用户能看到并使用两组明确语义的操作，每个都有「进行中 / 成功 / 失败」的可见反馈：

1. **临时下载（边下边播到缓存）**：点一下让 WebTorrent 把该文件下进缓存目录（`%TEMP%/AnimeStream-Cache`），用于先在本地缓存里凑齐数据、加速播放预览。语义 = 现有 `downloadFile`（只做 `file.select()`，不挪文件）。按钮显示下载进度百分比。
2. **永久保存（拷到下载目录）**：点一下把已下完的文件从缓存目录**拷贝**到用户设定的下载目录（默认 `下载/AnimeStream`）。语义 = 现有 `saveFile`（`fs.copyFileSync`）。若文件尚未下完，按钮置灰或提示「需先下完」。保存成功后给出「已保存 ✓」并可一键「在文件夹中显示」（复用已有 `SHOW_IN_FOLDER`）。

可见效果验收基线（用 web-fetcher 连 Electron 实测，详见第六节）：
- 拿一个**单文件**磁链 + 一个**多文件**磁链，分别走「临时下载 → 等下完 → 永久保存」，两种都能在下载目录里看到**完整、字节数正确、可正常播放**的文件，不再出现「保存报 ENOENT 找不到源文件」或「保存出来的文件损坏/0 字节」。
- 保存按钮的三态反馈在 UI 上肉眼可见（loading 转圈 → 绿色 ✓ / 红色 ✗）。

**这个 Stage 的最大价值，是根除现有 `saveFile` 的源路径错位 bug**——经逐行核实 webtorrent 源码，现有路径拼法对多文件种子必然失败（见第二节铁证）。

---

## 二、背景与依据（现状代码定位 + 为什么这么改 + 根因）

### 2.1 现有「临时下载 / 永久保存」语义映射（已读代码核实）

| 概念 | Electron 实现 | mock 实现 | 前端调用 |
|---|---|---|---|
| **临时下载**（边下边播到缓存） | `torrentManager.mjs:119 downloadFile()` → `file.select()` + 标记 `downloadingFiles` + `status='downloading'`，**不挪文件** | `mockApi.mjs:292 POST /api/download/:id/:idx` → 同样 `file.select()` | `api/index.js:99 downloadFile()` → IPC `DOWNLOAD_FILE` / HTTP |
| **永久保存**（拷到下载目录） | `torrentManager.mjs:136 saveFile()` → 校验 `file.progress<1` 后 `fs.copyFileSync(srcPath, destPath)` | `mockApi.mjs:322 POST /api/save/:id/:idx` → 同逻辑 | `api/index.js:106 saveFile()` → IPC `SAVE_FILE` / HTTP |

IPC 链路已通：`preload.cjs:12-13` 暴露 `downloadFile`/`saveFile`，`main.mjs:160/165` 注册 `DOWNLOAD_FILE`/`SAVE_FILE` handler 转发给 `torrentManager`。所以**后端管道是齐的，缺的是①路径正确性 ②前端按钮与反馈**。

### 2.2 根因 1（致命）：saveFile 源路径拼错，多文件种子必失败

`torrentManager.mjs:149`：
```js
const srcPath = path.join(CACHE_DIR, torrent.name, file.path)
```
`mockApi.mjs:345` 同样写法。这个拼法**错了**。我逐行读了 webtorrent 2.8.5 + fs-chunk-store 5.0.0 的真实落盘逻辑，铁证如下：

- `node_modules/webtorrent/lib/torrent.js:128` `this.path = opts.path`（= 我们传的 `CACHE_DIR`）。
- `torrent.js:129` `this.addUID = opts.addUID || false` —— **我们 `client.add` 没传 `addUID`，所以恒为 `false`**。
- `torrent.js:588-601` 用默认 `FSChunkStore`（`torrent.js:100` `FALLBACK_STORE = FSChunkStore`）建 store，传入 `path: this.path`、`name: this.name + ' - ' + infoHash.slice(0,8)`、`addUID: false`、`files: this.files`。
- `node_modules/fs-chunk-store/index.js:46-49` 是最终落盘路径的唯一真相：
  ```js
  if (this.path) {
    newPath = this.addUID
      ? resolve(join(this.path, this.name, newPath))   // addUID=true 才加 name 子目录
      : resolve(join(this.path, newPath))               // ← 我们走这条
  }
  newPath = join(newPath, filename)
  ```
  其中 `newPath = dirname(file.path)`、`filename = basename(file.path)`。

**结论：因为 `addUID=false`，store 的 `name`（含 `torrent.name`）根本不进路径。真实落盘绝对路径恒等于：**
```
path.join(CACHE_DIR, file.path)
```

而 `file.path`（`webtorrent/lib/file.js:17 this.path = file.path`，源自种子元数据）的取值规律：
- **多文件种子**：`file.path = "<torrent.name>/<子目录>/<文件名>"`（**已含顶层 torrent.name 目录**）。
- **单文件种子**：`file.path = "<文件名>"`（**不含任何目录**）。

把现有错误拼法代进去对照：
- 多文件：`join(CACHE_DIR, torrent.name, "<torrent.name>/.../x.mp4")` → **`CACHE_DIR/torrent.name/torrent.name/.../x.mp4`，多了一层 `torrent.name`，文件不存在 → copyFileSync 抛 ENOENT，保存失败。**
- 单文件：`join(CACHE_DIR, torrent.name, "x.mp4")` → `CACHE_DIR/torrent.name/x.mp4`，但真实是 `CACHE_DIR/x.mp4`，**也错，多了一层 `torrent.name` 目录**。

这正解释了为什么 `streamServer mock`（mockApi.mjs:747-752）要列 4 个候选路径挨个 `fs.existsSync` 试探——因为作者也没搞清真实路径，只能枚举。其中**第一个候选 `path.join(CACHE_DIR, file.path)` 才是恒对的那个**。Stage 4 的任务就是把试探收敛成这条确定逻辑，并修正 saveFile。

> 补充铁证：`torrent.js:696` webtorrent 自己读文件 modtime 时用的就是 `path.join(this.path, file.path)`（addUID=false 分支），与上面推导完全一致，可作交叉验证。

### 2.3 根因 2：前端「永久保存」按钮根本不存在

`FileList.jsx:44` 组件签名 `FileList({ files, onPlayVideo, onDownload, torrentId })` —— **只有 `onDownload`（临时下载）和 `onPlayVideo`，没有任何 `onSave`/永久保存入口**。`ParsePage.jsx:203-208` 调用 FileList 时也只传了 `onDownload`/`onPlayVideo`。所以 `saveFile` 这套后端能力**前端完全调不到**，永久保存功能形同虚设。

而且现有「下载按钮」(`FileList.jsx:85-93`) 的反馈也很弱：`ParsePage.jsx:43 handleDownload` 虽然写了 `downloadingStatus` 状态机（downloading/done/error），但 **FileList 根本没接收 `downloadingStatus`**，按钮 UI 不随状态变化，用户点完毫无反馈。

### 2.4 根因 3：skipVerify=true 对保存完整性的隐患

`torrentManager.mjs:67` `client.add(magnetUri, { path: CACHE_DIR, skipVerify: true })`。mock 那边 `mockApi.mjs:163` 反而是 `skipVerify: false` 并注释「确保文件正确写入磁盘」。

`skipVerify` 的含义是：跳过对**已存在磁盘数据**的哈希校验。对**全新解析**的种子（缓存目录是空的），skipVerify 不影响新下载数据的写入与逐 piece 校验，新下的数据仍会按 piece hash 校验后落盘——所以单纯解析+下载，skipVerify=true 一般不致损坏。**真正的风险在「复用旧缓存」场景**：若缓存目录残留了上次的半成品文件，skipVerify=true 会让 webtorrent **信任这些旧字节而不重新校验**，可能把损坏/过期数据当成已完成，于是 `file.progress` 报到 1 但内容是坏的，永久保存就拷出一个坏文件。Stage 4 要把这点评估清楚并给出收敛决策（见第三节步骤 4）。

### 2.5 其它已核实的关联现状
- `main.mjs:12` 默认下载目录 = `app.getPath('downloads')/AnimeStream`，`saveFile` 用 `this.store.get('downloadPath')`（torrentManager.mjs:148）取，链路正确。
- `SHOW_IN_FOLDER` 已在 `main.mjs:395` + `preload.cjs:43` + `api/index.js:299` 全链路就绪，永久保存成功后可直接复用，不用新增 IPC。
- `getProgress`（torrentManager.mjs:183-190）已逐文件返回 `progress` 和 `downloading`，前端按钮判断「能否保存（progress===1）」「是否在下」有现成数据源，配合 `useTorrent` 每秒轮询即可驱动按钮态。

---

## 三、详细方案（分步骤，含具体文件:行 + 改法 + 代码草案）

> 总原则：**先把后端真实路径校准成单一确定逻辑（根除试探），再把前端两个按钮 + 三态反馈补齐，最后做单/多文件实测校准**。后端路径逻辑要做成共享工具，Electron 与 mock 共用，杜绝参数漂移（呼应 Stage 1「抽共享模块」的总方针）。

### 步骤 0：新增共享「缓存路径解析」工具模块（根除路径试探与漂移）

新建 `electron/torrentPaths.mjs`（与 Stage 1 规划的共享 config 模块同目录、同复用思路）：

```js
// electron/torrentPaths.mjs
import path from 'path'
import fs from 'fs'

/**
 * 计算某个种子文件在缓存目录中的真实绝对落盘路径。
 *
 * 依据（webtorrent 2.8.5 + fs-chunk-store 5.0.0，addUID=false）：
 *   真实路径 === path.join(cacheDir, file.path)
 *   - 多文件种子：file.path 已含顶层 torrent.name 目录
 *   - 单文件种子：file.path 即文件名
 * 详见 Plan_1_stage4_保存.md 第二节根因 1 的源码追踪。
 *
 * @param {string} cacheDir  解析时传给 client.add 的 path（CACHE_DIR）
 * @param {object} file      torrent.files[i]，需有 .path
 * @returns {string} 绝对路径
 */
export function resolveCacheFilePath(cacheDir, file) {
    // 关键：不要再拼 torrent.name，file.path 自带目录层级
    return path.join(cacheDir, file.path)
}

/**
 * 判断该文件是否已完整落盘（用于保存前校验，比 file.progress 更可信）。
 * 容忍 1% 误差以兼容尾块对齐，但要求文件存在且大小达标。
 */
export function isCacheFileComplete(cacheDir, file) {
    const p = resolveCacheFilePath(cacheDir, file)
    try {
        if (!fs.existsSync(p)) return false
        const stat = fs.statSync(p)
        return stat.size >= file.length * 0.999
    } catch {
        return false
    }
}
```

> 为什么独立成模块：Electron 的 `saveFile`、mock 的 `/api/save`、以及两套 `streamServer` 的「磁盘文件直读」都需要这条路径逻辑。集中一处后，未来若开启 `addUID`、或换 store，只改这一个文件。

### 步骤 1：校准 Electron `saveFile` 的源路径 + 强化校验

改 `torrentManager.mjs`。顶部新增 import：
```js
import { resolveCacheFilePath, isCacheFileComplete } from './torrentPaths.mjs'
```
把 `saveFile`（:136-160）改成：
```js
async saveFile(torrentId, fileIndex) {
    const data = this.torrents.get(torrentId)
    if (!data) return { success: false, error: '种子不存在' }

    const torrent = data.torrent
    const idx = parseInt(fileIndex)
    const file = torrent.files[idx]
    if (!file) return { success: false, error: '文件不存在' }

    // 用「磁盘真实大小」判断完整性，比 file.progress 更可靠
    // （progress 受 skipVerify 影响可能虚高，见根因 3）
    if (!isCacheFileComplete(CACHE_DIR, file)) {
        const pct = Math.round((file.progress || 0) * 100)
        return { success: false, error: `文件未下载完成 (${pct}%)，请先临时下载至 100%` }
    }

    const downloadPath = this.store.get('downloadPath')
    const srcPath = resolveCacheFilePath(CACHE_DIR, file)   // ← 修正核心
    const destPath = path.join(downloadPath, file.name)     // 落盘到下载目录用扁平 file.name

    try {
        ensureDir(path.dirname(destPath))
        // 目标已存在且大小一致则视为已保存，避免重复拷贝大文件
        if (fs.existsSync(destPath) && fs.statSync(destPath).size === file.length) {
            return { success: true, savedPath: destPath, alreadyExists: true }
        }
        await fs.promises.copyFile(srcPath, destPath)       // 改异步，避免大文件阻塞主进程
        // 拷后复核大小，防半拷
        const copied = fs.statSync(destPath).size
        if (copied !== file.length) {
            return { success: false, error: `保存校验失败：期望 ${file.length} 字节，实得 ${copied}` }
        }
        console.log(`💾 已保存: ${destPath}`)
        return { success: true, savedPath: destPath }
    } catch (error) {
        return { success: false, error: error.message }
    }
}
```
要点：① 源路径换成 `resolveCacheFilePath`（= `join(CACHE_DIR, file.path)`）；② 完整性判断改用磁盘真实大小 `isCacheFileComplete`，绕开 skipVerify 导致的 progress 虚高；③ `copyFileSync` → `fs.promises.copyFile` 异步，避免拷大视频时卡死整个 Electron 主进程（UI 冻结）；④ 拷后复核字节数，杜绝「保存出半个文件」。

> `destPath` 仍用 `file.name`（不含目录）保持下载目录扁平。多文件种子若想保留子目录结构是后续可扩展项，记入「待复核/小本本」，本 Stage 先保证「能正确存出单个文件」。

### 步骤 2：同步校准 mock 的 `/api/save` 与两套 streamServer 的磁盘直读路径

为保持双后端一致（决策：以 Electron 为标准，但 mock 调试时行为须一致，否则调试结论不可信）：
- `mockApi.mjs:345` 的 `srcPath` 同样改用共享逻辑：`const srcPath = resolveCacheFilePath(CACHE_DIR, file)`（mock 顶部 import 同一模块；注意 mock 是 Express+ESM，import 路径写 `../electron/torrentPaths.mjs`）。`mockApi.mjs:338` 的 `file.progress<1` 判断也换成 `isCacheFileComplete`。
- `mockApi.mjs:747-752` 的 4 候选 `possiblePaths` 试探，收敛为单条：
  ```js
  const diskFilePath = resolveCacheFilePath(CACHE_DIR, file)
  const diskFileAvailable = isCacheFileComplete(CACHE_DIR, file)
  ```
  删掉 763-777 的 for 循环试探。这样 mock 调试时的磁盘命中行为与 Electron 完全一致。
- `electron/streamServer.mjs`：当前 Electron 流服务（:142/157）是直接 `file.createReadStream()` 走 WebTorrent，**没有磁盘直读分支**。Stage 4 不在此引入磁盘直读（避免和 Stage 别的流媒体改动冲突），仅在 `torrentPaths.mjs` 注释里标注「未来 streamServer 接磁盘直读时复用本模块」。此条只记规划，不改 streamServer 代码，避免越界。

### 步骤 3：前端 FileList 补「永久保存」按钮 + 三态反馈

改 `src/components/FileList.jsx`：
1. 顶部 react-icons 增 `HiOutlineSave`、`HiOutlineCheck`、`HiOutlineExclamation`（hi 套件有 `HiOutlineSave`；用于保存/成功/失败图标）。
2. 组件签名（:44）扩展为：
   ```js
   function FileList({ files, onPlayVideo, onDownload, onSave, torrentId, downloadStatus = {}, saveStatus = {} })
   ```
   其中 `downloadStatus`/`saveStatus` 形如 `{ [`${torrentId}-${index}`]: 'idle'|'pending'|'done'|'error' }`，由 ParsePage 透传。
3. 在每个文件行（:84 现有下载按钮处）替换/扩展为两枚按钮，按状态渲染：
   ```jsx
   const key = `${torrentId}-${file.index ?? index}`
   const dState = downloadStatus[key] || 'idle'
   const sState = saveStatus[key] || 'idle'
   const canSave = file.progress === 1  // 由轮询进度驱动；后端会二次校验真实大小

   {/* 临时下载（边下边播到缓存） */}
   {onDownload && (
     <button
       onClick={() => onDownload(torrentId, file.index ?? index)}
       disabled={dState === 'pending'}
       className="p-2 rounded-lg bg-green-400/80 hover:bg-green-400 text-white ..."
       title="临时下载到缓存（用于边下边播预览）"
     >
       {dState === 'pending' ? <Spinner/>
        : dState === 'done' ? <HiOutlineCheck className="w-5 h-5"/>
        : dState === 'error' ? <HiOutlineExclamation className="w-5 h-5"/>
        : <HiOutlineDownload className="w-5 h-5"/>}
     </button>
   )}

   {/* 永久保存（拷到下载目录） */}
   {onSave && (
     <button
       onClick={() => onSave(torrentId, file.index ?? index)}
       disabled={!canSave || sState === 'pending'}
       className={`p-2 rounded-lg text-white ... ${canSave ? 'bg-pink-500/80 hover:bg-pink-500' : 'bg-gray-400/50 cursor-not-allowed'}`}
       title={canSave ? '永久保存到下载目录' : '需先临时下载至 100% 才能永久保存'}
     >
       {sState === 'pending' ? <Spinner/>
        : sState === 'done' ? <HiOutlineCheck className="w-5 h-5"/>
        : sState === 'error' ? <HiOutlineExclamation className="w-5 h-5"/>
        : <HiOutlineSave className="w-5 h-5"/>}
     </button>
   )}
   ```
   `<Spinner/>` 复用 ParsePage:99 那段 `border-2 ... animate-spin` 转圈。
4. 把按钮的 `opacity-0 group-hover:opacity-100` 行为保留给「次要操作」，但**保存成功的 ✓ 态应常显**（不要 hover 才出现），让用户一眼确认存好了——给成功态加 `opacity-100`。

> 文案明确区分语义，避免用户混淆：临时下载 tooltip 写「临时下载到缓存（用于边下边播预览）」，永久保存写「永久保存到下载目录」。这直接呼应「观看优先」理念——临时是为了看，永久才是为了留。

### 步骤 4：ParsePage 接线 onSave + 完善两套状态机 + 成功后「在文件夹显示」

改 `src/pages/ParsePage.jsx`：
1. `downloadingStatus`（:25）拆成两个：`const [downloadStatus, setDownloadStatus] = useState({})` 和 `const [saveStatus, setSaveStatus] = useState({})`。
2. 重写 `handleDownload`（:43），让它真正驱动按钮态（现有版本写了状态但 FileList 没用上）：
   ```js
   const handleDownload = async (torrentId, fileIndex) => {
     const key = `${torrentId}-${fileIndex}`
     setDownloadStatus(p => ({ ...p, [key]: 'pending' }))
     try {
       const r = await api.downloadFile(torrentId, fileIndex)
       setDownloadStatus(p => ({ ...p, [key]: r?.success === false ? 'error' : 'done' }))
     } catch (e) {
       setDownloadStatus(p => ({ ...p, [key]: 'error' }))
     }
   }
   ```
   注意：后端 `downloadFile` 返回 `{success:true/false}`（torrentManager.mjs:121-132），不是抛异常，所以要判 `r.success`——这是项目里反复踩的「软失败被当成功」坑（同 useParse.jsx:49 的老问题），此处一并防住。
3. 新增 `handleSave`：
   ```js
   const handleSave = async (torrentId, fileIndex) => {
     const key = `${torrentId}-${fileIndex}`
     setSaveStatus(p => ({ ...p, [key]: 'pending' }))
     try {
       const r = await api.saveFile(torrentId, fileIndex)
       if (r?.success) {
         setSaveStatus(p => ({ ...p, [key]: 'done' }))
         // 可选：成功后弹出「在文件夹中显示」入口，或直接调用
         // await api.showInFolder(r.savedPath)
       } else {
         setSaveStatus(p => ({ ...p, [key]: 'error' }))
         setError(r?.error || '保存失败')   // 复用页面已有错误条（:148）
       }
     } catch (e) {
       setSaveStatus(p => ({ ...p, [key]: 'error' }))
       setError(e.message)
     }
   }
   ```
   `setError` 需从 useParse 解构出来（当前 useParse 没暴露 setError，只暴露 `error`/`clearError`；本 Stage 在 useParse.jsx value 里补暴露 `setError`，或在 ParsePage 内置一个本地 saveError 状态——倾向后者，避免污染解析错误流）。**决策：ParsePage 内置 `saveError` 本地态，单独一行红字提示，不与解析错误混用。**
4. FileList 调用处（:203）补传：
   ```jsx
   <FileList
     files={torrent.files}
     onPlayVideo={handlePlayVideo}
     onDownload={handleDownload}
     onSave={handleSave}
     torrentId={torrent.torrentId}
     downloadStatus={downloadStatus}
     saveStatus={saveStatus}
   />
   ```
5. `file.progress` 哪来：解析返回的 files（main.mjs:121-127）**不含 progress 字段**！需要让 ParsePage 的种子卡片在展示时合并实时进度。最小改法：本 Stage 让 `canSave` 的判断**先依赖一次 `getTorrentProgress` 轮询补全**，或在 FileList 里对「无 progress 字段」的文件默认 `canSave=false` 并提示「先点临时下载」。**决策：本 Stage 在 ParsePage 内对已解析种子启动轻量进度合并**——复用 `api.getTorrentProgress(torrentId)` 每 1.5s 拉一次，把 `files[].progress` 合并进展示数据，驱动 `canSave`。这样保存按钮的可用态会随下载进度自动点亮。（与 useTorrent 的全量轮询独立，只在解析页有已下载文件时才轮询，避免浪费。）

### 步骤 5：评估并收敛 skipVerify 决策

- **决策**：保持 Electron `client.add` 的 `skipVerify: true`（torrentManager.mjs:67）**不变**，理由：对全新解析的种子，skipVerify 仅影响「对旧磁盘数据的复校」，新下载数据仍逐 piece 按 hash 校验落盘，性能更好且不损完整性。
- **配套护栏**（关键）：永久保存的完整性**不再信任 `file.progress`**，而是用步骤 1 的 `isCacheFileComplete`（磁盘真实大小 ≥ 99.9%）+ 拷后字节复核双保险。这样即便 skipVerify 让 progress 在「复用脏缓存」场景虚高，保存这关也能用真实文件大小兜住，至少不会拷出明显残缺的文件。
- 在文档「待复核/小本本」记一条：未来若要对「复用旧缓存」做强校验，可考虑保存前对目标文件做一次抽样哈希比对，或解析时对脏缓存目录先清理。本 Stage 不实现，避免过度设计。

---

## 四、为未来留的扩展口（呼应「扩展性之上·为未来留设计」）

1. **`torrentPaths.mjs` 共享模块**：把「缓存真实路径」这条易错逻辑收成单一真相源，未来无论开启 `addUID`、更换 chunk store、还是给 streamServer 接磁盘直读，都只改这一处。这正是 Stage 1「抽共享模块根除参数漂移」方针的延续。
2. **保存状态机结构 `saveStatus[key]`**：用 `torrentId-fileIndex` 复合键设计，天然支持「多文件批量保存」「保存队列」未来扩展——只需新增一个遍历所有 file 调 handleSave 的「全部保存」按钮即可，数据结构不用改。
3. **`alreadyExists` / 拷后复核返回字段**：saveFile 返回里预留了 `alreadyExists`、`savedPath`，未来可做「保存历史」「去重提示」「保存后自动加入下载页/历史记录」而不用改签名。
4. **临时 vs 永久的语义分层**：把「下到缓存（为了看）」和「拷到下载目录（为了留）」在按钮、tooltip、状态机层面彻底分开，为未来「自动清理缓存但保留已永久保存项」「缓存配额管理」打基础（StoragePage 已有缓存/下载目录区分，可对接）。
5. **进度合并轮询**：ParsePage 的轻量进度合并逻辑可抽成 hook（如 `useTorrentFileProgress`），未来 DownloadPage、HistoryPage 复用，统一「文件级进度」数据源。

---

## 五、边界情况与风险（容易踩的坑、需实测验证的点）

1. **【必测】单文件 vs 多文件种子的 `file.path` 形态**：本方案路径逻辑基于「单文件 file.path=文件名、多文件 file.path 含 torrent.name 目录」的源码推断。**必须用真实磁链各跑一次，打印 `file.path` / 真实落盘路径 / `resolveCacheFilePath` 三者比对**，确认完全一致再收工。这是 Stage 4 的命门，不能只靠推断。
2. **Windows 路径分隔符 & 非法字符**：fs-chunk-store:49 对 `filename` 做了 `RESERVED_FILENAME_REGEX` 替换（去掉 Windows 保留字符）。意味着**磁盘上的真实文件名可能与 `file.name` 不完全一致**（若原名含 `:?*` 等）。`resolveCacheFilePath` 用的是 `file.path`（webtorrent 的原始 path），而 store 落盘时对 basename 做了清洗——若种子文件名含非法字符，可能出现「`file.path` 指向的名字」与「磁盘实际清洗后的名字」不一致 → ENOENT。**需用一个文件名含特殊字符的种子实测**，若命中此坑，`resolveCacheFilePath` 也要对 basename 套同款正则清洗（把 fs-chunk-store 的 `RESERVED_FILENAME_REGEX` 一并搬进共享模块）。这条务必实测，记为高风险点。
3. **保存大文件阻塞**：已用 `fs.promises.copyFile` 异步化。但仍要测一个 1GB+ 视频保存时 UI 是否流畅、进度反馈是否正常。
4. **保存未下完文件**：`canSave` 前端拦 + 后端 `isCacheFileComplete` 双拦。测「下到 50% 时点保存」应被拒并给清晰提示，不应拷出半文件。
5. **重复保存 / 目标已存在**：测连点两次保存、或下载目录已有同名文件——应走 `alreadyExists` 短路或正常覆盖，不报错、不损坏。
6. **解析返回无 progress 字段**：main.mjs:121 解析结果 files 不含 progress。若不做步骤 4.5 的进度合并，`canSave` 永远 false，保存按钮永久置灰。**实测时确认进度合并轮询确实点亮了按钮。**
7. **skipVerify 虚高 progress**：构造「脏缓存复用」场景较难，至少要测「正常下完→保存」字节数精确相等。脏缓存强校验留待后续。
8. **mock 与 Electron 一致性**：改完后用 mock（:3001）也跑一遍单/多文件保存，确认两后端行为一致（决策要求）。
9. **CACHE_DIR 常量来源**：`torrentPaths.mjs` 的 `cacheDir` 由调用方传入（Electron 与 mock 各自的 CACHE_DIR 其实是同一个 `os.tmpdir()/AnimeStream-Cache`），不要在共享模块里硬编码，保持注入。

---

## 六、验收标准（含 web-fetcher 调 Electron 的具体验证步骤）

### 6.1 功能验收清单
- [ ] `resolveCacheFilePath` 对单文件 / 多文件种子返回的路径，与磁盘真实落盘路径**逐字符一致**（打印比对）。
- [ ] 单文件种子：临时下载至 100% → 永久保存 → 下载目录出现完整文件，字节数 === `file.length`，能正常播放。
- [ ] 多文件种子：对其中一个视频文件同样走通，**不再 ENOENT**，保存出的文件完整可播。
- [ ] 永久保存按钮在 `progress<100%` 时置灰且 tooltip 提示「需先临时下载至 100%」。
- [ ] 临时下载 / 永久保存按钮三态（pending 转圈 / done 绿 ✓ / error 红 ✗）在 UI 上肉眼可见且正确。
- [ ] 保存失败（如手动删缓存源文件后点保存）能展示明确错误文案，不静默。
- [ ] mock 后端跑同样流程行为一致。

### 6.2 用 web-fetcher 连 Electron 实测步骤

> 工具链：`desktop_launch` 启动 exe → `desktop_connect_cdp` 连 CDP → `desktop_screenshot` 截图 + `desktop_inspect` 查 DOM + `desktop_interact` 点按钮。注意首次渲染/大文件下载耗时，必要时调大 timeout、分步轮询。

1. **启动**：用 `StartApp.bat` 或 `desktop_launch` 起 Electron（确保 Vite :5173 已起 / 或生产包）。`desktop_list_windows` 确认主窗拿到句柄，`desktop_connect_cdp` 接上。
2. **解析**：`desktop_interact` 在磁链输入框填一个**已知多文件**测试磁链（如公开的多文件 Linux ISO 合集种子），点「解析」。`desktop_screenshot` 确认文件列表渲染出多个文件、每行有「临时下载 / 永久保存」两枚按钮，且保存按钮初始置灰。
3. **临时下载**：点某视频/大文件的「临时下载」，截图确认按钮转 pending → 一段时间后变 done（✓）。同时可在 `%TEMP%/AnimeStream-Cache` 用 Bash `ls` 核实文件正在落盘、路径符合 `resolveCacheFilePath` 预期。
4. **等下完**：轮询 `desktop_screenshot`，等进度到 100%、保存按钮由灰变亮（pink）。
5. **永久保存**：点「永久保存」，截图确认转 pending → done（✓）。
6. **核实落盘**：用 Bash 在下载目录（`下载/AnimeStream`）`ls -l` 核对目标文件存在、字节数与种子 `file.length` 一致；可对源/目标做 `cmp` 或大小比对确认未损坏。
7. **重复单文件种子**：换一个**单文件**磁链重跑 2-5，确认单文件路径分支也正确。
8. **负向用例**：① 下到中途点保存 → 截图应见按钮置灰/提示；② 手动删掉缓存源文件再点保存 → 应见红色 ✗ + 错误文案。
9. **回归**：确认「播放预览」（VideoPlayer）、解析多链接、移除种子等老功能未被本次改动破坏。

证据产物：保存改动文件清单、关键 console 路径打印（`file.path` / 真实路径 / 解析路径三者）、各步骤截图、下载目录 `ls -l` 输出、单/多文件各一次完整链路录屏或连续截图。

---

## 七、涉及文件清单（改动 / 新增）

**新增：**
- `electron/torrentPaths.mjs` —— 共享缓存路径解析模块（`resolveCacheFilePath` / `isCacheFileComplete`，含 Windows 非法字符清洗预案）。

**改动（后端）：**
- `electron/torrentManager.mjs` —— `saveFile`（:136-160）改用共享路径 + 磁盘大小校验 + 异步拷贝 + 拷后复核；顶部 import 共享模块。`downloadFile`（:119）语义不变，仅确认返回结构供前端判 success。
- `server/mockApi.mjs` —— `/api/save`（:322-360）srcPath 与完整性判断改用共享逻辑；`/stream`（:747-777）4 候选路径试探收敛为单条。保持与 Electron 一致。

**改动（前端）：**
- `src/components/FileList.jsx` —— 组件签名扩 `onSave`/`downloadStatus`/`saveStatus`；新增永久保存按钮；下载/保存按钮三态反馈渲染（:44 起、:84-104 按钮区）。
- `src/pages/ParsePage.jsx` —— 拆 `downloadStatus`/`saveStatus` 状态机；重写 `handleDownload` 判 success；新增 `handleSave`；FileList 调用处补传 props（:203）；新增已解析种子的轻量文件级进度合并轮询；本地 `saveError` 提示。
- （可选 / 视实现）`src/hooks/useParse.jsx` —— 若选择走 useParse 暴露 setError 方案需改 value（:104-122）；当前决策是 ParsePage 内置本地态，故 useParse **倾向不动**。

**不改但需复核：**
- `electron/preload.cjs`（:12-13 downloadFile/saveFile/showInFolder 已就绪）、`electron/main.mjs`（:160/165/395 IPC 已注册）、`src/api/index.js`（:99/106/299 已通）—— 链路齐全，本 Stage 无需新增 IPC。
- `electron/streamServer.mjs` —— 本 Stage 不改，仅在共享模块注释中标注未来复用点。
