import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import {
    HiOutlineDatabase,
    HiOutlineFolder,
    HiOutlineTrash,
    HiOutlineRefresh,
    HiOutlineExternalLink,
} from 'react-icons/hi'
import api from '../api'

// 格式化大小
function formatSize(bytes) {
    if (bytes === 0) return '0 B'
    if (!bytes || isNaN(bytes)) return '--'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

function StoragePage() {
    const [directories, setDirectories] = useState({ cachePath: '', downloadPath: '' })
    const [cacheInfo, setCacheInfo] = useState({ size: 0, files: [] })
    const [downloadInfo, setDownloadInfo] = useState({ size: 0, files: [] })
    const [loading, setLoading] = useState(false)
    const [message, setMessage] = useState('')

    // 加载目录信息
    const loadDirectories = async () => {
        setLoading(true)
        try {
            const dirs = await api.getDirectories()
            setDirectories(dirs)

            // 加载目录内容
            const [cache, download] = await Promise.all([
                api.getDirectoryInfo('cache'),
                api.getDirectoryInfo('download'),
            ])
            setCacheInfo(cache || { size: 0, files: [] })
            setDownloadInfo(download || { size: 0, files: [] })
        } catch (err) {
            console.error('Failed to load directories:', err)
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        loadDirectories()
    }, [])

    // 清理缓存
    const handleClearCache = async () => {
        if (!confirm('确定要清理所有缓存吗？这将停止所有下载任务。')) return

        setLoading(true)
        try {
            await api.clearCache()
            setMessage('✅ 缓存已清理')
            loadDirectories()
        } catch (err) {
            setMessage('❌ 清理失败: ' + err.message)
        } finally {
            setLoading(false)
            setTimeout(() => setMessage(''), 3000)
        }
    }

    // 删除单个文件/文件夹
    const handleDeleteItem = async (type, itemPath) => {
        if (!confirm(`确定要删除 ${itemPath} 吗？`)) return

        try {
            await api.deleteStorageItem(type, itemPath)
            setMessage('✅ 已删除')
            loadDirectories()
        } catch (err) {
            setMessage('❌ 删除失败: ' + err.message)
        }
        setTimeout(() => setMessage(''), 3000)
    }

    // 打开文件夹
    const handleOpenFolder = async (path) => {
        await api.showInFolder(path)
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
                    <HiOutlineDatabase className="w-7 h-7 text-purple-400" />
                    存储管理
                </h1>
                <p className="text-gray-500 mt-1">管理缓存和下载文件 💾</p>
            </div>

            {/* 消息提示 */}
            {message && (
                <div className="mb-4 p-3 rounded-xl bg-blue-500/20 text-blue-700">
                    {message}
                </div>
            )}

            {/* 目录卡片 */}
            <div className="flex-1 overflow-auto space-y-6">
                {/* 缓存目录 */}
                <div className="card">
                    <div className="flex items-center justify-between mb-4">
                        <div>
                            <h2 className="text-lg font-semibold text-gray-700 flex items-center gap-2">
                                🗃️ 缓存目录
                            </h2>
                            <p className="text-sm text-gray-500 mt-1 break-all">
                                {directories.cachePath || '加载中...'}
                            </p>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="px-3 py-1 rounded-full bg-purple-100 text-purple-600 text-sm font-medium">
                                {formatSize(cacheInfo.size)}
                            </span>
                            <button
                                onClick={() => handleOpenFolder(directories.cachePath)}
                                className="p-2 rounded-lg bg-blue-400/20 hover:bg-blue-400/30 text-blue-600"
                                title="打开文件夹"
                            >
                                <HiOutlineExternalLink className="w-5 h-5" />
                            </button>
                            <button
                                onClick={handleClearCache}
                                disabled={loading}
                                className="px-4 py-2 rounded-lg bg-red-500 hover:bg-red-600 text-white text-sm disabled:opacity-50"
                            >
                                清理缓存
                            </button>
                        </div>
                    </div>

                    {/* 缓存文件列表 */}
                    {cacheInfo.files && cacheInfo.files.length > 0 ? (
                        <div className="space-y-2 max-h-48 overflow-auto">
                            {cacheInfo.files.map((file, index) => (
                                <div key={index} className="flex items-center justify-between p-2 rounded-lg bg-white/30">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className="text-lg">📁</span>
                                        <span className="text-sm text-gray-700 truncate">{file.name}</span>
                                        <span className="text-xs text-gray-500">{formatSize(file.size)}</span>
                                    </div>
                                    <button
                                        onClick={() => handleDeleteItem('cache', file.name)}
                                        className="p-1 rounded hover:bg-red-100 text-red-500"
                                    >
                                        <HiOutlineTrash className="w-4 h-4" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className="text-center text-gray-400 py-4">缓存目录为空</p>
                    )}
                </div>

                {/* 下载目录 */}
                <div className="card">
                    <div className="flex items-center justify-between mb-4">
                        <div>
                            <h2 className="text-lg font-semibold text-gray-700 flex items-center gap-2">
                                📥 下载目录
                            </h2>
                            <p className="text-sm text-gray-500 mt-1 break-all">
                                {directories.downloadPath || '加载中...'}
                            </p>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="px-3 py-1 rounded-full bg-green-100 text-green-600 text-sm font-medium">
                                {formatSize(downloadInfo.size)}
                            </span>
                            <button
                                onClick={() => handleOpenFolder(directories.downloadPath)}
                                className="p-2 rounded-lg bg-blue-400/20 hover:bg-blue-400/30 text-blue-600"
                                title="打开文件夹"
                            >
                                <HiOutlineExternalLink className="w-5 h-5" />
                            </button>
                            <button
                                onClick={loadDirectories}
                                disabled={loading}
                                className="p-2 rounded-lg bg-gray-200 hover:bg-gray-300 text-gray-600 disabled:opacity-50"
                                title="刷新"
                            >
                                <HiOutlineRefresh className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
                            </button>
                        </div>
                    </div>

                    {/* 下载文件列表 */}
                    {downloadInfo.files && downloadInfo.files.length > 0 ? (
                        <div className="space-y-2 max-h-48 overflow-auto">
                            {downloadInfo.files.map((file, index) => (
                                <div key={index} className="flex items-center justify-between p-2 rounded-lg bg-white/30">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className="text-lg">{file.isDirectory ? '📁' : '📄'}</span>
                                        <span className="text-sm text-gray-700 truncate">{file.name}</span>
                                        <span className="text-xs text-gray-500">{formatSize(file.size)}</span>
                                    </div>
                                    <button
                                        onClick={() => handleDeleteItem('download', file.name)}
                                        className="p-1 rounded hover:bg-red-100 text-red-500"
                                    >
                                        <HiOutlineTrash className="w-4 h-4" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className="text-center text-gray-400 py-4">下载目录为空</p>
                    )}
                </div>

                {/* 说明 */}
                <div className="card bg-gradient-to-r from-pink-50 to-purple-50">
                    <h3 className="font-semibold text-gray-700 mb-2">💡 说明</h3>
                    <ul className="text-sm text-gray-600 space-y-1">
                        <li>• <strong>缓存目录</strong>：存放临时下载数据，可随时清理</li>
                        <li>• <strong>下载目录</strong>：存放已保存的文件，请谨慎删除</li>
                        <li>• 解析磁力链接时只获取元数据，不会自动下载</li>
                        <li>• 播放视频时会缓存必要的数据块</li>
                    </ul>
                </div>
            </div>
        </motion.div>
    )
}

export default StoragePage
