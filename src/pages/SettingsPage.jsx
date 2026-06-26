import { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useDropzone } from 'react-dropzone'
import {
    HiOutlineCog,
    HiOutlinePhotograph,
    HiOutlineFolderOpen,
    HiOutlineTrash,
    HiOutlineRefresh,
    HiOutlineSwitchHorizontal,
    HiOutlinePlus,
    HiOutlineClock,
    HiOutlineX
} from 'react-icons/hi'
import { useWallpaper } from '../hooks/useWallpaper.jsx'
import { useTheme } from '../hooks/useTheme.jsx'

function SettingsPage() {
    const {
        wallpapers,
        currentWallpaper,
        currentIndex,
        mode,
        interval,
        opacity,
        selectWallpaper,
        removeWallpaper,
        clearWallpapers,
        updateMode,
        updateInterval,
        updateOpacity,
        goToWallpaper,
    } = useWallpaper()
    const { themeMode, setThemeMode } = useTheme()

    const [downloadPath, setDownloadPath] = useState('')
    const [showClearConfirm, setShowClearConfirm] = useState(false)

    // 加载下载路径
    useEffect(() => {
        const loadPath = async () => {
            if (window.electronAPI) {
                const path = await window.electronAPI.getDownloadPath()
                setDownloadPath(path || '')
            }
        }
        loadPath()
    }, [])

    // 选择下载路径
    const handleSelectDownloadPath = async () => {
        if (window.electronAPI) {
            const path = await window.electronAPI.selectDownloadPath()
            if (path) {
                setDownloadPath(path)
            }
        }
    }

    // 拖拽上传壁纸
    const onDrop = useCallback(async (acceptedFiles) => {
        if (window.electronAPI && acceptedFiles.length > 0) {
            // 由于安全限制，这里使用选择对话框替代
            await selectWallpaper()
        }
    }, [selectWallpaper])

    const { getRootProps, getInputProps, isDragActive } = useDropzone({
        onDrop,
        accept: {
            'image/*': ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp']
        },
        noClick: true,
    })

    // 清空壁纸确认
    const handleClearWallpapers = async () => {
        await clearWallpapers()
        setShowClearConfirm(false)
    }

    // 轮播模式选项
    const modeOptions = [
        { value: 'single', label: '单张壁纸', icon: '🖼️' },
        { value: 'sequential', label: '顺序轮播', icon: '➡️' },
        { value: 'random', label: '随机轮播', icon: '🎲' },
    ]

    // 轮播间隔选项
    const intervalOptions = [
        { value: 10000, label: '10 秒' },
        { value: 30000, label: '30 秒' },
        { value: 60000, label: '1 分钟' },
        { value: 300000, label: '5 分钟' },
        { value: 600000, label: '10 分钟' },
    ]

    return (
        <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="h-full flex flex-col overflow-auto"
        >
            {/* 页面标题 */}
            <div className="mb-6">
                <h1 className="text-2xl font-bold text-gradient flex items-center gap-2">
                    <HiOutlineCog className="w-7 h-7 text-pink-400" />
                    个性化设置
                </h1>
                <p className="text-gray-500 mt-1">定制你的二次元桌面 ✨</p>
            </div>

            <div className="space-y-6">
                {/* 外观主题 */}
                <div className="card">
                    <h2 className="font-semibold text-gray-700 mb-4 flex items-center gap-2">
                        🎨 外观主题
                    </h2>
                    <div className="grid grid-cols-3 gap-3">
                        {[
                            { value: 'dark', label: '深色玻璃', icon: '🌙', desc: '默认·任何壁纸都清晰' },
                            { value: 'wallpaper', label: '跟随壁纸', icon: '🖼️', desc: '取壁纸主色调' },
                            { value: 'light', label: '浅色玻璃', icon: '☀️', desc: '适合明亮壁纸' },
                        ].map(opt => (
                            <button
                                key={opt.value}
                                onClick={() => setThemeMode(opt.value)}
                                className={`p-3 rounded-xl text-center transition-all ${themeMode === opt.value ? 'bg-pink-400 text-white shadow-lg' : 'bg-white/20 hover:bg-white/30'}`}
                            >
                                <div className="text-2xl mb-1">{opt.icon}</div>
                                <div className="text-sm font-medium">{opt.label}</div>
                                <div className="text-xs opacity-70 mt-0.5">{opt.desc}</div>
                            </button>
                        ))}
                    </div>
                </div>

                {/* 下载路径设置 */}
                <div className="card">
                    <h2 className="font-semibold text-gray-700 mb-4 flex items-center gap-2">
                        <HiOutlineFolderOpen className="w-5 h-5 text-blue-400" />
                        下载路径
                    </h2>
                    <div className="flex gap-3">
                        <input
                            type="text"
                            value={downloadPath}
                            readOnly
                            className="input-glass flex-1 bg-white/20"
                            placeholder="点击右侧按钮选择下载目录"
                        />
                        <button
                            onClick={handleSelectDownloadPath}
                            className="btn-primary"
                        >
                            选择目录
                        </button>
                    </div>
                </div>

                {/* 壁纸设置 */}
                <div className="card">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="font-semibold text-gray-700 flex items-center gap-2">
                            <HiOutlinePhotograph className="w-5 h-5 text-purple-400" />
                            背景壁纸
                        </h2>
                        {wallpapers.length > 0 && (
                            <button
                                onClick={() => setShowClearConfirm(true)}
                                className="text-sm text-red-500 hover:text-red-600 flex items-center gap-1"
                            >
                                <HiOutlineTrash className="w-4 h-4" />
                                清空全部
                            </button>
                        )}
                    </div>

                    {/* 清空确认 */}
                    <AnimatePresence>
                        {showClearConfirm && (
                            <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: 'auto' }}
                                exit={{ opacity: 0, height: 0 }}
                                className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/30"
                            >
                                <p className="text-red-600 text-sm mb-2">确定要清空所有壁纸吗？</p>
                                <div className="flex gap-2">
                                    <button
                                        onClick={handleClearWallpapers}
                                        className="px-3 py-1 rounded-lg bg-red-500 hover:bg-red-600 text-white text-sm transition-colors"
                                    >
                                        确认
                                    </button>
                                    <button
                                        onClick={() => setShowClearConfirm(false)}
                                        className="px-3 py-1 rounded-lg bg-gray-200 hover:bg-gray-300 text-gray-700 text-sm transition-colors"
                                    >
                                        取消
                                    </button>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* 壁纸上传区域 */}
                    <div
                        {...getRootProps()}
                        className={`relative border-2 border-dashed rounded-xl p-6 text-center transition-all ${isDragActive
                            ? 'border-pink-400 bg-pink-50/50'
                            : 'border-gray-300 hover:border-pink-300'
                            }`}
                    >
                        <input {...getInputProps()} />
                        <div className="text-4xl mb-2">🎨</div>
                        <p className="text-gray-600 mb-2">
                            {isDragActive ? '释放鼠标上传图片' : '拖拽图片到这里，或'}
                        </p>
                        <button
                            onClick={selectWallpaper}
                            className="btn-secondary"
                        >
                            <HiOutlinePlus className="w-4 h-4 inline mr-1" />
                            选择图片
                        </button>
                        <p className="text-xs text-gray-400 mt-2">
                            支持 JPG、PNG、GIF、WebP 格式
                        </p>
                    </div>

                    {/* 壁纸列表 */}
                    {wallpapers.length > 0 && (
                        <div className="mt-4">
                            <p className="text-sm text-gray-500 mb-2">
                                已添加 {wallpapers.length} 张壁纸
                            </p>
                            <div className="grid grid-cols-4 gap-3 max-h-48 overflow-auto p-1">
                                {wallpapers.map((wp, index) => (
                                    <motion.div
                                        key={wp}
                                        initial={{ opacity: 0, scale: 0.9 }}
                                        animate={{ opacity: 1, scale: 1 }}
                                        className={`relative group rounded-lg overflow-hidden aspect-video cursor-pointer ${index === currentIndex ? 'ring-2 ring-pink-400' : ''
                                            }`}
                                        onClick={() => goToWallpaper(index)}
                                    >
                                        <img
                                            src={wp}
                                            alt={`壁纸 ${index + 1}`}
                                            className="w-full h-full object-cover"
                                        />
                                        {/* 删除按钮 */}
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation()
                                                removeWallpaper(wp)
                                            }}
                                            className="absolute top-1 right-1 p-1 rounded-full bg-black/50 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                                        >
                                            <HiOutlineX className="w-3 h-3" />
                                        </button>
                                        {/* 当前指示器 */}
                                        {index === currentIndex && (
                                            <div className="absolute bottom-1 left-1 px-2 py-0.5 rounded-full bg-pink-400 text-white text-xs">
                                                当前
                                            </div>
                                        )}
                                    </motion.div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* 壁纸透明度 */}
                    {wallpapers.length > 0 && (
                        <div className="mt-4">
                            <label className="text-sm text-gray-500 mb-2 block flex items-center gap-2">
                                🌫️ 壁纸透明度
                            </label>
                            <div className="flex items-center gap-4">
                                <input
                                    type="range"
                                    min="0.1"
                                    max="1"
                                    step="0.05"
                                    value={opacity}
                                    onChange={(e) => updateOpacity(parseFloat(e.target.value))}
                                    className="flex-1 h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-pink-400"
                                />
                                <span className="text-sm text-gray-600 w-12 text-right">
                                    {Math.round(opacity * 100)}%
                                </span>
                            </div>
                        </div>
                    )}
                </div>

                {/* 轮播设置 */}
                {wallpapers.length > 1 && (
                    <div className="card">
                        <h2 className="font-semibold text-gray-700 mb-4 flex items-center gap-2">
                            <HiOutlineSwitchHorizontal className="w-5 h-5 text-green-400" />
                            轮播设置
                        </h2>

                        {/* 轮播模式 */}
                        <div className="mb-4">
                            <label className="text-sm text-gray-500 mb-2 block">轮播模式</label>
                            <div className="flex gap-2">
                                {modeOptions.map((option) => (
                                    <button
                                        key={option.value}
                                        onClick={() => updateMode(option.value)}
                                        className={`flex-1 py-2 px-3 rounded-xl transition-all flex items-center justify-center gap-2 ${mode === option.value
                                            ? 'bg-pink-400 text-white'
                                            : 'bg-white/30 text-gray-600 hover:bg-white/50'
                                            }`}
                                    >
                                        <span>{option.icon}</span>
                                        <span className="text-sm">{option.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* 轮播间隔 */}
                        {mode !== 'single' && (
                            <div>
                                <label className="text-sm text-gray-500 mb-2 flex items-center gap-1">
                                    <HiOutlineClock className="w-4 h-4" />
                                    切换间隔
                                </label>
                                <div className="flex gap-2 flex-wrap">
                                    {intervalOptions.map((option) => (
                                        <button
                                            key={option.value}
                                            onClick={() => updateInterval(option.value)}
                                            className={`py-1.5 px-3 rounded-lg transition-all text-sm ${interval === option.value
                                                ? 'bg-blue-400 text-white'
                                                : 'bg-white/30 text-gray-600 hover:bg-white/50'
                                                }`}
                                        >
                                            {option.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* 关于 */}
                <div className="card text-center">
                    <div className="text-4xl mb-2">✨</div>
                    <h2 className="font-bold text-gradient text-xl">AnimeStream-Magnet</h2>
                    <p className="text-gray-500 text-sm mt-1">二次元风格磁力链接流媒体播放器</p>
                    <p className="text-gray-400 text-xs mt-2">v1.0.0 · Made with 💖</p>
                </div>
            </div>
        </motion.div>
    )
}

export default SettingsPage
