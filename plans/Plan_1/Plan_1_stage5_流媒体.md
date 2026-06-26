# Plan_1 · Stage 5 · 边下边播就绪探测与流媒体健壮化（后端）

> 本 Stage 聚焦「观看优先于下载」这一灵魂理念的最后一公里：**点了播放，要么真能放，要么明确告诉你为什么放不了**。绝不允许「无数据也返回 206 → 播放器黑屏死等 → 用户一脸懵」这种假成功体验。

---

## 一、目标（这个 Stage 做完达到什么可见效果）

做完之后，从用户视角能直接看到/感受到的可见变化：

1. **点播放后不再「假装能放」**：streamServer 在真正吐出 206/200 数据流之前，先做一次轻量「有没有数据可读」的就绪探测。没数据、连不上 peer、文件还没拉到任何片段时，**不会再回一个空的 206 让播放器黑屏死等**，而是给出明确的 HTTP 状态码（503「数据还没就绪，正在连接」/ 500「内部错误」/ 404「种子或文件不存在」），前端据此显示「正在缓冲，等数据中…」而不是「播放失败」。
2. **拖动进度条到片尾不再卡死**：正确处理 MP4 这类「moov box（索引）在文件尾部」的种子——浏览器开播时常发 `Range: bytes=-N`（请求最后 N 字节）来读尾部索引。当前 Electron 端解析这种后缀 Range 会把 `start` 算成 `NaN`，直接 416 或读错位置，导致 MP4 一开播就转圈。修完后，尾部索引能正常读到，MP4 边下边播不再「开头就卡」。
3. **已下完的文件直接走磁盘读**：如果某文件已经在缓存目录里完整落盘，播放时直接 `fs.createReadStream` 读本地文件，**不再走 WebTorrent 引擎重新拉流**，省带宽、零延迟、还能离线重看（呼应「保存」环节）。
4. **VideoPlayer 能区分「正在缓冲」和「真的失败」**：把现在「15 秒死等 → 一律判失败」的粗暴逻辑，换成「收到后端 503 = 缓冲中，自动重试 / 收到 4xx/5xx 错误 = 真失败」。缓冲态显示加载动画并持续重试，失败态才弹「请用外部播放器」。
5. **错误响应结构化**：流媒体出错时返回的不再是 `res.end()` 一个空响应，而是带 `{ error, code, hint }` 的结构化 JSON（非流式错误场景）或正确的状态码，方便前端和日志定位。

**一句话验收画面**：拿一个冷门 / peer 很少的磁链点播放，UI 显示「正在连接 Peer，缓冲中…」并自动重试；拿一个健康的 MP4 磁链点播放，3~8 秒内开始播放且能拖到任意位置（含片尾）不卡死；拿一个已下完的文件点播放，瞬间起播。

---

## 二、背景与依据（现状代码定位 + 为什么这么改 + 引用根因）

### 2.1 Electron 生产后端 streamServer.mjs 的现状（这是要改的主战场）

`electron/streamServer.mjs` 是 Electron 这套（StartApp.bat 日常启动的标准后端）的流媒体服务器，跑在 `127.0.0.1:9999`。逐行核实如下：

- **第 99~101 行 `file.select()` 后立刻往下走**：选了文件触发下载，但**没有任何「等数据到了没」的判断**，紧接着第 119~164 行就直接 `res.writeHead(206/200)` + `file.createReadStream().pipe(res)`。
  → **根因**：WebTorrent 的 `file.createReadStream()` 在「文件一个片段都还没下到」时，会返回一个**一直不吐数据、也不报错**的流。`pipe(res)` 之后响应头 206 已经发出去了，但 body 永远不来。浏览器 `<video>` 收到 206 以为「有数据」，于是无限等待 → **黑屏死等**。这就是「无数据也返回 206」的假成功坑。
- **第 119~131 行 Range 解析**：
  ```js
  const parts = range.replace(/bytes=/, '').split('-')
  const start = parseInt(parts[0], 10)
  const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1
  ```
  → **根因（MP4 片尾索引卡顿）**：对于 `Range: bytes=-500000`（请求最后 50 万字节，浏览器读 MP4 moov 尾部索引时常这么发），`parts[0]` 是空字符串 `''`，`parseInt('', 10)` = `NaN`。然后第 125 行 `start >= fileSize` → `NaN >= fileSize` = `false`，逃过 416 检查；第 133 行 `chunkSize = end - start + 1` = `NaN`；`Content-Length: NaN`、`createReadStream({ start: NaN })` → 读到错误位置或读空。**结果：MP4 一开播读尾部索引就废，整段视频卡死在开头**。这是「拖片尾 moov 卡顿」的精确根因。
- **第 142~148 / 157~163 行 stream error 处理**：`stream.on('error', err => { console.error(...); res.end() })`。
  → **问题**：错误只打日志 + 空 `res.end()`，**响应头此时已经是 206/200 了**（writeHead 在前），前端收到的是「200/206 + 空 body」，又是一次假成功。而且对「还没 writeHead 就出错」的情况没有区分，给不出 500/503。
- **第 92~97 行文件不存在 → 404 纯文本**：`res.end('File not found')`，是 `text/plain` 不是结构化 JSON，前端拿不到机器可读的 `error/code`。
- **完全没有「磁盘直读」分支**：不管文件是否已完整落盘，一律走 `file.createReadStream()`（WebTorrent 引擎）。已下完的文件本该直接读磁盘省带宽，这里没做。

### 2.2 mock 后端 mockApi.mjs 的现状（要参考、但要改进它的坑）

`server/mockApi.mjs` 的 `/stream/:torrentId/:fileIndex`（第 711~1039 行，仅调试用）反而已经把就绪探测、磁盘直读、结构化错误的雏形都写了——这正是「好东西只在调试模式跑、生产 Electron 没有」的典型参数漂移。要把它**移植到 Electron 并修掉它自身的坑**：

- **磁盘直读雏形**（第 746~828 行）：尝试 4 个候选路径找完整落盘文件（`possiblePaths`），找到且 `stats.size >= fileSize * 0.99` 就 `fs.createReadStream` 直读。✅ 思路对，移植过来。⚠️ 注意它用 `* 0.99` 容差判「完整」，对多文件种子的路径拼接（`CACHE_DIR/torrent.name/file.path` 等）和 Stage 1 抽出的 torrentConfig 要对齐，别又漂移。
- **`waitForReady()`（第 834~877 行）**：监听 `torrent.on('download')` + 每 500ms 轮询 `file.progress > 0 || torrent.downloaded > 0`，10 秒超时。✅ 思路对。⚠️ **坑 1（必须修）**：第 871~875 行超时分支 `resolve(torrent.numPeers > 0)`——**只要有 peer 就放行**，但「有 peer」≠「这个文件有数据可读」，依然可能放行一个空流 → 假成功。
- **`streamReady`（第 918~944 / 983~1008 行）**：创建流后 `stream.once('readable')` / `stream.once('error')` 竞速，**3 秒超时**。✅ 这是真正靠谱的「流级就绪探测」——`readable` 触发说明确实有字节可读了。⚠️ **坑 2（必须修）**：第 940~943 / 1004~1007 行 `setTimeout(() => resolve(true), 3000)`——**3 秒超时也 `resolve(true)` 放行**。慢种子 3 秒还没 readable 很正常，这里强行放行 = 又一次假成功。注释里 `// 超时也尝试继续` 就是这个坑的自白。
- **结构化错误**（第 882~887 / 910~914 / 946~951 / 1010~1015 / 1033~1037 行）：503「无法连接 peers / 流暂时不可用」、500「内部错误」都用 `res.status(xxx).json({ error, hint })`。✅ 这是要的，移植过来。⚠️ 注意它们都在 `res.writeHead` **之前** return，时机正确——移植时务必保持「探测通过再 writeHead」的顺序。

**改进总结（针对 mock 的两个假成功坑）**：把 `waitForReady` 的「有 peer 就放行」和 `streamReady` 的「超时就放行」**统一改成：探测窗口内拿到真实可读数据才放行，否则回 503**。这是本 Stage 与 mock 现状最本质的区别。

### 2.3 前端 VideoPlayer.jsx 的现状（要配合后端区分缓冲 vs 失败）

`src/components/VideoPlayer.jsx` 逐行核实：

- **第 19~20 行格式判断**：靠扩展名黑名单 `UNSUPPORTED_FORMATS` 拦 mkv/avi 等，这块不动。
- **第 96~116 行 useEffect**：**第 102~109 行硬编码 15 秒超时**，15 秒内 `onCanPlay` 没触发就一律 `setHasError(true)` + 提示「加载超时」。
  → **问题**：这是纯前端死等，**完全感知不到后端到底是「在缓冲（503，该等）」还是「真失败（5xx）」**。冷种慢一点（>15s 才起播很常见）就被误判成失败，把「正在连接」说成「加载失败」，体验割裂。
- **第 24~32 行 videoSources**：直接把 `streamUrl`（即 `http://localhost:9999/stream/{infoHash}/{idx}`）丢给 Plyr，**没有先探测一次后端就绪状态**。Plyr/`<video>` 自己发请求，前端拿不到后端返回的 503/JSON。
- **第 61~86 行 handleError**：靠 `<video>` 的 `MediaError.code` 粗分网络/解码/格式错。这是浏览器层错误，**和后端的 503「缓冲中」语义对不上**——后端 503 在 `<video>` 眼里就是「网络错误」，会被当成失败弹外部播放器提示。

→ **改造方向**：让 VideoPlayer 在挂载时（或起播失败时）**主动 `fetch(streamUrl, { headers: { Range: 'bytes=0-1' } })` 探测一次**，根据返回的状态码区分：`206/200` = 有数据，正常交给 Plyr；`503` = 缓冲中，进入「正在连接 Peer」态并定时重试；`404/4xx/5xx` = 真失败，弹外部播放器。把 15 秒死等换成「按后端状态码驱动」的状态机。

### 2.4 调用链路确认（streamUrl 怎么来的）

- `electron/torrentManager.mjs` 第 189 / 223 行：`streamUrl` 在 `getAllProgress` / `getProgress` 里**写死**成 `http://localhost:9999/stream/${infoHash}/${index}`，随进度对象返回前端。
- `src/api/index.js` 第 62~74 行：`getProgress` / `getTorrentProgress` 在 Electron 下走 IPC 拿到上面这个对象。
- `src/pages/DownloadPage.jsx` 第 80~85 行 `handlePlayVideo(file)`：直接 `setSelectedVideo({ file, streamUrl: file.streamUrl })`，**没有任何预探测**，streamUrl 直送 VideoPlayer。
- **关键差异**：mock 那套有 `/api/stream-info/:id/:idx`（mockApi 第 681~708 行）可在播放前拿到 `progress/mimeType/numPeers`，但 **Electron 这套没有对应 IPC，VideoPlayer 也没调用它**。本 Stage 让 VideoPlayer 直接对 `streamUrl` 发轻量探测请求，不依赖额外的 stream-info 端点（更统一，少一个接口漂移点）。

---

## 三、详细方案（分步骤，每步给具体 文件:行 + 改法 + 代码草案）

> 总体策略：**先在 Electron `streamServer.mjs` 落地完整的「就绪探测 + 磁盘直读 + 结构化错误 + 后缀 Range 修复」，作为唯一标准实现；mock 端对齐改进（修掉两个假成功坑）；最后 VideoPlayer 改成状态机配合**。Stage 1 若已抽出 `torrentConfig`/共享路径模块，磁盘路径拼接复用它，别重复写。

### 步骤 1：在 streamServer.mjs 提取一个健壮的 Range 解析函数（修 MP4 片尾索引坑）

**位置**：`electron/streamServer.mjs`，在 class 内新增方法（或文件顶部新增纯函数），替换第 119~131 行内联解析。

**改法**：支持三种合法 Range 形态，全部 clamp 到 `[0, fileSize-1]`：
- `bytes=START-END`（普通区间）
- `bytes=START-`（从 START 到结尾）
- `bytes=-N`（**最后 N 字节，MP4 moov 索引常用**）

```js
// 新增：解析 Range 头，返回 { start, end } 或 null（表示非法 → 由调用方回 416）
// fileSize: 文件总字节数
function parseRange(rangeHeader, fileSize) {
    const m = /^bytes=(\d*)-(\d*)$/.exec((rangeHeader || '').trim())
    if (!m) return null
    const [, startStr, endStr] = m

    let start, end
    if (startStr === '' && endStr === '') {
        return null // bytes=- 无意义，非法
    } else if (startStr === '') {
        // 后缀写法 bytes=-N：请求最后 N 字节（MP4 尾部 moov 索引！）
        const n = parseInt(endStr, 10)
        if (Number.isNaN(n) || n <= 0) return null
        start = Math.max(0, fileSize - n)
        end = fileSize - 1
    } else {
        start = parseInt(startStr, 10)
        end = endStr === '' ? fileSize - 1 : parseInt(endStr, 10)
        if (Number.isNaN(start) || Number.isNaN(end)) return null
    }

    // clamp + 合法性校验
    if (start < 0 || start >= fileSize || start > end) return null
    if (end >= fileSize) end = fileSize - 1
    return { start, end }
}
```

**接入**：第 119~131 行原解析整段替换为：
```js
const range = req.headers.range
if (range) {
    const parsed = parseRange(range, fileSize)
    if (!parsed) {
        res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` })
        res.end()
        return
    }
    const { start, end } = parsed
    const chunkSize = end - start + 1
    // ... 下面接「就绪探测」(步骤 2) 再 writeHead 206
}
```

→ 这一步直接根治第 2.1 节的「`bytes=-N` → `NaN`」根因，MP4 拖片尾不再卡。

### 步骤 2：在 streamServer.mjs 加「流级就绪探测」（核心：杜绝空 206）

**位置**：`electron/streamServer.mjs`，`file.select()`（第 101 行）之后、`res.writeHead(206/200)` 之前。

**设计**：参考 mock 的 `streamReady`（第 918~944 行）但**修掉「超时就 resolve(true)」的坑**——改成「探测窗口内 `readable` 触发才算就绪，超时一律判未就绪 → 回 503」。

```js
// 新增：探测流在 probeMs 内是否真的有数据可读（不是「有 peer 就算」）
// 返回 { ok: true, stream } 复用已就绪的流，避免二次 createReadStream 丢掉已缓冲数据
function probeStreamReady(file, range, probeMs = 8000) {
    return new Promise((resolve) => {
        let stream
        try {
            stream = range
                ? file.createReadStream({ start: range.start, end: range.end })
                : file.createReadStream()
        } catch (err) {
            resolve({ ok: false, code: 503, reason: err.message })
            return
        }

        let settled = false
        const finish = (result) => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            stream.removeListener('readable', onReadable)
            stream.removeListener('error', onError)
            resolve(result)
        }
        const onReadable = () => finish({ ok: true, stream })   // 真有字节可读
        const onError = (err) => { stream.destroy(); finish({ ok: false, code: 503, reason: err.message }) }

        stream.once('readable', onReadable)
        stream.once('error', onError)
        // ⚠️ 与 mock 的本质区别：超时 = 未就绪，销毁流并回 503，绝不放行空流
        const timer = setTimeout(() => {
            stream.destroy()
            finish({ ok: false, code: 503, reason: 'buffering-timeout' })
        }, probeMs)
    })
}
```

**接入 handleRequest**（206 分支示意，200 分支同理）：
```js
const probe = await probeStreamReady(file, { start, end })
if (!probe.ok) {
    sendError(res, probe.code, 'STREAM_NOT_READY',
        '视频数据正在缓冲，请稍候重试', { numPeers: torrent.numPeers })
    return
}
// 探测通过，复用已就绪的流（关键：不要再 createReadStream 一次，否则丢掉刚 readable 的数据）
res.writeHead(206, {
    'Content-Range': `bytes ${start}-${end}/${fileSize}`,
    'Accept-Ranges': 'bytes',
    'Content-Length': chunkSize,
    'Content-Type': mimeType,
})
const stream = probe.stream
stream.pipe(res)
stream.on('error', (err) => {
    console.error('Stream error:', err.message)
    if (!res.writableEnded) res.end() // 头已发，只能截断
})
req.on('close', () => stream.destroy()) // 客户端断开及时释放
```

> ⚠️ **handleRequest 要变 async**：第 61 行 `handleRequest(req, res)` 改 `async handleRequest`，第 16~18 行 `http.createServer` 回调里 `this.handleRequest(req, res)` 保持不变（async 函数返回的 promise 没人 await 没关系，内部自己处理）。但要给整个 handler 包 try/catch，未 writeHead 时回 500，已 writeHead 时 `res.end()`（见步骤 4）。

> ⚠️ **探测窗口 probeMs 取值**：mock 用 3 秒太短（慢种容易误判 503）。建议 **8 秒**作为「缓冲探测窗口」，配合前端自动重试（步骤 6），既不会让用户干等太久看不到反馈，又给慢种留足时间。这个值后续可做成可配置（见第四节）。

### 步骤 3：在 streamServer.mjs 加「磁盘直读」分支（已下完直接读本地，省带宽）

**位置**：`electron/streamServer.mjs`，`file.select()` 之后、就绪探测之前插入。

**改法**：参考 mock 第 746~828 行，但路径拼接复用 Stage 1 的 torrentConfig / 共享缓存目录常量（避免再写一份候选路径数组漂移）。

```js
// 新增：尝试定位已完整落盘的文件，返回绝对路径或 null
// CACHE_DIR 应从共享 torrentConfig 模块导入，而非各文件各写一份
function resolveDiskFile(torrent, file, fileSize) {
    const candidates = [
        path.join(CACHE_DIR, file.path),
        path.join(CACHE_DIR, torrent.name, file.path),
        path.join(CACHE_DIR, torrent.name, file.name),
        path.join(CACHE_DIR, file.name),
    ]
    for (const p of candidates) {
        try {
            if (fs.existsSync(p)) {
                const st = fs.statSync(p)
                if (st.size >= fileSize * 0.999) return p // 容差，应对最后一片对齐
            }
        } catch { /* 试下一个 */ }
    }
    return null
}
```

接入（在就绪探测之前）：
```js
const diskPath = resolveDiskFile(torrent, file, fileSize)
if (diskPath) {
    // 直接磁盘读，零等待、省带宽。用 fs.createReadStream，无需就绪探测（本地文件一定 readable）
    return this.serveFromDisk(res, diskPath, fileSize, mimeType, range /* {start,end}|null */)
}
// 否则走 WebTorrent 引擎 + 就绪探测（步骤 2）
```

> `serveFromDisk` 内部对 Range 用同一个 `parseRange` 结果（含 `bytes=-N` 修复），206/200 分别 `fs.createReadStream(diskPath, { start, end })`。注意：streamServer 需要 `import path from 'path'` 和 `import fs from 'fs'`（当前 streamServer.mjs 第 1~2 行只 import 了 http、mime-types，要补）。

### 步骤 4：在 streamServer.mjs 统一结构化错误响应

**位置**：`electron/streamServer.mjs`，新增工具函数，替换第 77~78 / 87~88 / 93~96 行的纯文本 404，以及补全 500 兜底。

```js
// 新增：未发送响应头时回结构化 JSON 错误；已发送则只能截断
function sendError(res, code, errCode, message, extra = {}) {
    if (res.headersSent) { if (!res.writableEnded) res.end(); return }
    res.writeHead(code, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: message, code: errCode, ...extra }))
}
```

替换：
- 第 76~79 行 URL 不匹配 → `sendError(res, 404, 'BAD_URL', '无效的流地址')`
- 第 86~89 行种子不存在 → `sendError(res, 404, 'TORRENT_NOT_FOUND', '种子不存在或已被移除')`
- 第 92~96 行文件不存在 → `sendError(res, 404, 'FILE_NOT_FOUND', '文件不存在')`
- 就绪探测失败 → `sendError(res, 503, 'STREAM_NOT_READY', '视频数据正在缓冲，请稍候重试', { numPeers })`
- handler 顶层 try/catch 兜底 → `sendError(res, 500, 'INTERNAL', err.message)`

> **状态码语义约定（前后端共识，写进文档供 VideoPlayer 对齐）**：
> | 码 | 含义 | 前端动作 |
> |---|---|---|
> | 200/206 | 有数据，正常流 | 正常播放 |
> | 404 | 种子/文件不存在 | 真失败，提示并关闭/外部播放器 |
> | 416 | Range 非法 | 一般是播放器行为，忽略/重试 |
> | 503 | 缓冲中/暂不可用（仍在连 peer 拉数据） | **缓冲态，定时重试，别报失败** |
> | 500 | 内部错误 | 真失败，提示外部播放器 |

### 步骤 5：mock 端 mockApi.mjs 对齐改进（修两个假成功坑）

**位置**：`server/mockApi.mjs` 第 711~1039 行。**保持 mock 调试可用性的同时，修掉假成功**：

- **坑 1**（第 871~875 行）：`waitForReady` 超时分支 `resolve(torrent.numPeers > 0)` → 改为 `resolve(false)`（超时一律未就绪），让后续 `streamReady` 真探测说了算；或直接让 `waitForReady` 的职责退化为「连 peer 提示」，真就绪交给 `streamReady`。
- **坑 2**（第 940~943、1004~1007 行）：`streamReady` 的 `setTimeout(() => resolve(true), 3000)` → 改为 `resolve(false)`（超时判未就绪 → 回已有的 503 分支），并把探测窗口从 3 秒提到 8 秒与 Electron 对齐。
- 把这两处探测逻辑和 Electron 的 `probeStreamReady` 保持同义（理想情况下抽到共享模块，但 mock 是 Express、Electron 是原生 http，response 写法不同，**逻辑对齐即可，不强求共用同一函数**——但探测「就绪判定标准」和「超时窗口」必须一致，写进共享 torrentConfig 作为常量）。

> ⚠️ 决策依据：项目以 Electron 为唯一标准，mock 仅调试。所以 **mock 不必做磁盘直读的完整移植**（它已有），重点是**把它两个假成功坑修掉，避免调试时看到的「能放」和生产 Electron 不一致**，误导调试结论。

### 步骤 6：VideoPlayer.jsx 改成「按后端状态码驱动」的状态机

**位置**：`src/components/VideoPlayer.jsx`。

**改法**：
1. **挂载时先探测**：新增 `useEffect`，用 `fetch(streamUrl, { headers: { Range: 'bytes=0-1' }, method: 'GET' })` 轻量探测后端就绪状态（只要 2 字节）。
   - `res.status === 206 || 200` → `setPlayerState('ready')`，把 streamUrl 交给 Plyr。
   - `res.status === 503` → `setPlayerState('buffering')`，显示「正在连接 Peer，缓冲中… (第 N 次重试)」，**setTimeout 3~5 秒后重试探测**，最多重试 ~6 次（约 30 秒）后才转 `failed`。
   - `res.status === 404 / 500` → `setPlayerState('failed')`，弹外部播放器提示，读 JSON 里的 `error` 当 errorMessage。
2. **替换第 102~109 行的 15 秒死等**：删掉无脑 15 秒 timeout，改由上面的探测+重试驱动。Plyr 的 `onCanPlay`（第 89 行）仍用于「真正起播成功」时 `setPlayerState('ready')` 收尾。`onError`（第 61 行）保留，但在 `buffering` 态下忽略（因为缓冲中 `<video>` 报的网络错是预期的）。
3. **三态 UI**：
   - `buffering`：转圈 + 「正在连接 Peer，缓冲中…」+ 重试计数（复用现有第 152~160 行加载动画，文案改成「正在连接 Peer / 缓冲中」）。
   - `ready`：渲染 Plyr。
   - `failed`：现有第 170~180 行的失败卡 + 外部播放器按钮。

```js
// 新增状态机（替代 isLoading/hasError 二元）
const [playerState, setPlayerState] = useState('probing') // probing | buffering | ready | failed
const retryRef = useRef(0)
const MAX_RETRY = 6

useEffect(() => {
    if (isUnsupported) { setPlayerState('failed'); return }
    let cancelled = false
    const probe = async () => {
        try {
            const res = await fetch(streamUrl, { headers: { Range: 'bytes=0-1' } })
            if (cancelled) return
            if (res.status === 206 || res.status === 200) {
                setPlayerState('ready')
            } else if (res.status === 503 && retryRef.current < MAX_RETRY) {
                retryRef.current += 1
                setPlayerState('buffering')
                setTimeout(probe, 4000) // 缓冲中，4 秒后重试探测
            } else {
                const data = await res.json().catch(() => ({}))
                setErrorMessage(data.error || '视频暂时无法播放，请用外部播放器')
                setPlayerState('failed')
            }
        } catch (e) {
            if (!cancelled) { setErrorMessage('无法连接流媒体服务'); setPlayerState('failed') }
        }
    }
    probe()
    return () => { cancelled = true }
}, [streamUrl, isUnsupported])
```

> ⚠️ Plyr 在 `ready` 之前不要挂载 source（避免它先发请求拿到 503 触发 `<video>` 的 MediaError）。即第 162 行条件改成 `playerState === 'ready'` 才渲染 Plyr。

---

## 四、为未来留的扩展口（呼应「扩展性之上·为未来留设计·解决根本」准则）

1. **就绪探测参数集中到共享 torrentConfig**：`probeMs`（探测窗口）、磁盘直读容差 `0.999`、前端重试次数/间隔，都做成 `torrentConfig` 的导出常量，Electron / mock / 前端各取所需。**根除「mock 3 秒、Electron 8 秒」这类参数漂移**——这正是 Stage 1 抽共享模块的延续。
2. **`probeStreamReady` 抽象成「就绪判定策略」**：当前判据是「流 readable」。未来可扩展为「前 N 个 piece 已就绪」「关键帧位置已就绪」等更精细的策略（顺序下载策略 / MP4 moov 前置重排），探测函数接口保持 `(file, range) => Promise<{ok, stream}>` 不变，内部策略可替换。
3. **磁盘直读为「保存/离线重看」铺路**：`resolveDiskFile` 的候选路径逻辑和 Stage（saveFile）共享，未来「已保存的文件直接从下载目录播放」「断点续看」都能复用这套路径解析，根治 `saveFile` 多文件种子路径错位的同源问题。
4. **结构化错误码 `code` 字段可成长**：`STREAM_NOT_READY / TORRENT_NOT_FOUND / FILE_NOT_FOUND / INTERNAL` 这套 code 是前后端契约，未来加「HEVC 需转码」「磁盘空间不足」等新错误类型时，前端只需扩 switch，不动协议骨架。
5. **探测请求与真正播放请求统一走 streamUrl**：不新增 `/stream-info` 端点（避免又一个接口漂移点），未来无论换播放器组件还是加 hls/转码代理，前端始终只依赖一个 `streamUrl` 契约。
6. **为「按需顺序下载 / 优先调度播放窗口」预留**：`file.select()` 当前是「整文件 select」。探测层就位后，未来可在探测时 `torrent.select(start_piece, end_piece, priority)` 优先拉播放位置附近的片段，让边下边播跳转更跟手——探测层是这个调度的天然挂载点。

---

## 五、边界情况与风险（容易踩的坑、需实测验证的点）

1. **探测流和播放流的「流复用」陷阱（最易踩）**：`probeStreamReady` 里 `stream.once('readable')` 触发后，**必须把这个已就绪的 stream 直接 `pipe(res)`，不能丢掉再 `createReadStream` 一次**。WebTorrent 的 readStream 一旦 readable，内部已缓冲了首块数据，重新建流会丢掉这块、甚至再次陷入等待。代码草案里已 `resolve({ ok, stream })` 复用——**实测时重点验证这点**，否则探测通过了播放还是黑。
2. **`bytes=-N` 中 N 大于 fileSize**：`Math.max(0, fileSize - n)` 已 clamp 到 0，等价于请求整个文件，安全。但要测 `n=0`（非法，回 416）和 `n` 极大两种边界。
3. **多文件种子磁盘路径错位**：`resolveDiskFile` 的 4 个候选路径对单文件/多文件种子覆盖度不同，**用真实多文件番剧种子实测**哪个路径命中，必要时和 Stage 1 torrentConfig 对齐 WebTorrent 的实际落盘规则（`torrent.name` 子目录 vs 平铺）。`0.999` 容差是为应对「最后一片未对齐」，但太松可能把没下完的当成下完的——实测 95%~99.9% 区间。
4. **handleRequest 改 async 后的未捕获 promise**：`http.createServer` 回调里调用 async handler，handler 内部任何 await 抛错若没被 try/catch 接住，会变成 unhandledRejection（torrentManager 第 34 行虽有全局兜底但只打日志，响应会挂死）。**整个 handler body 必须包一层 try/catch + sendError 500**。
5. **`req.on('close')` 释放流**：当前 streamServer 第 142~163 行**没有监听客户端断开**，用户拖进度/关播放器时旧流不释放会泄漏 + 占带宽。新代码每个分支都要 `req.on('close', () => stream.destroy())`（mock 已有，第 811/824/967/1030 行，Electron 缺）。**实测：快速拖动进度条多次，看内存/句柄是否稳定**。
6. **416 与播放器重试**：某些播放器收到 416 会立刻重发合法 Range，没问题；但要确认 `Content-Range: bytes */${fileSize}` 头正确，否则播放器可能放弃。
7. **磁盘直读的「假完整」**：文件刚 `fs.existsSync` 为 true 但还在写入（WebTorrent 边下边写）时，`stats.size` 可能瞬时达标但内容有空洞。容差判断主要防这个，但**保险起见可加 `torrent.done || file.progress >= 0.999` 双重确认**再走磁盘直读，否则回引擎流。
8. **前端探测请求的副作用**：VideoPlayer 挂载就 `fetch(streamUrl, Range: bytes=0-1)` 会触发后端 `file.select()` + 状态变 streaming（streamServer 第 99~113 行）。这是**预期**的（点播放就该开始拉），但要确认「只探测不真播」时（用户秒关）也能正确 `req.close` 释放。
9. **CORS/Range 头**：streamServer 第 63~66 行已 expose `Content-Range/Accept-Ranges`，前端 `fetch` 读 status 够用，但若未来要读 `Content-Range` 值要确认 expose 完整。
10. **probeMs=8s 与前端 15s 的关系**：前端探测 fetch 自身别设太短超时，否则后端还在 8 秒探测窗口里、前端 fetch 先超时了。前端 fetch 不设超时（靠后端 8 秒内必返回 206 或 503），后端保证探测窗口内一定 resolve。

---

## 六、验收标准（含用 web-fetcher 调 Electron 的具体验证步骤）

### 6.1 后端单点验收（先脱离 UI 验流媒体本身）

用 `StartApp.bat` 启动 Electron 这套（或直接起 streamServer），拿到一个真实磁链解析后的 `infoHash`，用命令行直接打 streamServer：

```bash
# 1. 普通 Range（开头）——应 206 + 有 body，或就绪窗口内 503
curl -i -H "Range: bytes=0-1048575" http://127.0.0.1:9999/stream/<infoHash>/0 --output /dev/null

# 2. 后缀 Range（MP4 尾部索引，核心修复点）——应 206 + Content-Range 落在文件尾部，不再 NaN
curl -i -H "Range: bytes=-500000" http://127.0.0.1:9999/stream/<infoHash>/0 --output /dev/null

# 3. 非法 Range——应 416
curl -i -H "Range: bytes=99999999999-" http://127.0.0.1:9999/stream/<infoHash>/0

# 4. 不存在的种子——应 404 + JSON {error, code:"TORRENT_NOT_FOUND"}
curl -i http://127.0.0.1:9999/stream/deadbeefdeadbeefdeadbeefdeadbeefdeadbeef/0

# 5. 冷门/无 peer 种子点播——就绪窗口(8s)内应 503 + JSON {error, code:"STREAM_NOT_READY"}，绝不返回空 206
```

**验收点**：
- [ ] 后缀 Range `bytes=-N` 返回 206，`Content-Range: bytes {fileSize-N}-{fileSize-1}/{fileSize}`，body 非空（修复 MP4 卡顿）。
- [ ] 无数据时返回 503 JSON，**不出现「206 + 空 body」**（用 `--max-time 12` 观察是否挂死）。
- [ ] 404/500 均为结构化 JSON，含 `code` 字段。
- [ ] 已下完文件：日志出现「磁盘直读」字样，响应 Content-Length 与文件大小一致且秒回。

### 6.2 全链路 UI 验收（web-fetcher 调 Electron）

按 CLAUDE.md「Electron 调试」流程：

1. `desktop_launch` 启动应用 exe（或 `StartApp.bat` 起好后用 `desktop_connect_cdp` 连 CDP），`desktop_list_windows` 确认主窗口，必要时 `desktop_register_window`。
2. **缓冲态验收**：在解析页输入一个**冷门/peer 少**的磁链，进下载页点某视频文件播放 → `desktop_screenshot` 截图，应看到「正在连接 Peer，缓冲中…(重试 N 次)」的加载态，**而不是立刻「加载失败」**。`desktop_inspect` 确认 DOM 里是 buffering 文案。
3. **成功态验收**：换一个**健康 MP4** 磁链点播放 → 截图应在数秒内出现 Plyr 播放器且画面有帧；`desktop_interact` 模拟拖动进度条到接近片尾 → 截图确认**不卡死、能继续播**（验证后缀 Range + 跳转）。
4. **失败态验收**：点一个 `.mkv`（黑名单格式）→ 截图应直接是「请用外部播放器」卡片 + 外部播放器按钮。
5. **磁盘直读验收**：让一个文件下完（进度 100%）后重新点播放 → 看主进程日志出现磁盘直读、起播几乎瞬时；断网后再点同文件仍能播（证明走本地磁盘非引擎）。
6. **资源释放验收**：连续多次快速拖进度 / 开关播放器，观察主进程内存与句柄无明显增长（验证 `req.on('close')` 释放生效）。

> ⚠️ web-fetcher 截 Electron 注意：首帧渲染 + WebTorrent 连 peer 有真实延迟，截图前给足等待；多窗口别并发截。

### 6.3 mock 端对齐验收

`node server/mockApi.mjs` 起 mock，重复 6.1 的 curl（端口换 3001，路径 `/stream/...`），确认：
- [ ] 无数据时**不再因「有 peer」或「3 秒超时」假成功放行**，行为与 Electron 一致（503）。
- [ ] 探测窗口已与 Electron 对齐（同一 torrentConfig 常量）。

---

## 七、涉及文件清单（改动 / 新增）

**改动：**

| 文件 | 改动内容 |
|---|---|
| `electron/streamServer.mjs` | 核心。第 1~2 行补 `import path/fs`（及共享 torrentConfig）；新增 `parseRange`（修 `bytes=-N`）、`probeStreamReady`（流级就绪探测，超时判未就绪）、`resolveDiskFile` + `serveFromDisk`（磁盘直读）、`sendError`（结构化错误）；第 61 行 `handleRequest` 改 async 并包 try/catch；第 76~96 行 404 改结构化；第 119~164 行 Range/流输出整体重写为「磁盘直读 → 就绪探测 → 复用流 pipe」，并补 `req.on('close')` 释放。 |
| `server/mockApi.mjs` | 对齐改进：第 871~875 行 `waitForReady` 超时不再「有 peer 就放行」；第 940~943、1004~1007 行 `streamReady` 超时由 `resolve(true)` 改 `resolve(false)`，探测窗口 3s→8s 与 Electron 对齐；就绪判定常量改引共享 torrentConfig。 |
| `src/components/VideoPlayer.jsx` | 第 96~116 行去掉 15 秒死等，改 `playerState` 状态机（probing/buffering/ready/failed）+ 探测 fetch + 503 自动重试；第 152~180 行三态 UI；第 162 行 Plyr 仅在 `ready` 渲染。 |

**新增（建议，呼应 Stage 1 共享模块）：**

| 文件 | 内容 |
|---|---|
| `electron/torrentConfig.mjs`（若 Stage 1 已建则复用） | 导出 `STREAM_PROBE_MS=8000`、`DISK_COMPLETE_RATIO=0.999`、`STREAM_RETRY_MAX=6`、`STREAM_RETRY_INTERVAL=4000` 等常量，Electron / mock / 前端共享，根除参数漂移。 |

**仅核实未改（供下游 Stage 关注）：**
- `electron/torrentManager.mjs` 第 189/223 行 streamUrl 仍写死 9999，本 Stage 不动（属端口配置，归 Stage 1/配置层）。
- `src/pages/DownloadPage.jsx` 第 80~85 行 handlePlayVideo 不变（streamUrl 直传 VideoPlayer，探测逻辑下沉到 VideoPlayer 内更内聚）。
- `src/api/index.js` 第 290~297 行 openInExternalPlayer 不变（失败态复用）。
