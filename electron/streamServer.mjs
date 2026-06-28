import http from 'http'
import path from 'path'
import fs from 'fs'
import mime from 'mime-types'
import { CACHE_DIR, STREAM_PROBE_MS } from './torrentConfig.mjs'
import { resolveCacheFilePath, isCacheFileComplete } from './torrentPaths.mjs'

// 解析 Range 头：支持 bytes=S-E / bytes=S- / bytes=-N（后缀，MP4 尾部 moov 索引常用）。
// 返回 {start,end} 或 null（非法 → 调用方回 416）。修复旧版 bytes=-N → NaN 导致 MP4 拖片尾卡死。
function parseRange(rangeHeader, fileSize) {
    const m = /^bytes=(\d*)-(\d*)$/.exec((rangeHeader || '').trim())
    if (!m) return null
    const [, startStr, endStr] = m
    let start, end
    if (startStr === '' && endStr === '') {
        return null
    } else if (startStr === '') {
        // 后缀写法 bytes=-N：请求最后 N 字节
        const n = parseInt(endStr, 10)
        if (Number.isNaN(n) || n <= 0) return null
        start = Math.max(0, fileSize - n)
        end = fileSize - 1
    } else {
        start = parseInt(startStr, 10)
        end = endStr === '' ? fileSize - 1 : parseInt(endStr, 10)
        if (Number.isNaN(start) || Number.isNaN(end)) return null
    }
    if (start < 0 || start >= fileSize || start > end) return null
    if (end >= fileSize) end = fileSize - 1
    return { start, end }
}

// 流级就绪探测：probeMs 内 readable 触发才算就绪，超时一律未就绪（绝不放行空 206）。
// 返回 {ok:true, stream}（复用已就绪流，避免二次建流丢掉首块缓冲） / {ok:false, code, reason}。
function probeStreamReady(file, range, probeMs = STREAM_PROBE_MS) {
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
        const onReadable = () => finish({ ok: true, stream })
        const onError = (err) => { try { stream.destroy() } catch { } finish({ ok: false, code: 503, reason: err.message }) }
        stream.once('readable', onReadable)
        stream.once('error', onError)
        const timer = setTimeout(() => {
            try { stream.destroy() } catch { }
            finish({ ok: false, code: 503, reason: 'buffering-timeout' })
        }, probeMs)
    })
}

// 结构化错误：未发响应头时回 JSON {error, code, ...}，已发头则只能截断
function sendError(res, code, errCode, message, extra = {}) {
    if (res.headersSent) { if (!res.writableEnded) res.end(); return }
    res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
    res.end(JSON.stringify({ error: message, code: errCode, ...extra }))
}

class StreamServer {
    constructor(port = 9999) {
        this.port = port
        this.server = null
        this.torrents = new Map()
        this.torrentsMetadata = new Map() // 存储种子元数据（status, downloadingFiles）
        this.onStatusChange = null // 状态变化回调
    }

    // 启动服务器
    start() {
        return new Promise((resolve, reject) => {
            this.server = http.createServer((req, res) => {
                this.handleRequest(req, res)
            })

            this.server.on('error', (err) => {
                console.error('Stream Server Error:', err)
                reject(err)
            })

            this.server.listen(this.port, '127.0.0.1', () => {
                console.log(`Stream Server running at http://localhost:${this.port}`)
                resolve()
            })
        })
    }

    // 停止服务器
    stop() {
        if (this.server) {
            this.server.close()
            this.server = null
        }
    }

    // 注册种子
    registerTorrent(torrent, metadata = {}) {
        this.torrents.set(torrent.infoHash, torrent)
        this.torrentsMetadata.set(torrent.infoHash, {
            status: metadata.status || 'parsed',
            downloadingFiles: metadata.downloadingFiles || new Set(),
        })
    }

    // 设置状态变化回调
    setStatusChangeCallback(callback) {
        this.onStatusChange = callback
    }

    // 取消注册种子
    unregisterTorrent(infoHash) {
        this.torrents.delete(infoHash)
        this.torrentsMetadata.delete(infoHash)
    }

    // 处理请求
    async handleRequest(req, res) {
        // CORS 头
        res.setHeader('Access-Control-Allow-Origin', '*')
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
        res.setHeader('Access-Control-Allow-Headers', 'Range')
        res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges')

        if (req.method === 'OPTIONS') {
            res.writeHead(200)
            res.end()
            return
        }

        try {
            // 解析 URL: /stream/{infoHash}/{fileIndex}
            const urlMatch = req.url.match(/^\/stream\/([a-fA-F0-9]+)\/(\d+)$/)
            if (!urlMatch) return sendError(res, 404, 'BAD_URL', '无效的流地址')

            const [, infoHash, fileIndexStr] = urlMatch
            const fileIndex = parseInt(fileIndexStr, 10)

            const torrent = this.torrents.get(infoHash)
            if (!torrent) return sendError(res, 404, 'TORRENT_NOT_FOUND', '种子不存在或已被移除')

            const file = torrent.files[fileIndex]
            if (!file) return sendError(res, 404, 'FILE_NOT_FOUND', '文件不存在')

            // 🔑 播放前选择文件，触发下载（解决「卡住无法播放」）
            file.select()
            console.log(`▶️ 开始流式播放: ${file.name}`)

            // 更新状态为 streaming
            const metadata = this.torrentsMetadata.get(infoHash)
            if (metadata && metadata.status === 'parsed') {
                metadata.status = 'streaming'
                metadata.downloadingFiles.add(fileIndex)
                if (this.onStatusChange) this.onStatusChange(infoHash, 'streaming', fileIndex)
            }

            const fileSize = file.length
            const mimeType = mime.lookup(file.name) || 'application/octet-stream'

            // 解析 Range（含 bytes=-N 后缀修复）
            const range = req.headers.range ? parseRange(req.headers.range, fileSize) : null
            if (req.headers.range && !range) {
                res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` })
                res.end()
                return
            }

            // 磁盘直读：已完整落盘 → fs 直接读，省带宽、零延迟、可离线重看（复用 Stage 4 路径逻辑）
            if (isCacheFileComplete(CACHE_DIR, file)) {
                const diskPath = resolveCacheFilePath(CACHE_DIR, file)
                console.log(`📁 磁盘直读: ${diskPath}`)
                this.serveFromDisk(req, res, diskPath, fileSize, mimeType, range)
                return
            }

            // 否则走 WebTorrent 引擎流 + 就绪探测（杜绝空 206）
            const probe = await probeStreamReady(file, range)
            if (!probe.ok) {
                // 诚实化（Stage 10）：探测窗口内拿不到数据时，按 numPeers 区分「真没源」vs「有源在缓冲」。
                // numPeers===0 → 死种（全网无人做种），回 NO_SOURCE 让前端立即诚实告知、别傻等重试；
                // numPeers>0  → 有人做种只是慢，回 STREAM_NOT_READY 维持缓冲重试。
                const peers = torrent.numPeers
                if (peers === 0) {
                    return sendError(res, 503, 'NO_SOURCE', '该资源当前无人做种（死种），无法获取视频数据', { numPeers: 0 })
                }
                // 带上已下载字节，供前端判「有连接但传输停滞」(弱种/假死种)，治傻等
                return sendError(res, probe.code || 503, 'STREAM_NOT_READY', '视频数据正在缓冲，请稍候重试', { numPeers: peers, downloaded: file.downloaded || 0 })
            }

            const stream = probe.stream
            if (range) {
                res.writeHead(206, {
                    'Content-Range': `bytes ${range.start}-${range.end}/${fileSize}`,
                    'Accept-Ranges': 'bytes',
                    'Content-Length': range.end - range.start + 1,
                    'Content-Type': mimeType,
                })
            } else {
                res.writeHead(200, {
                    'Content-Length': fileSize,
                    'Content-Type': mimeType,
                    'Accept-Ranges': 'bytes',
                })
            }
            stream.on('error', (err) => {
                console.error('Stream error:', err.message)
                if (!res.writableEnded) res.end()
            })
            req.on('close', () => { try { stream.destroy() } catch { } })
            stream.pipe(res)
        } catch (err) {
            console.error('handleRequest error:', err.message)
            sendError(res, 500, 'INTERNAL', err.message)
        }
    }

    // 磁盘直读（已完整落盘的文件，本地文件一定 readable，无需就绪探测）
    serveFromDisk(req, res, diskPath, fileSize, mimeType, range) {
        try {
            if (range) {
                res.writeHead(206, {
                    'Content-Range': `bytes ${range.start}-${range.end}/${fileSize}`,
                    'Accept-Ranges': 'bytes',
                    'Content-Length': range.end - range.start + 1,
                    'Content-Type': mimeType,
                })
                const s = fs.createReadStream(diskPath, { start: range.start, end: range.end })
                s.on('error', (err) => { console.error('Disk stream error:', err.message); if (!res.writableEnded) res.end() })
                req.on('close', () => { try { s.destroy() } catch { } })
                s.pipe(res)
            } else {
                res.writeHead(200, {
                    'Content-Length': fileSize,
                    'Content-Type': mimeType,
                    'Accept-Ranges': 'bytes',
                })
                const s = fs.createReadStream(diskPath)
                s.on('error', (err) => { console.error('Disk stream error:', err.message); if (!res.writableEnded) res.end() })
                req.on('close', () => { try { s.destroy() } catch { } })
                s.pipe(res)
            }
        } catch (err) {
            sendError(res, 500, 'INTERNAL', err.message)
        }
    }
}

export default StreamServer
