import WebTorrent from 'webtorrent'
import { WT_OPTIONS, ADD_OPTIONS, TIMEOUTS, CACHE_FETCH_TIMEOUT_MS, classifyTimeout } from './torrentConfig.mjs'
import { fetchTorrentFromCache } from './metadataFetcher.mjs'
import { fetchBestTrackers } from './trackerSource.mjs'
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

        // announce 列表：初始用写死兜底（HTTPS 优先），构造时异步拉最新榜覆盖（不阻塞构造）。
        // Stage 10 tracker 换血：用户网络 UDP 受限，靠 HTTPS tracker 改善「暂无连接源」。
        this.announceList = [...ADD_OPTIONS.announce]
        fetchBestTrackers()
            .then((list) => {
                if (Array.isArray(list) && list.length) {
                    this.announceList = list
                    const httpsN = list.filter((t) => t.startsWith('https')).length
                    console.log(`🔗 tracker 换血完成：${list.length} 个（HTTPS ${httpsN}），已用于后续解析`)
                }
            })
            .catch((e) => console.error(`⚠️ tracker 拉榜失败，沿用写死兜底: ${e.message}`))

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

    // 添加磁力链接（双赛道竞速：P2P + .torrent 缓存兜底 / 分级超时 / pending 跟踪 / 可中止）
    //
    // 赛道A：现有 P2P（DHT + tracker + BEP9 找 peer 要 metadata）。
    // 赛道B：用 infohash 并发拉公共缓存站的 .torrent（metadataFetcher）→ 喂 client.add(buffer) 秒就绪。
    // 谁先 ready 用谁；缓存命中时即便死种也能解析出文件列表，且常比 P2P 握手更快（顺带提速慢种）。
    // 同一 infohash 不能在 client 内共存，故缓存命中时先 destroy 赛道A 再 add(buffer)。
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

            // 赛道A：共享 ADD_OPTIONS（skipVerify:false 等）+ 动态 announce（换血后的 tracker），path 用本后端 CACHE_DIR
            const torrent = this.client.add(magnetUri, {
                ...ADD_OPTIONS,
                announce: this.announceList,
                path: CACHE_DIR,
            })
            // ⚠️ infohash 从 magnet URI 正则提取，绝不能用 torrent.infoHash：
            // webtorrent 在 add() 后 torrent.infoHash 要到【下一 tick】才就绪（同步取是 undefined），
            // 直接用会让缓存赛道判空、根本不启动——这正是「死种/无peer 资源解析不出列表」的真凶（已实测坐实）。
            const ihMatch = /xt=urn:btih:([0-9a-fA-F]{40})/i.exec(magnetUri)
            const infoHash = ihMatch ? ihMatch[1].toLowerCase() : null

            let settled = false
            let cacheTorrent = null  // 缓存赛道 add(buffer) 出来的种子（清理用）
            // 统一收尾：标记已结束 + 清两个 timer + 出台账（超时/就绪/错误/取消都走它，幂等）
            const finish = () => {
                if (settled) return
                settled = true
                clearTimeout(noPeersTimer)
                clearTimeout(metadataTimer)
                this.pendingMagnets.delete(magnetUri)
            }

            // 统一就绪处理：赛道A 的 ready / 缓存赛道 add(buffer) 的 ready 都走这（幂等）
            const handleReady = (t, via) => {
                if (settled) return
                finish()
                console.log(`✅ [解析就绪·${via}] ${t.name}, 文件数 ${t.files.length}, 用时 ${Math.round((Date.now() - startedAt) / 1000)}s`)

                // 解析后不自动下载（观看优先理念）：取消所有文件选择
                t.files.forEach(file => file.deselect())
                try { t.deselect(0, t.pieces.length - 1, false) } catch { /* 边界容错 */ }

                this.torrents.set(t.infoHash, {
                    torrent: t,
                    isPaused: false,
                    addedAt: Date.now(),
                    status: 'parsed', // parsed / streaming / downloading / completed
                    downloadingFiles: new Set(),
                })

                // 注册到流媒体服务器（传递元数据）
                this.streamServer.registerTorrent(t, {
                    status: 'parsed',
                    downloadingFiles: new Set(),
                })

                resolve(t)
            }

            // ① 早判：NO_PEERS_GRACE_MS 到点仍无 peer 且无 metadata → 判死种
            //    （缓存超时 12s < 本窗口 25s，到点时缓存赛道必已有结论，判死不会误杀）
            const noPeersTimer = setTimeout(() => {
                if (settled) return
                const peers = (() => { try { return torrent.numPeers } catch { return 0 } })()
                const meta = (() => { try { return torrent.metadata } catch { return null } })()
                if (peers === 0 && !meta && !cacheTorrent) {
                    const { message } = classifyTimeout(0)
                    console.error(`❌ [解析失败·无做种者] ${Math.round((Date.now() - startedAt) / 1000)}s, peers=0`)
                    finish()
                    try { torrent.destroy() } catch { /* 可能已被缓存赛道销毁 */ }
                    reject(new Error(message))
                } else {
                    console.log(`⏳ [解析进行中] ${Math.round((Date.now() - startedAt) / 1000)}s, peers=${peers}, metadata=${!!meta}, cache=${!!cacheTorrent}`)
                }
            }, TIMEOUTS.NO_PEERS_GRACE_MS)

            // ② 元数据硬上限：METADATA_MS 到点仍没 ready → 按当时 peers 分类
            const metadataTimer = setTimeout(() => {
                if (settled) return
                const peers = (() => { try { return torrent.numPeers } catch { return 0 } })()
                const { message } = classifyTimeout(peers)
                console.error(`❌ [解析超时] ${Math.round((Date.now() - startedAt) / 1000)}s, peers=${peers}`)
                finish()
                try { torrent.destroy() } catch { }
                try { cacheTorrent?.destroy() } catch { }
                reject(new Error(message))
            }, TIMEOUTS.METADATA_MS)

            // 登记到 pending（供 getPendingMagnets 展示 + cancel 中止）
            // finish 暴露给 cancel：标记 settled + 清 timer + 出台账，避免取消后 noPeersTimer 仍空转
            this.pendingMagnets.set(magnetUri, {
                torrent, reject, finish, startedAt,
                name: null, infoHash: infoHash || null,
            })

            // 赛道A 事件
            torrent.on('metadata', () => {
                console.log(`📦 [Metadata·P2P] ${torrent.name} (用时 ${Math.round((Date.now() - startedAt) / 1000)}s, peers=${torrent.numPeers})`)
                const entry = this.pendingMagnets.get(magnetUri)
                if (entry) { entry.name = torrent.name; entry.infoHash = torrent.infoHash }
            })
            torrent.on('ready', () => handleReady(torrent, 'P2P'))
            torrent.on('error', (err) => {
                console.error(`❌ [赛道A错误] ${err.message}`)
                // 若连 infohash 都没有（缓存赛道无从启动）→ 没救，直接失败；否则交给缓存赛道 / timer
                if (settled || cacheTorrent) return
                if (!infoHash) {
                    finish()
                    reject(err)
                }
            })

            // 赛道B：缓存兜底（并行竞速）。命中则切换：销毁赛道A → add(buffer) → 秒就绪。
            const launchCacheRace = (ih) => {
                if (!ih || settled) return
                fetchTorrentFromCache(ih, CACHE_FETCH_TIMEOUT_MS).then((buffer) => {
                    if (settled || !buffer) return
                    console.log(`📦 [缓存命中] ${ih.slice(0, 8)}... 拉到 .torrent ${buffer.length}B，切缓存赛道`)
                    const addFromBuffer = () => {
                        if (settled) return
                        try {
                            cacheTorrent = this.client.add(buffer, { ...ADD_OPTIONS, announce: this.announceList, path: CACHE_DIR })
                        } catch (e) {
                            console.error(`❌ [缓存赛道 add 失败] ${e.message}（交回 timer 兜底）`)
                            return
                        }
                        if (cacheTorrent.ready) handleReady(cacheTorrent, '缓存')
                        else {
                            cacheTorrent.on('ready', () => handleReady(cacheTorrent, '缓存'))
                            cacheTorrent.on('error', (e) => console.error(`❌ [缓存赛道错误] ${e.message}`))
                        }
                    }
                    // 同 infohash 不能共存：先销毁赛道A（回调里再 add，确保 infohash 已释放）
                    try { torrent.destroy(addFromBuffer) } catch { addFromBuffer() }
                }).catch(() => { /* 缓存赛道失败静默，等赛道A 或 timer 收尾 */ })
            }
            if (infoHash) launchCacheRace(infoHash)
            // base32 磁链（正则没匹配到 40hex 的少数情况）：等下一 tick torrent.infoHash 就绪再启动
            else setImmediate(() => launchCacheRace(torrent.infoHash))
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
