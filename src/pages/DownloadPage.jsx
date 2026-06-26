import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
    HiOutlineDownload,
    HiOutlinePause,
    HiOutlinePlay,
    HiOutlineTrash,
    HiOutlineFolder,
    HiOutlineUsers,
    HiOutlineArrowUp,
    HiOutlineArrowDown
} from 'react-icons/hi'
import { useTorrent } from '../hooks/useTorrent'
import ProgressBar from '../components/ProgressBar'
import FileList from '../components/FileList'
import VideoPlayer from '../components/VideoPlayer'

// 格式化速度
function formatSpeed(bytesPerSecond) {
    if (bytesPerSecond === 0) return '0 B/s'
    const k = 1024
    const sizes = ['B/s', 'KB/s', 'MB/s', 'GB/s']
    const i = Math.floor(Math.log(bytesPerSecond) / Math.log(k))
    return parseFloat((bytesPerSecond / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

// 格式化时间
function formatTime(milliseconds) {
    if (!milliseconds || milliseconds === Infinity) return '--:--'
    const seconds = Math.floor(milliseconds / 1000)
    const minutes = Math.floor(seconds / 60)
    const hours = Math.floor(minutes / 60)

    if (hours > 0) {
        return `${hours}:${(minutes % 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`
    }
    return `${minutes}:${(seconds % 60).toString().padStart(2, '0')}`
}

// 格式化大小
function formatSize(bytes) {
    if (bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

function DownloadPage() {
    const { torrents, pauseTorrent, resumeTorrent, removeTorrent } = useTorrent()
    const [expandedTorrent, setExpandedTorrent] = useState(null)
    const [selectedVideo, setSelectedVideo] = useState(null)
    const [confirmDelete, setConfirmDelete] = useState(null)

    // 过滤：只显示正在下载或已完成的任务（排除仅解析的）
    // 注意：不能用 done 或 progress 判断，因为解析后 WebTorrent 会认为"完成"（因为没有选择任何文件）
    const activeTorrents = torrents.filter(t =>
        t.status === 'streaming' ||
        t.status === 'downloading' ||
        t.status === 'completed'
        // 不使用 t.done 或 t.progress > 0，因为解析后也可能满足这些条件
    )

    // 处理暂停/恢复
    const handleTogglePause = async (torrent) => {
        if (torrent.isPaused) {
            await resumeTorrent(torrent.infoHash)
        } else {
            await pauseTorrent(torrent.infoHash)
        }
    }

    // 处理删除
    const handleDelete = async (torrentId, deleteFiles = false) => {
        await removeTorrent(torrentId, deleteFiles)
        setConfirmDelete(null)
    }

    // 播放视频
    const handlePlayVideo = (file) => {
        setSelectedVideo({
            file,
            streamUrl: file.streamUrl,
        })
    }

    return (
        <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="h-full flex flex-col"
        >
            {/* 页面标题 */}
            <div className="mb-6">
                <h1 className="text-2xl font-bold text-gradient flex items-center gap-2">
                    <HiOutlineDownload className="w-7 h-7 text-blue-400" />
                    下载管理
                </h1>
                <p className="text-gray-500 mt-1">管理所有下载任务 📥</p>
            </div>

            {/* 下载列表 */}
            <div className="flex-1 overflow-auto space-y-4">
                <AnimatePresence>
                    {activeTorrents.length > 0 ? (
                        activeTorrents.map((torrent, index) => (
                            <motion.div
                                key={torrent.infoHash}
                                initial={{ opacity: 0, x: -20 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: 20 }}
                                transition={{ delay: index * 0.05 }}
                                className="card"
                            >
                                {/* 种子头部 */}
                                <div className="flex items-start gap-4">
                                    {/* 状态图标 */}
                                    <div className={`p-3 rounded-xl ${torrent.done ? 'bg-green-400/20' :
                                        torrent.isPaused ? 'bg-yellow-400/20' : 'bg-blue-400/20'
                                        }`}>
                                        {torrent.done ? (
                                            <span className="text-2xl">✅</span>
                                        ) : torrent.isPaused ? (
                                            <HiOutlinePause className="w-6 h-6 text-yellow-500" />
                                        ) : (
                                            <HiOutlineDownload className="w-6 h-6 text-blue-500 animate-pulse" />
                                        )}
                                    </div>

                                    {/* 种子信息 */}
                                    <div className="flex-1 min-w-0">
                                        <h3 className="font-semibold text-gray-700 truncate" title={torrent.name}>
                                            {torrent.name}
                                        </h3>

                                        {/* 进度条 - 仅在未完成时显示 */}
                                        {!torrent.done && (
                                            <div className="mt-2">
                                                <ProgressBar progress={torrent.progress} />
                                            </div>
                                        )}

                                        {/* 统计信息 */}
                                        <div className="mt-2 flex flex-wrap gap-4 text-sm text-gray-500">
                                            {torrent.done ? (
                                                <span className="flex items-center gap-1 text-green-600 font-medium">
                                                    ✅ 完成
                                                </span>
                                            ) : (
                                                <>
                                                    <span className="flex items-center gap-1">
                                                        <HiOutlineArrowDown className="w-4 h-4 text-green-500" />
                                                        {formatSpeed(torrent.downloadSpeed)}
                                                    </span>
                                                    <span className="flex items-center gap-1">
                                                        <HiOutlineArrowUp className="w-4 h-4 text-blue-500" />
                                                        {formatSpeed(torrent.uploadSpeed)}
                                                    </span>
                                                </>
                                            )}
                                            <span className="flex items-center gap-1">
                                                <HiOutlineUsers className="w-4 h-4 text-purple-500" />
                                                {torrent.numPeers} Peers
                                            </span>
                                            <span>
                                                {formatSize(torrent.downloaded)} / {formatSize(torrent.length)}
                                            </span>
                                            {!torrent.done && (
                                                <span>预计: {formatTime(torrent.timeRemaining)}</span>
                                            )}
                                        </div>
                                    </div>

                                    {/* 操作按钮 */}
                                    <div className="flex items-center gap-2">
                                        {!torrent.done && (
                                            <button
                                                onClick={() => handleTogglePause(torrent)}
                                                className={`p-2 rounded-lg transition-colors ${torrent.isPaused
                                                    ? 'bg-green-400/20 hover:bg-green-400/30 text-green-600'
                                                    : 'bg-yellow-400/20 hover:bg-yellow-400/30 text-yellow-600'
                                                    }`}
                                                title={torrent.isPaused ? '继续' : '暂停'}
                                            >
                                                {torrent.isPaused ? (
                                                    <HiOutlinePlay className="w-5 h-5" />
                                                ) : (
                                                    <HiOutlinePause className="w-5 h-5" />
                                                )}
                                            </button>
                                        )}

                                        <button
                                            onClick={() => setExpandedTorrent(
                                                expandedTorrent === torrent.infoHash ? null : torrent.infoHash
                                            )}
                                            className="p-2 rounded-lg bg-blue-400/20 hover:bg-blue-400/30 text-blue-600 transition-colors"
                                            title="查看文件"
                                        >
                                            <HiOutlineFolder className="w-5 h-5" />
                                        </button>

                                        <button
                                            onClick={() => setConfirmDelete(torrent.infoHash)}
                                            className="p-2 rounded-lg bg-red-400/20 hover:bg-red-400/30 text-red-600 transition-colors"
                                            title="删除"
                                        >
                                            <HiOutlineTrash className="w-5 h-5" />
                                        </button>
                                    </div>
                                </div>

                                {/* 展开的文件列表 */}
                                <AnimatePresence>
                                    {expandedTorrent === torrent.infoHash && (
                                        <motion.div
                                            initial={{ opacity: 0, height: 0 }}
                                            animate={{ opacity: 1, height: 'auto' }}
                                            exit={{ opacity: 0, height: 0 }}
                                            className="mt-4 pt-4 border-t border-white/20"
                                        >
                                            <FileList
                                                files={torrent.files}
                                                onPlayVideo={handlePlayVideo}
                                            />
                                        </motion.div>
                                    )}
                                </AnimatePresence>

                                {/* 删除确认对话框 */}
                                <AnimatePresence>
                                    {confirmDelete === torrent.infoHash && (
                                        <motion.div
                                            initial={{ opacity: 0 }}
                                            animate={{ opacity: 1 }}
                                            exit={{ opacity: 0 }}
                                            className="mt-4 p-4 rounded-xl bg-red-500/10 border border-red-500/30"
                                        >
                                            <p className="text-red-600 font-medium mb-3">确定要删除这个任务吗？</p>
                                            <div className="flex gap-2">
                                                <button
                                                    onClick={() => handleDelete(torrent.infoHash, false)}
                                                    className="px-4 py-2 rounded-lg bg-red-500 hover:bg-red-600 text-white transition-colors"
                                                >
                                                    仅删除任务
                                                </button>
                                                <button
                                                    onClick={() => handleDelete(torrent.infoHash, true)}
                                                    className="px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white transition-colors"
                                                >
                                                    删除任务和文件
                                                </button>
                                                <button
                                                    onClick={() => setConfirmDelete(null)}
                                                    className="px-4 py-2 rounded-lg bg-gray-200 hover:bg-gray-300 text-gray-700 transition-colors"
                                                >
                                                    取消
                                                </button>
                                            </div>
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                            </motion.div>
                        ))
                    ) : (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="h-full flex items-center justify-center"
                        >
                            <div className="text-center text-gray-400">
                                <div className="text-6xl mb-4 animate-float">📥</div>
                                <p className="text-lg">暂无下载任务</p>
                                <p className="text-sm mt-2">在解析页面点击播放或下载按钮开始下载</p>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* 视频播放器 */}
            <AnimatePresence>
                {selectedVideo && (
                    <VideoPlayer
                        file={selectedVideo.file}
                        streamUrl={selectedVideo.streamUrl}
                        onClose={() => setSelectedVideo(null)}
                    />
                )}
            </AnimatePresence>
        </motion.div>
    )
}

export default DownloadPage
