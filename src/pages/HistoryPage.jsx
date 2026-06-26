import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
    HiOutlineClock,
    HiOutlineTrash,
    HiOutlineLink,
    HiOutlineRefresh,
    HiOutlineClipboardCopy
} from 'react-icons/hi'
import { useNavigate } from 'react-router-dom'
import { useHistory } from '../hooks/useHistory'
import { useParse } from '../hooks/useParse.jsx'

// 格式化时间戳
function formatTimestamp(timestamp) {
    const date = new Date(timestamp)
    const now = new Date()
    const diff = now - date

    // 不到1分钟
    if (diff < 60000) {
        return '刚刚'
    }
    // 不到1小时
    if (diff < 3600000) {
        return `${Math.floor(diff / 60000)} 分钟前`
    }
    // 不到1天
    if (diff < 86400000) {
        return `${Math.floor(diff / 3600000)} 小时前`
    }
    // 超过1天
    return date.toLocaleDateString('zh-CN', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    })
}

function HistoryPage() {
    const { history, maxItems, clearHistory, removeHistoryItem, updateMaxItems } = useHistory()
    const [showClearConfirm, setShowClearConfirm] = useState(false)
    const [selectedMaxItems, setSelectedMaxItems] = useState(maxItems)
    const navigate = useNavigate()
    const { addMagnet } = useParse()

    // 一键重解析：跳转解析页 + 丢回解析流程（useParse 是全局 Context，跳页后仍继续）
    const handleReparse = (magnetUri) => {
        if (!magnetUri) return
        navigate('/')
        addMagnet(magnetUri)
    }

    // 处理清空历史
    const handleClearHistory = async () => {
        await clearHistory()
        setShowClearConfirm(false)
    }

    // 处理最大记录数变更
    const handleMaxItemsChange = async (value) => {
        const num = parseInt(value, 10)
        if (num > 0 && num <= 1000) {
            setSelectedMaxItems(num)
            await updateMaxItems(num)
        }
    }

    // 复制磁力链接
    const copyMagnet = async (magnetUri) => {
        try {
            await navigator.clipboard.writeText(magnetUri)
            // 可以添加一个 toast 提示
        } catch (err) {
            console.error('Failed to copy:', err)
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
            <div className="mb-6 flex items-center justify-between">
                <div>
                    <h1 className="text-2xl font-bold text-gradient flex items-center gap-2">
                        <HiOutlineClock className="w-7 h-7 text-purple-400" />
                        历史记录
                    </h1>
                    <p className="text-gray-500 mt-1">查看解析和下载历史 📜</p>
                </div>

                {/* 操作按钮 */}
                <div className="flex items-center gap-3">
                    {/* 最大记录数设置 */}
                    <div className="flex items-center gap-2 text-sm text-gray-500">
                        <span>保留最近</span>
                        <select
                            value={selectedMaxItems}
                            onChange={(e) => handleMaxItemsChange(e.target.value)}
                            className="px-2 py-1 rounded-lg bg-white/30 border border-white/30 text-gray-700 outline-none"
                        >
                            <option value="50">50</option>
                            <option value="100">100</option>
                            <option value="200">200</option>
                            <option value="500">500</option>
                        </select>
                        <span>条</span>
                    </div>

                    {/* 清空按钮 */}
                    {history.length > 0 && (
                        <button
                            onClick={() => setShowClearConfirm(true)}
                            className="px-4 py-2 rounded-lg bg-red-400/20 hover:bg-red-400/30 text-red-600 transition-colors flex items-center gap-2"
                        >
                            <HiOutlineTrash className="w-4 h-4" />
                            清空历史
                        </button>
                    )}
                </div>
            </div>

            {/* 清空确认对话框 */}
            <AnimatePresence>
                {showClearConfirm && (
                    <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="mb-4 p-4 rounded-xl bg-red-500/10 border border-red-500/30"
                    >
                        <p className="text-red-600 font-medium mb-3">确定要清空所有历史记录吗？</p>
                        <div className="flex gap-2">
                            <button
                                onClick={handleClearHistory}
                                className="px-4 py-2 rounded-lg bg-red-500 hover:bg-red-600 text-white transition-colors"
                            >
                                确认清空
                            </button>
                            <button
                                onClick={() => setShowClearConfirm(false)}
                                className="px-4 py-2 rounded-lg bg-gray-200 hover:bg-gray-300 text-gray-700 transition-colors"
                            >
                                取消
                            </button>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* 历史记录列表 */}
            <div className="flex-1 overflow-auto">
                <AnimatePresence>
                    {history.length > 0 ? (
                        <div className="space-y-3">
                            {history.map((item, index) => (
                                <motion.div
                                    key={item.timestamp}
                                    initial={{ opacity: 0, x: -20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: 20 }}
                                    transition={{ delay: index * 0.03 }}
                                    className="card flex items-center gap-4 py-3"
                                >
                                    {/* 类型图标 */}
                                    <div className={`p-2 rounded-lg ${item.type === 'magnet' ? 'bg-purple-400/20' : 'bg-blue-400/20'
                                        }`}>
                                        <HiOutlineLink className={`w-5 h-5 ${item.type === 'magnet' ? 'text-purple-500' : 'text-blue-500'
                                            }`} />
                                    </div>

                                    {/* 信息 */}
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <p className="font-medium text-gray-700 truncate" title={item.name}>
                                                {item.name || '未知名称'}
                                            </p>
                                            {/* 状态标签 */}
                                            {item.status === 'completed' ? (
                                                <span className="px-2 py-0.5 text-xs rounded-full bg-green-100 text-green-600">
                                                    ✅ 已完成
                                                </span>
                                            ) : item.status === 'downloading' ? (
                                                <span className="px-2 py-0.5 text-xs rounded-full bg-blue-100 text-blue-600 animate-pulse">
                                                    ⬇️ 下载中
                                                </span>
                                            ) : item.status === 'streaming' ? (
                                                <span className="px-2 py-0.5 text-xs rounded-full bg-purple-100 text-purple-600">
                                                    ▶️ 播放中
                                                </span>
                                            ) : (
                                                <span className="px-2 py-0.5 text-xs rounded-full bg-gray-100 text-gray-500">
                                                    📋 仅解析
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-gray-400 truncate" title={item.magnetUri}>
                                            {item.magnetUri?.slice(0, 60)}...
                                        </p>
                                    </div>

                                    {/* 时间 */}
                                    <span className="text-sm text-gray-400 whitespace-nowrap">
                                        {formatTimestamp(item.timestamp)}
                                    </span>

                                    {/* 操作按钮 */}
                                    <div className="flex items-center gap-1">
                                        <button
                                            onClick={() => handleReparse(item.magnetUri)}
                                            className="p-2 rounded-lg hover:bg-white/30 text-gray-500 hover:text-purple-500 transition-colors"
                                            title="重新解析"
                                        >
                                            <HiOutlineRefresh className="w-4 h-4" />
                                        </button>
                                        <button
                                            onClick={() => copyMagnet(item.magnetUri)}
                                            className="p-2 rounded-lg hover:bg-white/30 text-gray-500 hover:text-blue-500 transition-colors"
                                            title="复制磁力链接"
                                        >
                                            <HiOutlineClipboardCopy className="w-4 h-4" />
                                        </button>
                                        <button
                                            onClick={() => removeHistoryItem(item.timestamp)}
                                            className="p-2 rounded-lg hover:bg-red-400/20 text-gray-500 hover:text-red-500 transition-colors"
                                            title="删除"
                                        >
                                            <HiOutlineTrash className="w-4 h-4" />
                                        </button>
                                    </div>
                                </motion.div>
                            ))}
                        </div>
                    ) : (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="h-full flex items-center justify-center"
                        >
                            <div className="text-center text-gray-400">
                                <div className="text-6xl mb-4 animate-float">📜</div>
                                <p className="text-lg">暂无历史记录</p>
                                <p className="text-sm mt-2">解析过的磁力链接会显示在这里</p>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* 统计信息 */}
            {history.length > 0 && (
                <div className="mt-4 pt-4 border-t border-white/20 text-center text-sm text-gray-400">
                    共 {history.length} 条历史记录 · 最多保留 {maxItems} 条
                </div>
            )}
        </motion.div>
    )
}

export default HistoryPage
