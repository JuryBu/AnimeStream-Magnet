import http from 'http'
import mime from 'mime-types'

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
    handleRequest(req, res) {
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

        // 解析 URL: /stream/{infoHash}/{fileIndex}
        const urlMatch = req.url.match(/^\/stream\/([a-fA-F0-9]+)\/(\d+)$/)
        if (!urlMatch) {
            res.writeHead(404, { 'Content-Type': 'text/plain' })
            res.end('Not Found')
            return
        }

        const [, infoHash, fileIndexStr] = urlMatch
        const fileIndex = parseInt(fileIndexStr, 10)

        const torrent = this.torrents.get(infoHash)
        if (!torrent) {
            res.writeHead(404, { 'Content-Type': 'text/plain' })
            res.end('Torrent not found')
            return
        }

        const file = torrent.files[fileIndex]
        if (!file) {
            res.writeHead(404, { 'Content-Type': 'text/plain' })
            res.end('File not found')
            return
        }

        // 🔑 关键：播放前选择文件，触发下载
        // 这是解决 "卡住无法播放" 问题的关键
        file.select()
        console.log(`▶️ 开始流式播放: ${file.name}`)

        // 更新状态为 streaming
        const metadata = this.torrentsMetadata.get(infoHash)
        if (metadata && metadata.status === 'parsed') {
            metadata.status = 'streaming'
            metadata.downloadingFiles.add(fileIndex)
            // 触发状态变化回调
            if (this.onStatusChange) {
                this.onStatusChange(infoHash, 'streaming', fileIndex)
            }
        }

        const fileSize = file.length
        const mimeType = mime.lookup(file.name) || 'application/octet-stream'

        // 处理 Range 请求 (边下边播的关键)
        const range = req.headers.range
        if (range) {
            const parts = range.replace(/bytes=/, '').split('-')
            const start = parseInt(parts[0], 10)
            const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1

            if (start >= fileSize || end >= fileSize) {
                res.writeHead(416, {
                    'Content-Range': `bytes */${fileSize}`,
                })
                res.end()
                return
            }

            const chunkSize = end - start + 1

            res.writeHead(206, {
                'Content-Range': `bytes ${start}-${end}/${fileSize}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': chunkSize,
                'Content-Type': mimeType,
            })

            const stream = file.createReadStream({ start, end })
            stream.pipe(res)

            stream.on('error', (err) => {
                console.error('Stream error:', err)
                res.end()
            })
        } else {
            // 无 Range 请求，返回整个文件
            res.writeHead(200, {
                'Content-Length': fileSize,
                'Content-Type': mimeType,
                'Accept-Ranges': 'bytes',
            })

            const stream = file.createReadStream()
            stream.pipe(res)

            stream.on('error', (err) => {
                console.error('Stream error:', err)
                res.end()
            })
        }
    }
}

export default StreamServer
