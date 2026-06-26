import { useState, useEffect } from 'react'
import { Routes, Route, useLocation } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
import Sidebar from './components/Sidebar'
import Background from './components/Background'
import TitleBar from './components/TitleBar'
import ContentSurface from './components/ContentSurface'
import ParsePage from './pages/ParsePage'
import DownloadPage from './pages/DownloadPage'
import HistoryPage from './pages/HistoryPage'
import SettingsPage from './pages/SettingsPage'
import StoragePage from './pages/StoragePage'
import FavoritesPage from './pages/FavoritesPage'
import { WallpaperProvider } from './hooks/useWallpaper.jsx'
import { ThemeProvider } from './hooks/useTheme.jsx'
import { ParseProvider } from './hooks/useParse.jsx'
import { FavoritesProvider } from './hooks/useFavorites.jsx'

function App() {
    const location = useLocation()
    const [isLoading, setIsLoading] = useState(true)

    useEffect(() => {
        // 模拟加载动画
        const timer = setTimeout(() => {
            setIsLoading(false)
        }, 1000)
        return () => clearTimeout(timer)
    }, [])

    if (isLoading) {
        return (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-pink-100 via-purple-50 to-blue-100">
                <div className="text-center">
                    <div className="text-6xl mb-4 animate-float">✨</div>
                    <h1 className="text-2xl font-bold text-gradient mb-2">AnimeStream-Magnet</h1>
                    <p className="text-gray-500">正在启动...</p>
                    <div className="mt-4 w-48 mx-auto">
                        <div className="progress-bar">
                            <div className="progress-fill" style={{ width: '60%' }}></div>
                        </div>
                    </div>
                </div>
            </div>
        )
    }

    return (
        <WallpaperProvider>
            <ThemeProvider>
            <ParseProvider>
            <FavoritesProvider>
                <div className="relative w-full h-full flex flex-col">
                    {/* 背景层（fixed 铺满整窗，含标题栏下方）*/}
                    <Background />

                    {/* 顶部自绘标题栏 */}
                    <div className="relative z-50">
                        <TitleBar />
                    </div>

                    {/* 标题栏下方：侧边栏 + 内容（min-h-0 防 flex 滚动塌陷）*/}
                    <div className="relative flex-1 min-h-0">
                        {/* 侧边栏 - 独立层级，确保 Tooltip 不被裁剪 */}
                        <div className="absolute left-0 top-0 h-full z-30">
                            <Sidebar />
                        </div>

                        {/* 页面内容区 */}
                        <div className="relative z-10 h-full pl-20">
                            <main className="h-full p-6 overflow-auto">
                                <ContentSurface>
                                    <AnimatePresence mode="wait">
                                        <Routes location={location} key={location.pathname}>
                                            <Route path="/" element={<ParsePage />} />
                                            <Route path="/downloads" element={<DownloadPage />} />
                                            <Route path="/history" element={<HistoryPage />} />
                                            <Route path="/favorites" element={<FavoritesPage />} />
                                            <Route path="/storage" element={<StoragePage />} />
                                            <Route path="/settings" element={<SettingsPage />} />
                                        </Routes>
                                    </AnimatePresence>
                                </ContentSurface>
                            </main>
                        </div>
                    </div>
                </div>
            </FavoritesProvider>
            </ParseProvider>
            </ThemeProvider>
        </WallpaperProvider>
    )
}

export default App
