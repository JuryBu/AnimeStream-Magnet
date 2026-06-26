import { NavLink } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
    HiOutlineLink,
    HiOutlineDownload,
    HiOutlineClock,
    HiOutlineCog,
    HiOutlineSparkles,
    HiOutlineDatabase,
    HiOutlineStar
} from 'react-icons/hi'

const navItems = [
    { path: '/', icon: HiOutlineLink, label: '解析', emoji: '🔗' },
    { path: '/downloads', icon: HiOutlineDownload, label: '下载', emoji: '📥' },
    { path: '/history', icon: HiOutlineClock, label: '历史', emoji: '📜' },
    { path: '/favorites', icon: HiOutlineStar, label: '收藏', emoji: '⭐' },
    { path: '/storage', icon: HiOutlineDatabase, label: '存储', emoji: '💾' },
    { path: '/settings', icon: HiOutlineCog, label: '设置', emoji: '⚙️' },
]

function Sidebar() {
    return (
        <motion.aside
            initial={{ x: -100, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="w-20 h-full flex flex-col items-center py-6 glass-dark"
        >
            {/* Logo */}
            <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ delay: 0.2, type: 'spring', stiffness: 200 }}
                className="mb-8"
            >
                <div className="w-12 h-12 rounded-2xl gradient-pink flex items-center justify-center shadow-lg animate-pulse-glow">
                    <HiOutlineSparkles className="w-7 h-7 text-white" />
                </div>
            </motion.div>

            {/* 导航项 */}
            <nav className="flex-1 flex flex-col items-center gap-4">
                {navItems.map((item, index) => (
                    <motion.div
                        key={item.path}
                        initial={{ x: -50, opacity: 0 }}
                        animate={{ x: 0, opacity: 1 }}
                        transition={{ delay: 0.1 * (index + 1) }}
                    >
                        <NavLink
                            to={item.path}
                            className={({ isActive }) =>
                                `group relative w-14 h-14 rounded-xl flex flex-col items-center justify-center transition-all duration-300 ${isActive
                                    ? 'bg-white/50 shadow-lg shadow-pink-200/50'
                                    : 'bg-white/20 hover:bg-white/35 hover:shadow-md'
                                }`
                            }
                        >
                            {({ isActive }) => (
                                <>
                                    {/* 激活指示器 */}
                                    {isActive && (
                                        <motion.div
                                            layoutId="activeIndicator"
                                            className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-8 rounded-r-full gradient-pink"
                                            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                                        />
                                    )}

                                    {/* 图标 */}
                                    <item.icon
                                        className="w-6 h-6 transition-colors duration-300"
                                        style={{ color: isActive ? '#f472b6' : 'var(--sidebar-text)' }}
                                    />

                                    {/* 标签 */}
                                    <span
                                        className="text-xs mt-1 font-medium nav-label transition-colors duration-300"
                                        style={{ color: isActive ? '#f472b6' : 'var(--sidebar-text)' }}
                                    >
                                        {item.label}
                                    </span>

                                    {/* Tooltip */}
                                    <div className="absolute left-full ml-2 px-3 py-1.5 rounded-lg bg-gray-800 text-white text-sm opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none whitespace-nowrap z-50">
                                        {item.emoji} {item.label}
                                        <div className="absolute left-0 top-1/2 -translate-x-1 -translate-y-1/2 border-4 border-transparent border-r-gray-800" />
                                    </div>
                                </>
                            )}
                        </NavLink>
                    </motion.div>
                ))}
            </nav>

            {/* 底部装饰 */}
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.6 }}
                className="text-2xl animate-float"
            >
                🌸
            </motion.div>
        </motion.aside>
    )
}

export default Sidebar
