import express from 'express'
import cors from 'cors'
import WebTorrent from 'webtorrent'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'
import os from 'os'
import mime from 'mime-types'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
app.use(cors())
app.use(express.json())

// === 目录配置 ===
// 缓存目录：临时存放 metadata 和流式播放缓冲数据（应用退出后可清理）
const CACHE_DIR = path.join(os.tmpdir(), 'AnimeStream-Cache')
// 下载目录：用户明确选择下载的文件（默认为用户下载文件夹）
const DEFAULT_DOWNLOAD_DIR = path.join(os.homedir(), 'Downloads', 'AnimeStream')

// 确保目录存在
const ensureDir = (dir) => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
    }
}
ensureDir(CACHE_DIR)
ensureDir(DEFAULT_DOWNLOAD_DIR)

console.log(`📁 缓存目录: ${CACHE_DIR}`)
console.log(`📁 下载目录: ${DEFAULT_DOWNLOAD_DIR}`)

// 内存存储（模拟 electron-store）
const store = {
    downloadPath: DEFAULT_DOWNLOAD_DIR,
    cachePath: CACHE_DIR,
    wallpapers: [],
    wallpaperMode: 'single',
    wallpaperInterval: 30000,
    currentWallpaperIndex: 0,
    wallpaperOpacity: 0.8,
    history: [],
    maxHistoryItems: 100,
}

// WebTorrent 客户端 - 使用缓存目录
// WebTorrent 客户端 - 使用缓存目录
// 紧急修复：禁用 uTP 以防止 Windows 环境崩溃
const client = new WebTorrent({
    utp: false,
    dht: true,
    tracker: true
})
const torrents = new Map()
// 跟踪正在解析中的磁力链接 { magnetUri: { torrent, timeoutId, reject } }
const pendingMagnets = new Map()

// 全局错误处理 - 防止 WebTorrent 错误导致进程崩溃
client.on('error', (err) => {
    console.error('❌ WebTorrent 客户端错误:', err.message)
})

// 防止 Node.js 因未捕获的 stream 错误崩溃
process.on('uncaughtException', (err) => {
    console.error('❌ 未捕获的异常:', err.message)
    console.error(err.stack)
})

process.on('unhandledRejection', (reason, promise) => {
    console.error('❌ 未处理的 Promise 拒绝:', reason)
})

// API 端口
const API_PORT = 3001

// 历史记录辅助函数
function addToHistory(item) {
    // 添加默认状态
    const historyItem = {
        ...item,
        status: item.status || 'parsed', // parsed / streaming / downloading / completed
        torrentId: item.torrentId || null,
    }

    // 检查是否已存在相同 torrentId 的记录
    const existingIndex = store.history.findIndex(h => h.torrentId === historyItem.torrentId && historyItem.torrentId)
    if (existingIndex >= 0) {
        // 更新现有记录状态
        store.history[existingIndex] = { ...store.history[existingIndex], ...historyItem }
    } else {
        // 添加新记录
        store.history.unshift(historyItem)
    }

    cleanupHistory()
}

function updateHistoryStatus(torrentId, status) {
    const item = store.history.find(h => h.torrentId === torrentId)
    if (item) {
        item.status = status
    }
}

function cleanupHistory() {
    if (store.history.length > store.maxHistoryItems) {
        store.history = store.history.slice(0, store.maxHistoryItems)
    }
}

// === 种子操作 API ===

// 添加磁力链接（仅解析 metadata，不下载文件）
app.post('/api/magnet', async (req, res) => {
    const { magnetUri } = req.body
    if (!magnetUri) {
        return res.status(400).json({ success: false, error: '磁力链接不能为空' })
    }

    try {
        // 检查是否已存在
        const existing = client.get(magnetUri)
        if (existing && existing.files && existing.files.length > 0) {
            return res.json({
                success: true,
                torrentId: existing.infoHash,
                name: existing.name,
                files: existing.files.map((f, index) => ({
                    index,
                    name: f.name,
                    size: f.length,
                    path: f.path,
                    progress: f.progress || 0,
                    downloaded: existing.downloaded > 0,
                    streamUrl: `http://localhost:${API_PORT}/stream/${existing.infoHash}/${index}`,
                })),
            })
        }

        console.log(`📥 开始解析磁力链接: ${magnetUri.substring(0, 60)}...`)

        // 公共 Tracker 列表，提高连接成功率
        const publicTrackers = [
            'wss://tracker.openwebtorrent.com',
            'wss://tracker.btorrent.xyz',
            'wss://tracker.fastcast.nz',
            'udp://tracker.opentrackr.org:1337/announce',
            'udp://open.stealth.si:80/announce',
            'udp://tracker.openbittorrent.com:6969/announce',
            'udp://open.demonii.com:1337/announce',
            'udp://tracker.torrent.eu.org:451/announce',
            'udp://exodus.desync.com:6969/announce',
            'udp://tracker.moeking.me:6969/announce',
        ]

        const torrent = await new Promise((resolve, reject) => {
            // 使用缓存目录，不是下载目录
            const t = client.add(magnetUri, {
                path: CACHE_DIR,
                // 重要：不跳过验证，确保文件正确写入磁盘
                skipVerify: false,
                // 添加公共 Tracker 提高连接率
                announce: publicTrackers,
            })

            // 设置超时
            const timeoutId = setTimeout(() => {
                pendingMagnets.delete(magnetUri)
                t.destroy()
                reject(new Error('解析超时 (30秒)，请检查磁力链接或网络连接'))
            }, 30000)

            // 将正在解析的磁力链接加入跟踪
            pendingMagnets.set(magnetUri, { torrent: t, timeoutId, reject })

            // 监听 metadata 事件，确保 files 已就绪
            t.on('metadata', () => {
                console.log(`📦 Metadata 已解析: ${t.name}`)
            })

            // 监听 ready 事件，此时 files 完全可用
            t.on('ready', () => {
                clearTimeout(timeoutId)
                pendingMagnets.delete(magnetUri)
                console.log(`✅ 种子已就绪: ${t.name}, 文件数: ${t.files.length}`)

                // 🔑 解析后不自动下载，使用 deselect() 停止所有文件下载
                // 只有用户明确点击下载按钮后才开始下载
                t.files.forEach(file => file.deselect())
                console.log(`⏸️ 种子已解析，等待用户选择下载文件...`)

                torrents.set(t.infoHash, {
                    torrent: t,
                    status: 'parsed', // 仅解析状态，不在下载页显示
                    downloadingFiles: new Set(),
                })
                resolve(t)
            })

            t.on('error', (err) => {
                clearTimeout(timeoutId)
                pendingMagnets.delete(magnetUri)
                reject(err)
            })
        })

        // 添加到历史记录
        addToHistory({
            type: 'magnet',
            magnetUri,
            name: torrent.name,
            torrentId: torrent.infoHash,
            status: 'parsed',
            timestamp: Date.now(),
        })

        res.json({
            success: true,
            torrentId: torrent.infoHash,
            name: torrent.name,
            files: torrent.files.map((f, index) => ({
                index,
                name: f.name,
                size: f.length,
                path: f.path,
                progress: 0,
                downloaded: false,
                streamUrl: `http://localhost:${API_PORT}/stream/${torrent.infoHash}/${index}`,
            })),
        })
    } catch (error) {
        console.error(`❌ 解析失败: ${error.message}`)
        res.status(500).json({ success: false, error: error.message })
    }
})

// 获取正在解析中的磁力链接列表
app.get('/api/pending', (req, res) => {
    const pending = []
    pendingMagnets.forEach((entry, magnetUri) => {
        pending.push({
            magnetUri,
            infoHash: entry.torrent?.infoHash || null,
            name: entry.torrent?.name || null,
        })
    })
    res.json(pending)
})

// 中止解析磁力链接
app.delete('/api/pending/:magnetUri', (req, res) => {
    const magnetUri = decodeURIComponent(req.params.magnetUri)
    const entry = pendingMagnets.get(magnetUri)

    if (!entry) {
        return res.status(404).json({ success: false, error: '该磁力链接未在解析中' })
    }

    // 清除超时
    if (entry.timeoutId) {
        clearTimeout(entry.timeoutId)
    }

    // 销毁种子
    if (entry.torrent) {
        entry.torrent.destroy()
    }

    // 从跟踪中移除
    pendingMagnets.delete(magnetUri)

    console.log(`⏹️ 已中止解析: ${magnetUri.substring(0, 50)}...`)
    res.json({ success: true, message: '已中止解析' })
})

// 中止所有正在解析的磁力链接
app.delete('/api/pending', (req, res) => {
    const count = pendingMagnets.size
    pendingMagnets.forEach((entry) => {
        if (entry.timeoutId) clearTimeout(entry.timeoutId)
        if (entry.torrent) entry.torrent.destroy()
    })
    pendingMagnets.clear()

    console.log(`⏹️ 已中止所有解析 (${count}个)`)
    res.json({ success: true, message: `已中止 ${count} 个解析` })
})

// 下载指定文件到下载目录
app.post('/api/download/:torrentId/:fileIndex', async (req, res) => {
    const { torrentId, fileIndex } = req.params
    const entry = torrents.get(torrentId)

    if (!entry) {
        return res.status(404).json({ success: false, error: '种子不存在' })
    }

    const torrent = entry.torrent
    const file = torrent.files[parseInt(fileIndex)]

    if (!file) {
        return res.status(404).json({ success: false, error: '文件不存在' })
    }

    // 开始下载此文件
    file.select()
    entry.downloadingFiles.add(parseInt(fileIndex))
    entry.status = 'downloading'

    console.log(`📥 开始下载: ${file.name}`)

    res.json({
        success: true,
        message: `开始下载: ${file.name}`,
        downloadPath: path.join(CACHE_DIR, torrent.name, file.path)
    })
})

// 复制文件到下载目录
app.post('/api/save/:torrentId/:fileIndex', async (req, res) => {
    const { torrentId, fileIndex } = req.params
    const entry = torrents.get(torrentId)

    if (!entry) {
        return res.status(404).json({ success: false, error: '种子不存在' })
    }

    const torrent = entry.torrent
    const file = torrent.files[parseInt(fileIndex)]

    if (!file) {
        return res.status(404).json({ success: false, error: '文件不存在' })
    }

    // 检查文件是否已下载完成
    if (file.progress < 1) {
        return res.status(400).json({
            success: false,
            error: `文件未下载完成 (${Math.round(file.progress * 100)}%)`
        })
    }

    const srcPath = path.join(CACHE_DIR, torrent.name, file.path)
    const destPath = path.join(store.downloadPath, file.name)

    try {
        // 确保目标目录存在
        ensureDir(path.dirname(destPath))

        // 复制文件
        fs.copyFileSync(srcPath, destPath)
        console.log(`💾 已保存到下载目录: ${destPath}`)

        res.json({ success: true, savedPath: destPath })
    } catch (error) {
        res.status(500).json({ success: false, error: error.message })
    }
})

// 获取所有种子进度
app.get('/api/progress', (req, res) => {
    const progress = []
    torrents.forEach((entry, id) => {
        const torrent = entry.torrent
        progress.push({
            torrentId: id,
            name: torrent.name,
            progress: torrent.progress,
            downloadSpeed: torrent.downloadSpeed,
            uploadSpeed: torrent.uploadSpeed,
            numPeers: torrent.numPeers,
            downloaded: torrent.downloaded,
            uploaded: torrent.uploaded,
            length: torrent.length,
            paused: torrent.paused,
            done: torrent.done,
            status: entry.status,
            files: torrent.files.map((f, index) => ({
                index,
                name: f.name,
                size: f.length,
                progress: f.progress,
                downloading: entry.downloadingFiles.has(index),
                streamUrl: `http://localhost:${API_PORT}/stream/${id}/${index}`,
            })),
        })
    })
    res.json(progress)
})

// 获取单个种子进度
app.get('/api/progress/:torrentId', (req, res) => {
    const entry = torrents.get(req.params.torrentId)
    if (!entry) {
        return res.status(404).json({ error: '种子不存在' })
    }
    const torrent = entry.torrent
    res.json({
        torrentId: torrent.infoHash,
        name: torrent.name,
        progress: torrent.progress,
        downloadSpeed: torrent.downloadSpeed,
        uploadSpeed: torrent.uploadSpeed,
        numPeers: torrent.numPeers,
        downloaded: torrent.downloaded,
        uploaded: torrent.uploaded,
        length: torrent.length,
        paused: torrent.paused,
        done: torrent.done,
        status: entry.status,
    })
})

// 暂停种子
app.post('/api/torrent/:torrentId/pause', (req, res) => {
    const entry = torrents.get(req.params.torrentId)
    if (!entry) {
        return res.status(404).json({ success: false, error: '种子不存在' })
    }
    entry.torrent.pause()
    res.json({ success: true })
})

// 恢复种子
app.post('/api/torrent/:torrentId/resume', (req, res) => {
    const entry = torrents.get(req.params.torrentId)
    if (!entry) {
        return res.status(404).json({ success: false, error: '种子不存在' })
    }
    entry.torrent.resume()
    res.json({ success: true })
})

// 删除种子（仅从内存中移除，不删除已下载文件）
app.delete('/api/torrent/:torrentId', (req, res) => {
    const { deleteFiles } = req.query
    const entry = torrents.get(req.params.torrentId)
    if (!entry) {
        return res.status(404).json({ success: false, error: '种子不存在' })
    }

    const torrent = entry.torrent
    const torrentPath = path.join(CACHE_DIR, torrent.name)

    torrent.destroy()
    torrents.delete(req.params.torrentId)

    // 如果指定删除文件，清理缓存目录下的文件
    if (deleteFiles === 'true') {
        try {
            if (fs.existsSync(torrentPath)) {
                fs.rmSync(torrentPath, { recursive: true, force: true })
                console.log(`🗑️ 已清理缓存: ${torrentPath}`)
            }
        } catch (err) {
            console.error(`❌ 清理缓存失败: ${err.message}`)
        }
    }

    res.json({ success: true })
})

// 清理所有缓存
app.delete('/api/cache', (req, res) => {
    try {
        // 先销毁所有种子
        torrents.forEach((entry) => entry.torrent.destroy())
        torrents.clear()

        // 清空缓存目录
        if (fs.existsSync(CACHE_DIR)) {
            const files = fs.readdirSync(CACHE_DIR)
            for (const file of files) {
                const filePath = path.join(CACHE_DIR, file)
                fs.rmSync(filePath, { recursive: true, force: true })
            }
        }

        console.log('🧹 缓存已清理')
        res.json({ success: true, message: '缓存已清理' })
    } catch (error) {
        res.status(500).json({ success: false, error: error.message })
    }
})

// 获取目录配置
app.get('/api/directories', (req, res) => {
    res.json({
        cachePath: CACHE_DIR,
        downloadPath: store.downloadPath,
    })
})

// 获取目录详细信息
app.get('/api/directories/:type/info', (req, res) => {
    const { type } = req.params
    const targetPath = type === 'cache' ? CACHE_DIR : store.downloadPath

    try {
        if (!fs.existsSync(targetPath)) {
            return res.json({ size: 0, files: [] })
        }

        const entries = fs.readdirSync(targetPath, { withFileTypes: true })
        let totalSize = 0
        const files = []

        const calcDirSize = (dir) => {
            let s = 0
            try {
                const items = fs.readdirSync(dir, { withFileTypes: true })
                for (const item of items) {
                    const itemPath = path.join(dir, item.name)
                    if (item.isDirectory()) {
                        s += calcDirSize(itemPath)
                    } else {
                        s += fs.statSync(itemPath).size
                    }
                }
            } catch { }
            return s
        }

        for (const entry of entries) {
            const fullPath = path.join(targetPath, entry.name)
            let size = 0

            if (entry.isDirectory()) {
                size = calcDirSize(fullPath)
            } else {
                size = fs.statSync(fullPath).size
            }

            totalSize += size
            files.push({
                name: entry.name,
                isDirectory: entry.isDirectory(),
                size
            })
        }

        res.json({ size: totalSize, files })
    } catch (err) {
        console.error('获取目录信息失败:', err)
        res.json({ size: 0, files: [] })
    }
})

// 删除存储项
app.delete('/api/directories/:type/:itemName', (req, res) => {
    const { type, itemName } = req.params
    const targetPath = type === 'cache' ? CACHE_DIR : store.downloadPath
    const itemPath = path.join(targetPath, decodeURIComponent(itemName))

    try {
        if (fs.existsSync(itemPath)) {
            fs.rmSync(itemPath, { recursive: true, force: true })
            res.json({ success: true })
        } else {
            res.status(404).json({ success: false, error: '文件不存在' })
        }
    } catch (err) {
        res.status(500).json({ success: false, error: err.message })
    }
})

// 更新下载目录
app.put('/api/directories/download', (req, res) => {
    const { path: newPath } = req.body
    if (newPath) {
        ensureDir(newPath)
        store.downloadPath = newPath
    }
    res.json({ success: true, downloadPath: store.downloadPath })
})

// === 壁纸 API ===

app.get('/api/wallpapers', (req, res) => {
    res.json({
        wallpapers: store.wallpapers,
        mode: store.wallpaperMode,
        interval: store.wallpaperInterval,
        currentIndex: store.currentWallpaperIndex,
        opacity: store.wallpaperOpacity,
    })
})

app.post('/api/wallpapers', (req, res) => {
    const { wallpapers } = req.body
    if (wallpapers) {
        store.wallpapers = [...new Set([...store.wallpapers, ...wallpapers])]
    }
    res.json({ wallpapers: store.wallpapers })
})

app.put('/api/wallpapers/mode', (req, res) => {
    store.wallpaperMode = req.body.mode
    res.json({ success: true })
})

app.put('/api/wallpapers/interval', (req, res) => {
    store.wallpaperInterval = req.body.interval
    res.json({ success: true })
})

app.put('/api/wallpapers/index', (req, res) => {
    store.currentWallpaperIndex = req.body.index
    res.json({ success: true })
})

app.put('/api/wallpapers/opacity', (req, res) => {
    store.wallpaperOpacity = req.body.opacity
    res.json({ success: true })
})

app.delete('/api/wallpapers', (req, res) => {
    const { wallpaperPath } = req.body
    if (wallpaperPath) {
        store.wallpapers = store.wallpapers.filter(w => w !== wallpaperPath)
    } else {
        store.wallpapers = []
        store.currentWallpaperIndex = 0
    }
    res.json({ wallpapers: store.wallpapers })
})

// === 历史记录 API ===

app.get('/api/history', (req, res) => {
    res.json(store.history)
})

app.delete('/api/history', (req, res) => {
    const { timestamp } = req.body
    if (timestamp) {
        store.history = store.history.filter(h => h.timestamp !== timestamp)
    } else {
        store.history = []
    }
    res.json(store.history)
})

app.get('/api/history/max', (req, res) => {
    res.json({ max: store.maxHistoryItems })
})

app.put('/api/history/max', (req, res) => {
    store.maxHistoryItems = req.body.max
    cleanupHistory()
    res.json({ success: true })
})

// === 设置 API ===

app.get('/api/settings/downloadPath', (req, res) => {
    res.json({ path: store.downloadPath })
})

app.put('/api/settings/downloadPath', (req, res) => {
    store.downloadPath = req.body.path
    ensureDir(store.downloadPath)
    res.json({ success: true })
})

// === 流媒体服务器 ===

// 健康检查端点
app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        timestamp: Date.now(),
        torrents: torrents.size,
        activePeers: Array.from(torrents.values()).reduce((sum, e) => sum + e.torrent.numPeers, 0)
    })
})

// 获取流媒体信息接口
app.get('/api/stream-info/:torrentId/:fileIndex', (req, res) => {
    const { torrentId, fileIndex } = req.params
    const entry = torrents.get(torrentId)

    if (!entry) {
        return res.status(404).json({ error: '种子不存在' })
    }

    const torrent = entry.torrent
    const file = torrent.files[parseInt(fileIndex)]
    if (!file) {
        return res.status(404).json({ error: '文件不存在' })
    }

    // 选择文件开始下载
    file.select()
    entry.downloadingFiles.add(parseInt(fileIndex))

    // 返回流媒体信息
    res.json({
        streamUrl: `http://localhost:${API_PORT}/stream/${torrentId}/${fileIndex}`,
        fileName: file.name,
        fileSize: file.length,
        mimeType: mime.lookup(file.name) || 'application/octet-stream',
        progress: file.progress,
        numPeers: torrent.numPeers
    })
})

// 流媒体代理端点 - 将请求转发到 WebTorrent 内置服务器
app.get('/stream/:torrentId/:fileIndex', async (req, res) => {
    const { torrentId, fileIndex } = req.params
    const entry = torrents.get(torrentId)

    if (!entry) {
        return res.status(404).json({ error: '种子不存在' })
    }

    const torrent = entry.torrent
    const file = torrent.files[parseInt(fileIndex)]
    if (!file) {
        return res.status(404).json({ error: '文件不存在' })
    }

    // 选择文件开始下载
    file.select()
    entry.downloadingFiles.add(parseInt(fileIndex))
    if (entry.status === 'parsed') {
        entry.status = 'streaming'
        updateHistoryStatus(torrentId, 'streaming')
    }

    console.log(`▶️ 请求流媒体: ${file.name}`)
    console.log(`   进度: ${Math.round(file.progress * 100)}%, Peers: ${torrent.numPeers}`)

    // 先恢复种子（如果已暂停）
    if (torrent.paused) {
        torrent.resume()
    }

    // 首先尝试从磁盘读取已完成的文件
    // WebTorrent 会将文件保存在 CACHE_DIR + torrent.name 或直接 CACHE_DIR 下
    const fileSize = file.length
    const mimeType = mime.lookup(file.name) || 'application/octet-stream'

    // 尝试多个可能的路径
    const possiblePaths = [
        path.join(CACHE_DIR, file.path),                    // CACHE_DIR/file.path
        path.join(CACHE_DIR, torrent.name, file.path),      // CACHE_DIR/torrent.name/file.path
        path.join(CACHE_DIR, torrent.name, file.name),      // CACHE_DIR/torrent.name/file.name
        path.join(CACHE_DIR, file.name),                    // CACHE_DIR/file.name
    ]

    console.log(`🔍 检查磁盘文件路径...`)
    console.log(`   file.path = ${file.path}`)
    console.log(`   file.name = ${file.name}`)
    console.log(`   torrent.name = ${torrent.name}`)

    // 检查文件是否已完全下载到磁盘
    let diskFilePath = null
    let diskFileAvailable = false

    for (const tryPath of possiblePaths) {
        try {
            if (fs.existsSync(tryPath)) {
                const stats = fs.statSync(tryPath)
                console.log(`   ✓ 找到文件: ${tryPath} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`)
                if (stats.size >= fileSize * 0.99) {
                    diskFilePath = tryPath
                    diskFileAvailable = true
                    break
                }
            }
        } catch (e) {
            // 忽略错误，尝试下一个路径
        }
    }

    if (!diskFileAvailable) {
        console.log(`   ❌ 未找到完整的磁盘文件，将使用 WebTorrent 流`)
    }

    if (diskFileAvailable) {
        // 使用磁盘文件流式传输
        console.log(`📁 使用磁盘文件: ${diskFilePath}`)

        const range = req.headers.range
        if (range) {
            const parts = range.replace(/bytes=/, '').split('-')
            const start = parseInt(parts[0], 10)
            const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1

            if (start >= fileSize || start > end) {
                res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` })
                return res.end()
            }

            const chunkSize = end - start + 1
            res.writeHead(206, {
                'Content-Range': `bytes ${start}-${end}/${fileSize}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': chunkSize,
                'Content-Type': mimeType,
            })

            const stream = fs.createReadStream(diskFilePath, { start, end })
            stream.on('error', (err) => {
                console.error('❌ 磁盘流错误:', err.message)
                if (!res.writableEnded) res.end()
            })
            req.on('close', () => stream.destroy())
            stream.pipe(res)
        } else {
            res.writeHead(200, {
                'Content-Length': fileSize,
                'Content-Type': mimeType,
                'Accept-Ranges': 'bytes',
            })
            const stream = fs.createReadStream(diskFilePath)
            stream.on('error', (err) => {
                console.error('❌ 磁盘流错误:', err.message)
                if (!res.writableEnded) res.end()
            })
            req.on('close', () => stream.destroy())
            stream.pipe(res)
        }
        return
    }

    // 使用 WebTorrent 直接流式传输（边下边播）
    console.log(`🔄 使用 WebTorrent 边下边播...`)

    // 等待数据就绪
    const waitForReady = () => {
        return new Promise((resolve) => {
            // 如果已经有数据，直接返回
            if (file.progress > 0 || torrent.downloaded > 0) {
                console.log(`✅ 数据就绪，进度: ${Math.round(file.progress * 100)}%`)
                resolve(true)
                return
            }

            console.log(`⏳ 等待数据就绪... Peers: ${torrent.numPeers}`)
            let resolved = false

            const cleanup = () => {
                if (!resolved) {
                    resolved = true
                    clearInterval(checkInterval)
                    clearTimeout(timeout)
                    torrent.removeListener('download', onDownload)
                }
            }

            const onDownload = () => {
                cleanup()
                console.log(`✅ 开始接收数据`)
                setTimeout(() => resolve(true), 500) // 缓冲一点数据
            }
            torrent.on('download', onDownload)

            const checkInterval = setInterval(() => {
                if (file.progress > 0 || torrent.downloaded > 0) {
                    cleanup()
                    console.log(`✅ 数据可用，进度: ${Math.round(file.progress * 100)}%`)
                    resolve(true)
                }
            }, 500)

            // 10秒超时
            const timeout = setTimeout(() => {
                cleanup()
                console.log(`⚠️ 等待超时，Peers: ${torrent.numPeers}`)
                resolve(torrent.numPeers > 0) // 如果有 peers，继续尝试
            }, 10000)
        })
    }

    try {
        const ready = await waitForReady()

        if (!ready && torrent.numPeers === 0) {
            return res.status(503).json({
                error: '无法连接到 peers',
                hint: '请检查网络连接或稍后重试'
            })
        }

        const range = req.headers.range

        if (range) {
            const parts = range.replace(/bytes=/, '').split('-')
            const start = parseInt(parts[0], 10)
            const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1

            if (start >= fileSize || start > end) {
                res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` })
                return res.end()
            }

            const chunkSize = end - start + 1
            console.log(`📺 Range: ${start}-${end} (${(chunkSize / 1024).toFixed(1)} KB)`)

            // 先尝试创建流，验证可用性
            let stream
            try {
                stream = file.createReadStream({ start, end })
            } catch (err) {
                console.error('❌ createReadStream 失败:', err.message)
                return res.status(503).json({
                    error: '流媒体暂时不可用',
                    message: err.message,
                    hint: '文件正在下载中，请稍后重试'
                })
            }

            // 检查流是否立即失败
            const streamReady = await new Promise((resolve) => {
                let resolved = false
                const cleanup = () => {
                    if (!resolved) {
                        resolved = true
                        stream.removeListener('error', onError)
                        stream.removeListener('readable', onReadable)
                        clearTimeout(timeout)
                    }
                }
                const onError = (err) => {
                    cleanup()
                    console.error('❌ 流初始化失败:', err.message)
                    resolve(false)
                }
                const onReadable = () => {
                    cleanup()
                    resolve(true)
                }
                stream.once('error', onError)
                stream.once('readable', onReadable)
                // 超时 3 秒
                const timeout = setTimeout(() => {
                    cleanup()
                    resolve(true) // 超时也尝试继续
                }, 3000)
            })

            if (!streamReady) {
                stream.destroy()
                return res.status(503).json({
                    error: '流媒体暂时不可用',
                    hint: '文件数据尚未就绪，请稍后重试'
                })
            }

            // 流已就绪，发送响应头
            res.writeHead(206, {
                'Content-Range': `bytes ${start}-${end}/${fileSize}`,
                'Accept-Ranges': 'bytes',
                'Content-Type': mimeType,
                'Transfer-Encoding': 'chunked',
            })

            stream.on('error', (err) => {
                console.error('❌ WebTorrent 流错误:', err.message)
                if (!res.writableEnded) res.end()
            })

            req.on('close', () => stream.destroy())
            stream.pipe(res)
        } else {
            // 非 Range 请求 - 先创建流验证可用性
            let stream
            try {
                stream = file.createReadStream()
            } catch (err) {
                console.error('❌ createReadStream 失败:', err.message)
                return res.status(503).json({
                    error: '流媒体暂时不可用',
                    message: err.message
                })
            }

            // 检查流是否立即失败
            const streamReady = await new Promise((resolve) => {
                let resolved = false
                const cleanup = () => {
                    if (!resolved) {
                        resolved = true
                        stream.removeListener('error', onError)
                        stream.removeListener('readable', onReadable)
                        clearTimeout(timeout)
                    }
                }
                const onError = (err) => {
                    cleanup()
                    console.error('❌ 流初始化失败:', err.message)
                    resolve(false)
                }
                const onReadable = () => {
                    cleanup()
                    resolve(true)
                }
                stream.once('error', onError)
                stream.once('readable', onReadable)
                const timeout = setTimeout(() => {
                    cleanup()
                    resolve(true)
                }, 3000)
            })

            if (!streamReady) {
                stream.destroy()
                return res.status(503).json({
                    error: '流媒体暂时不可用',
                    hint: '文件数据尚未就绪，请稍后重试'
                })
            }

            // 流已就绪，发送响应头
            res.writeHead(200, {
                'Content-Type': mimeType,
                'Accept-Ranges': 'bytes',
                'Transfer-Encoding': 'chunked',
            })

            stream.on('error', (err) => {
                console.error('❌ WebTorrent 流错误:', err.message)
                if (!res.writableEnded) res.end()
            })

            req.on('close', () => stream.destroy())
            stream.pipe(res)
        }
    } catch (err) {
        console.error('❌ 流媒体错误:', err.message)
        if (!res.headersSent) {
            res.status(500).json({ error: err.message })
        }
    }
})


// 启动服务器
app.listen(API_PORT, () => {
    console.log(`\n🚀 模拟 API 后端运行在 http://localhost:${API_PORT}`)
    console.log(`📺 流媒体服务器运行在 http://localhost:${API_PORT}/stream/...`)
    console.log('\n📁 目录配置:')
    console.log(`   缓存目录: ${CACHE_DIR}`)
    console.log(`   下载目录: ${store.downloadPath}`)
    console.log('\n可用的 API 端点:')
    console.log('  POST   /api/magnet              - 添加磁力链接(仅解析)')
    console.log('  GET    /api/progress            - 获取所有种子进度')
    console.log('  GET    /api/progress/:id        - 获取单个种子进度')
    console.log('  POST   /api/download/:id/:idx   - 下载指定文件')
    console.log('  POST   /api/save/:id/:idx       - 保存文件到下载目录')
    console.log('  POST   /api/torrent/:id/pause   - 暂停种子')
    console.log('  POST   /api/torrent/:id/resume  - 恢复种子')
    console.log('  DELETE /api/torrent/:id         - 删除种子(?deleteFiles=true)')
    console.log('  DELETE /api/cache               - 清理所有缓存')
    console.log('  GET    /api/directories         - 获取目录配置')
    console.log('  PUT    /api/directories/download - 更新下载目录')
    console.log('  GET    /api/wallpapers          - 获取壁纸设置')
    console.log('  GET    /api/history             - 获取历史记录')
    console.log('  GET    /stream/:id/:index       - 流式播放文件')
})
