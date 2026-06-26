import { motion } from 'framer-motion'
import { HiOutlineStar, HiOutlineRefresh, HiOutlineClipboardCopy, HiOutlineTrash } from 'react-icons/hi'
import { useNavigate } from 'react-router-dom'
import { useFavorites } from '../hooks/useFavorites.jsx'
import { useParse } from '../hooks/useParse.jsx'

function FavoritesPage() {
    const { favorites, removeFavorite } = useFavorites()
    const navigate = useNavigate()
    const { addMagnet } = useParse()

    const handleReparse = (magnetUri) => {
        if (!magnetUri) return
        navigate('/')
        addMagnet(magnetUri)
    }

    const copyMagnet = async (m) => {
        try { await navigator.clipboard.writeText(m) } catch (err) { console.error('复制失败:', err) }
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
                    <HiOutlineStar className="w-7 h-7 text-yellow-400" />
                    收藏夹
                </h1>
                <p className="text-gray-500 mt-1">收藏的种子，想看再发起下载 ⭐</p>
            </div>

            {/* 收藏列表 */}
            <div className="flex-1 overflow-auto">
                {favorites.length > 0 ? (
                    <div className="space-y-3">
                        {favorites.map((item, index) => (
                            <motion.div
                                key={item.magnetUri}
                                initial={{ opacity: 0, x: -20 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: index * 0.03 }}
                                className="card flex items-center gap-4 py-3"
                            >
                                <div className="p-2 rounded-lg bg-yellow-400/20">
                                    <HiOutlineStar className="w-5 h-5 text-yellow-500 fill-yellow-400" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="font-medium text-gray-700 truncate" title={item.name}>
                                        {item.name || '未知名称'}
                                    </p>
                                    <p className="text-xs text-gray-400 truncate" title={item.magnetUri}>
                                        {item.magnetUri?.slice(0, 60)}...
                                    </p>
                                    {item.note && <p className="text-xs text-yellow-600 mt-0.5">📝 {item.note}</p>}
                                </div>
                                <div className="flex items-center gap-1">
                                    <button onClick={() => handleReparse(item.magnetUri)}
                                        className="p-2 rounded-lg hover:bg-white/30 text-gray-500 hover:text-purple-500 transition-colors" title="重新解析">
                                        <HiOutlineRefresh className="w-4 h-4" />
                                    </button>
                                    <button onClick={() => copyMagnet(item.magnetUri)}
                                        className="p-2 rounded-lg hover:bg-white/30 text-gray-500 hover:text-blue-500 transition-colors" title="复制磁力链接">
                                        <HiOutlineClipboardCopy className="w-4 h-4" />
                                    </button>
                                    <button onClick={() => removeFavorite(item.magnetUri)}
                                        className="p-2 rounded-lg hover:bg-red-400/20 text-gray-500 hover:text-red-500 transition-colors" title="取消收藏">
                                        <HiOutlineTrash className="w-4 h-4" />
                                    </button>
                                </div>
                            </motion.div>
                        ))}
                    </div>
                ) : (
                    <div className="h-full flex items-center justify-center">
                        <div className="text-center text-gray-400">
                            <div className="text-6xl mb-4 animate-float">⭐</div>
                            <p className="text-lg">还没有收藏的种子</p>
                            <p className="text-sm mt-2">在解析页点 ⭐ 收藏吧</p>
                        </div>
                    </div>
                )}
            </div>
        </motion.div>
    )
}

export default FavoritesPage
