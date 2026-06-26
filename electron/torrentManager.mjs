import WebTorrent from 'webtorrent'
import path from 'path'
import os from 'os'
import fs from 'fs'

// 缓存目录（解析时使用）
const CACHE_DIR = path.join(os.tmpdir(), 'AnimeStream-Cache')

// 确保目录存在
const ensureDir = (dir) => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
    }
}
ensureDir(CACHE_DIR)

class TorrentManager {
    constructor(store, streamServer) {
        this.store = store
        this.streamServer = streamServer
        this.client = new WebTorrent()
        this.torrents = new Map()

        // 全局错误处理
        this.client.on('error', (err) => {
            console.error('❌ WebTorrent 客户端错误:', err.message)
        })

        // 防止未捕获的错误导致进程崩溃
        process.on('uncaughtException', (err) => {
            console.error('❌ 未捕获的异常:', err.message)
        })

        process.on('unhandledRejection', (reason, promise) => {
            console.error('❌ 未处理的 Promise 拒绝:', reason)
        })

        console.log(`📁 Electron 缓存目录: ${CACHE_DIR}`)

        // 设置流媒体状态变化回调，同步更新本地状态
        this.streamServer.setStatusChangeCallback((infoHash, status, fileIndex) => {
            const entry = this.torrents.get(infoHash)
            if (entry) {
                entry.status = status
                entry.downloadingFiles.add(fileIndex)
                console.log(`📊 状态更新: ${infoHash.slice(0, 8)}... -> ${status}`)
            }
        })
    }

    // 添加磁力链接（改进版 - 等待 ready 事件）
    addMagnet(magnetUri) {
        return new Promise((resolve, reject) => {
            // 检查是否已存在
            const existing = this.client.get(magnetUri)
            if (existing && existing.files && existing.files.length > 0) {
                console.log(`✅ 种子已存在: ${existing.name}`)
                resolve(existing)
                return
            }

            console.log(`📥 开始解析磁力链接: ${magnetUri.substring(0, 60)}...`)

            // 使用缓存目录，解析时不自动下载到用户下载目录
            const torrent = this.client.add(magnetUri, {
                path: CACHE_DIR,
                skipVerify: true,
            })

            // 设置 60 秒超时
            const timeout = setTimeout(() => {
                console.error('❌ 解析超时 (60秒)')
                torrent.destroy()
                reject(new Error('解析超时 (60秒)，请检查磁力链接或网络连接'))
            }, 60000)

            // 监听 metadata 事件
            torrent.on('metadata', () => {
                console.log(`📦 Metadata 已解析: ${torrent.name}`)
            })

            // 监听 ready 事件 - 此时 files 完全可用
            torrent.on('ready', () => {
                clearTimeout(timeout)
                console.log(`✅ 种子已就绪: ${torrent.name}, 文件数: ${torrent.files.length}`)

                // 默认不下载任何文件（只获取 metadata）
                // 只有用户播放或手动下载时才开始
                torrent.files.forEach(file => file.deselect())
                torrent.deselect(0, torrent.pieces.length - 1, false)

                this.torrents.set(torrent.infoHash, {
                    torrent,
                    isPaused: false,
                    addedAt: Date.now(),
                    status: 'parsed', // parsed / streaming / downloading / completed
                    downloadingFiles: new Set(),
                })

                // 注册到流媒体服务器（传递元数据）
                this.streamServer.registerTorrent(torrent, {
                    status: 'parsed',
                    downloadingFiles: new Set(),
                })

                resolve(torrent)
            })

            // 监听错误事件
            torrent.on('error', (err) => {
                clearTimeout(timeout)
                console.error('❌ 种子错误:', err.message)
                reject(err)
            })
        })
    }

    // 开始下载指定文件
    downloadFile(torrentId, fileIndex) {
        const data = this.torrents.get(torrentId)
        if (!data) return { success: false, error: '种子不存在' }

        const torrent = data.torrent
        const file = torrent.files[parseInt(fileIndex)]
        if (!file) return { success: false, error: '文件不存在' }

        file.select()
        data.downloadingFiles.add(parseInt(fileIndex))
        data.status = 'downloading'

        console.log(`📥 开始下载: ${file.name}`)
        return { success: true, message: `开始下载: ${file.name}` }
    }

    // 保存文件到下载目录
    async saveFile(torrentId, fileIndex) {
        const data = this.torrents.get(torrentId)
        if (!data) return { success: false, error: '种子不存在' }

        const torrent = data.torrent
        const file = torrent.files[parseInt(fileIndex)]
        if (!file) return { success: false, error: '文件不存在' }

        if (file.progress < 1) {
            return { success: false, error: `文件未下载完成 (${Math.round(file.progress * 100)}%)` }
        }

        const downloadPath = this.store.get('downloadPath')
        const srcPath = path.join(CACHE_DIR, torrent.name, file.path)
        const destPath = path.join(downloadPath, file.name)

        try {
            ensureDir(path.dirname(destPath))
            fs.copyFileSync(srcPath, destPath)
            console.log(`💾 已保存到下载目录: ${destPath}`)
            return { success: true, savedPath: destPath }
        } catch (error) {
            return { success: false, error: error.message }
        }
    }

    // 获取所有种子进度
    getAllProgress() {
        const progress = []
        this.torrents.forEach((data, infoHash) => {
            const torrent = data.torrent
            progress.push({
                infoHash,
                torrentId: infoHash,
                name: torrent.name,
                progress: torrent.progress,
                downloadSpeed: torrent.downloadSpeed,
                uploadSpeed: torrent.uploadSpeed,
                numPeers: torrent.numPeers,
                downloaded: torrent.downloaded,
                uploaded: torrent.uploaded,
                length: torrent.length,
                timeRemaining: torrent.timeRemaining,
                done: torrent.done,
                isPaused: data.isPaused,
                status: data.status,
                addedAt: data.addedAt,
                files: torrent.files.map((f, index) => ({
                    index,
                    name: f.name,
                    size: f.length,
                    progress: f.progress,
                    downloading: data.downloadingFiles.has(index),
                    streamUrl: `http://localhost:9999/stream/${infoHash}/${index}`,
                })),
            })
        })
        return progress
    }

    // 获取单个种子进度
    getProgress(torrentId) {
        const data = this.torrents.get(torrentId)
        if (!data) return null

        const torrent = data.torrent
        return {
            infoHash: torrent.infoHash,
            torrentId: torrent.infoHash,
            name: torrent.name,
            progress: torrent.progress,
            downloadSpeed: torrent.downloadSpeed,
            uploadSpeed: torrent.uploadSpeed,
            numPeers: torrent.numPeers,
            downloaded: torrent.downloaded,
            uploaded: torrent.uploaded,
            length: torrent.length,
            timeRemaining: torrent.timeRemaining,
            done: torrent.done,
            isPaused: data.isPaused,
            status: data.status,
            files: torrent.files.map((f, index) => ({
                index,
                name: f.name,
                size: f.length,
                progress: f.progress,
                downloading: data.downloadingFiles.has(index),
                streamUrl: `http://localhost:9999/stream/${torrent.infoHash}/${index}`,
            })),
        }
    }

    // 暂停种子
    pause(torrentId) {
        const data = this.torrents.get(torrentId)
        if (data && !data.isPaused) {
            data.torrent.pause()
            data.isPaused = true
            return true
        }
        return false
    }

    // 恢复种子
    resume(torrentId) {
        const data = this.torrents.get(torrentId)
        if (data && data.isPaused) {
            data.torrent.resume()
            data.isPaused = false
            return true
        }
        return false
    }

    // 删除种子
    remove(torrentId, deleteFiles = false) {
        const data = this.torrents.get(torrentId)
        if (data) {
            this.streamServer.unregisterTorrent(torrentId)

            const torrentPath = path.join(CACHE_DIR, data.torrent.name)
            data.torrent.destroy({ destroyStore: deleteFiles })
            this.torrents.delete(torrentId)

            // 如果指定删除文件，清理缓存
            if (deleteFiles) {
                try {
                    if (fs.existsSync(torrentPath)) {
                        fs.rmSync(torrentPath, { recursive: true, force: true })
                        console.log(`🗑️ 已清理缓存: ${torrentPath}`)
                    }
                } catch (err) {
                    console.error(`❌ 清理缓存失败: ${err.message}`)
                }
            }

            return true
        }
        return false
    }

    // 清理所有缓存
    clearCache() {
        try {
            this.torrents.forEach((data) => {
                this.streamServer.unregisterTorrent(data.torrent.infoHash)
                data.torrent.destroy()
            })
            this.torrents.clear()

            if (fs.existsSync(CACHE_DIR)) {
                const files = fs.readdirSync(CACHE_DIR)
                for (const file of files) {
                    const filePath = path.join(CACHE_DIR, file)
                    fs.rmSync(filePath, { recursive: true, force: true })
                }
            }

            console.log('🧹 缓存已清理')
            return { success: true, message: '缓存已清理' }
        } catch (error) {
            return { success: false, error: error.message }
        }
    }

    // 获取目录配置
    getDirectories() {
        return {
            cachePath: CACHE_DIR,
            downloadPath: this.store.get('downloadPath'),
        }
    }

    // 销毁客户端
    destroy() {
        this.client.destroy()
        this.torrents.clear()
    }
}

export default TorrentManager
