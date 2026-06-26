import WebTorrent from 'webtorrent'
import { WT_OPTIONS, ADD_OPTIONS, TIMEOUTS, classifyTimeout } from './torrentConfig.mjs'
import { resolveCacheFilePath, isCacheFileComplete } from './torrentPaths.mjs'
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
        this.client = new WebTorrent(WT_OPTIONS)
        this.torrents = new Map()
        // 跟踪解析中的磁链，支持并发解析 + 中止（移植自 mockApi 雏形）
        // key: magnetUri  value: { torrent, timeoutId, reject, startedAt }
        this.pendingMagnets = new Map()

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

    // 添加磁力链接（分级超时 + pending 跟踪 + 可中止 + 共享配置）
    addMagnet(magnetUri) {
        return new Promise((resolve, reject) => {
            // 已就绪的种子直接复用
            const existing = this.client.get(magnetUri)
            if (existing && existing.files && existing.files.length > 0) {
                console.log(`✅ 种子已存在: ${existing.name}`)
                resolve(existing)
                return
            }

            // 去重：同一磁链已在解析队列中，不重复 add（防并发提交开两个种子）
            if (this.pendingMagnets.has(magnetUri)) {
                console.log(`⏳ 该磁链已在解析中，跳过重复添加`)
                reject(new Error('该磁链已在解析中'))
                return
            }

            const startedAt = Date.now()
            console.log(`📥 [解析开始] ${magnetUri.substring(0, 60)}...`)

            // 共享 ADD_OPTIONS（含公共 tracker + skipVerify:false），path 用本后端 CACHE_DIR
            const torrent = this.client.add(magnetUri, {
                ...ADD_OPTIONS,
                path: CACHE_DIR,
            })

            let settled = false
            // 统一收尾：标记已结束 + 清两个 timer + 出台账（超时/就绪/错误/取消都走它，幂等）
            const finish = () => {
                if (settled) return
                settled = true
                clearTimeout(noPeersTimer)
                clearTimeout(metadataTimer)
                this.pendingMagnets.delete(magnetUri)
            }

            // ① 早判：NO_PEERS_GRACE_MS 到点仍无 peer 且无 metadata → 判死种
            const noPeersTimer = setTimeout(() => {
                if (settled) return
                if (torrent.numPeers === 0 && !torrent.metadata) {
                    const { message } = classifyTimeout(0)
                    console.error(`❌ [解析失败·无做种者] ${Math.round((Date.now() - startedAt) / 1000)}s, peers=0`)
                    finish()
                    torrent.destroy()
                    reject(new Error(message))
                } else {
                    console.log(`⏳ [解析进行中] ${Math.round((Date.now() - startedAt) / 1000)}s, peers=${torrent.numPeers}, metadata=${!!torrent.metadata}`)
                }
            }, TIMEOUTS.NO_PEERS_GRACE_MS)

            // ② 元数据硬上限：METADATA_MS 到点仍没 ready → 按当时 peers 分类
            const metadataTimer = setTimeout(() => {
                if (settled) return
                const { message } = classifyTimeout(torrent.numPeers)
                console.error(`❌ [解析超时] ${Math.round((Date.now() - startedAt) / 1000)}s, peers=${torrent.numPeers}`)
                finish()
                torrent.destroy()
                reject(new Error(message))
            }, TIMEOUTS.METADATA_MS)

            // 登记到 pending（供 getPendingMagnets 展示 + cancel 中止）
            // finish 暴露给 cancel：标记 settled + 清 timer + 出台账，避免取消后 noPeersTimer 仍空转
            this.pendingMagnets.set(magnetUri, {
                torrent, reject, finish, startedAt,
                name: null, infoHash: torrent.infoHash || null,
            })

            torrent.on('metadata', () => {
                console.log(`📦 [Metadata] ${torrent.name} (用时 ${Math.round((Date.now() - startedAt) / 1000)}s, peers=${torrent.numPeers})`)
                // 回填台账，供 getPendingMagnets 展示种子名
                const entry = this.pendingMagnets.get(magnetUri)
                if (entry) { entry.name = torrent.name; entry.infoHash = torrent.infoHash }
            })

            // ready 事件 - 此时 files 完全可用
            torrent.on('ready', () => {
                if (settled) return
                finish()
                console.log(`✅ [解析就绪] ${torrent.name}, 文件数 ${torrent.files.length}, 用时 ${Math.round((Date.now() - startedAt) / 1000)}s`)

                // 解析后不自动下载（观看优先理念）：取消所有文件选择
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

            torrent.on('error', (err) => {
                if (settled) return
                console.error(`❌ [解析错误] ${err.message}`)
                finish()
                reject(err)
            })
        })
    }

    // 列出解析中的磁链（供「正在后台解析」面板 + 未来恢复/进度可视化）
    getPendingMagnets() {
        const list = []
        this.pendingMagnets.forEach((entry, magnetUri) => {
            list.push({
                magnetUri,
                infoHash: entry.infoHash || entry.torrent?.infoHash || null,
                name: entry.name || entry.torrent?.name || null,
                elapsed: Date.now() - (entry.startedAt || Date.now()),
            })
        })
        return list
    }

    // 中止单个解析：finish 收尾（清 timer+出台账）+ destroy 种子 + reject('CANCELLED')
    cancelPending(magnetUri) {
        const entry = this.pendingMagnets.get(magnetUri)
        if (!entry) return { success: false, error: '该磁链未在解析中' }
        if (entry.finish) entry.finish()
        try { entry.torrent?.destroy() } catch (e) { console.error('销毁种子失败:', e.message) }
        if (entry.reject) { try { entry.reject(new Error('CANCELLED')) } catch { } }
        console.log(`⏹️ [解析已中止] ${magnetUri.substring(0, 50)}...`)
        return { success: true, message: '已中止解析' }
    }

    // 中止全部解析
    cancelAllPending() {
        const count = this.pendingMagnets.size
        this.pendingMagnets.forEach((entry) => {
            if (entry.finish) entry.finish()
            try { entry.torrent?.destroy() } catch { }
            if (entry.reject) { try { entry.reject(new Error('CANCELLED')) } catch { } }
        })
        this.pendingMagnets.clear()
        console.log(`⏹️ [全部中止] ${count} 个`)
        return { success: true, message: `已中止 ${count} 个解析`, count }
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

    // 保存文件到下载目录（永久保存：从缓存拷到用户下载目录）
    async saveFile(torrentId, fileIndex) {
        const data = this.torrents.get(torrentId)
        if (!data) return { success: false, error: '种子不存在' }

        const torrent = data.torrent
        const file = torrent.files[parseInt(fileIndex)]
        if (!file) return { success: false, error: '文件不存在' }

        // 用「磁盘真实大小」判断完整性，比 file.progress 更可靠（progress 受 skipVerify 影响可能虚高）
        if (!isCacheFileComplete(CACHE_DIR, file)) {
            const pct = Math.round((file.progress || 0) * 100)
            return { success: false, error: `文件未下载完成 (${pct}%)，请先临时下载至 100%` }
        }

        const downloadPath = this.store.get('downloadPath')
        const srcPath = resolveCacheFilePath(CACHE_DIR, file)   // 修正核心：= join(CACHE_DIR, file.path)，不再拼 torrent.name
        const destPath = path.join(downloadPath, file.name)     // 落盘到下载目录用扁平 file.name

        try {
            ensureDir(path.dirname(destPath))
            // 目标已存在且大小一致 → 视为已保存，避免重复拷大文件
            if (fs.existsSync(destPath) && fs.statSync(destPath).size === file.length) {
                return { success: true, savedPath: destPath, alreadyExists: true }
            }
            await fs.promises.copyFile(srcPath, destPath)       // 异步拷贝，避免大文件阻塞主进程冻结 UI
            // 拷后复核字节数，杜绝「保存出半个文件」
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
