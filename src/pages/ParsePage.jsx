import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { HiOutlineLink, HiOutlineSearch, HiOutlineSparkles, HiOutlineX } from 'react-icons/hi'
import { useParse } from '../hooks/useParse.jsx'
import FileList from '../components/FileList'
import VideoPlayer from '../components/VideoPlayer'
import api from '../api'

function ParsePage() {
    const {
        magnetUri,
        setMagnetUri,
        parsedTorrents,
        parsingLinks,
        isLoading,
        error,
        addMagnet,
        removeParsedTorrent,
        cancelParsing,
        cancelAllParsing,
        clearError,
    } = useParse()

    const [selectedVideo, setSelectedVideo] = useState(null)
    const [downloadingStatus, setDownloadingStatus] = useState({})

    // 处理解析
    const handleParse = () => {
        if (!magnetUri.trim()) return
        addMagnet(magnetUri)
        // 不清空输入，保持状态
    }

    // 播放视频
    const handlePlayVideo = (file) => {
        setSelectedVideo({
            file,
            streamUrl: file.streamUrl,
        })
    }

    // 下载文件
    const handleDownload = async (torrentId, fileIndex) => {
        const key = `${torrentId}-${fileIndex}`
        setDownloadingStatus(prev => ({ ...prev, [key]: 'downloading' }))
        try {
            await api.downloadFile(torrentId, fileIndex)
            setDownloadingStatus(prev => ({ ...prev, [key]: 'done' }))
        } catch (err) {
            console.error('下载失败:', err)
            setDownloadingStatus(prev => ({ ...prev, [key]: 'error' }))
        }
    }

    // 输入框回车事件
    const handleKeyPress = (e) => {
        if (e.key === 'Enter') {
            handleParse()
        }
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
                    <HiOutlineSparkles className="w-7 h-7 text-pink-400" />
                    磁力链接解析
                </h1>
                <p className="text-gray-500 mt-1">输入磁力链接，即可边下边播 ✨</p>
            </div>

            {/* 输入区域 */}
            <div className="mb-6">
                <div className="flex gap-3">
                    <div className="flex-1 relative">
                        <HiOutlineLink className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                        <input
                            type="text"
                            value={magnetUri}
                            onChange={(e) => setMagnetUri(e.target.value)}
                            onKeyPress={handleKeyPress}
                            placeholder="magnet:?xt=urn:btih:..."
                            className="input-glass pl-12 pr-4"
                        />
                    </div>
                    <button
                        onClick={handleParse}
                        disabled={isLoading || !magnetUri.trim()}
                        className="btn-primary flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isLoading ? (
                            <>
                                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                <span>解析中...</span>
                            </>
                        ) : (
                            <>
                                <HiOutlineSearch className="w-5 h-5" />
                                <span>解析</span>
                            </>
                        )}
                    </button>
                </div>

                {/* 正在解析的链接 */}
                <AnimatePresence>
                    {parsingLinks.length > 0 && (
                        <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            className="mt-3 p-3 rounded-xl bg-blue-500/10 border border-blue-500/30"
                        >
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-sm text-blue-600">⏳ 正在后台解析 {parsingLinks.length} 个链接...</span>
                                <button
                                    onClick={cancelAllParsing}
                                    className="text-xs px-2 py-1 bg-red-500/20 hover:bg-red-500/30 text-red-600 rounded transition-colors"
                                >
                                    全部中止
                                </button>
                            </div>
                            <div className="space-y-1 max-h-20 overflow-auto">
                                {parsingLinks.map((link, i) => (
                                    <div key={i} className="flex items-center justify-between gap-2 text-xs text-gray-500">
                                        <span className="truncate flex-1">{link.substring(0, 50)}...</span>
                                        <button
                                            onClick={() => cancelParsing(link)}
                                            className="p-1 hover:bg-red-500/20 text-gray-400 hover:text-red-500 rounded shrink-0"
                                            title="中止解析"
                                        >
                                            <HiOutlineX className="w-3 h-3" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* 错误提示 */}
                <AnimatePresence>
                    {error && (
                        <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            className="mt-3 p-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-600 flex items-start gap-2"
                        >
                            <span className="flex-1">⚠️ {error}</span>
                            <button onClick={clearError} className="p-1 hover:bg-red-500/20 rounded">
                                <HiOutlineX className="w-4 h-4" />
                            </button>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* 解析结果 */}
            <div className="flex-1 overflow-auto">
                <AnimatePresence mode="wait">
                    {parsedTorrents.length > 0 ? (
                        <motion.div
                            key="result"
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -20 }}
                            className="space-y-4"
                        >
                            {parsedTorrents.map((torrent, index) => (
                                <div key={torrent.torrentId || index} className="space-y-3">
                                    {/* 种子信息 */}
                                    <div className="card">
                                        <div className="flex items-start justify-between">
                                            <h2 className="text-lg font-bold text-gray-700 mb-2 flex items-center gap-2">
                                                📦 {torrent.name}
                                            </h2>
                                            <button
                                                onClick={() => removeParsedTorrent(torrent.torrentId)}
                                                className="p-1 hover:bg-gray-200 rounded text-gray-400 hover:text-red-500"
                                                title="移除"
                                            >
                                                <HiOutlineX className="w-5 h-5" />
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-4 text-sm text-gray-500">
                                            <span>文件数: {torrent.files?.length || 0}</span>
                                            <span>ID: {torrent.torrentId?.slice(0, 8)}...</span>
                                        </div>
                                    </div>

                                    {/* 文件列表 */}
                                    <div className="card">
                                        <h3 className="font-semibold text-gray-700 mb-3 flex items-center gap-2">
                                            📁 文件列表
                                        </h3>
                                        <FileList
                                            files={torrent.files}
                                            onPlayVideo={handlePlayVideo}
                                            onDownload={handleDownload}
                                            torrentId={torrent.torrentId}
                                        />
                                    </div>
                                </div>
                            ))}
                        </motion.div>
                    ) : (
                        <motion.div
                            key="empty"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="h-full flex items-center justify-center"
                        >
                            <div className="text-center text-gray-400">
                                <div className="text-6xl mb-4 animate-float">🔗</div>
                                <p className="text-lg">请输入磁力链接开始解析</p>
                                <p className="text-sm mt-2">支持多个链接（空格或换行分隔）</p>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* 视频播放器模态框 */}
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

export default ParsePage
