import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import api from '../api'

// 创建壁纸 Context
const WallpaperContext = createContext(null)

// 壁纸 Provider 组件
export function WallpaperProvider({ children }) {
    const [wallpapers, setWallpapers] = useState([])
    const [currentIndex, setCurrentIndex] = useState(0)
    const [mode, setMode] = useState('single')
    const [interval, setIntervalValue] = useState(30000)
    const [opacity, setOpacityValue] = useState(0.8)
    const [isTransitioning, setIsTransitioning] = useState(false)
    const timerRef = useRef(null)

    // 加载壁纸设置
    const loadWallpapers = useCallback(async () => {
        try {
            const data = await api.getWallpapers()
            setWallpapers(data.wallpapers || [])
            setMode(data.mode || 'single')
            setIntervalValue(data.interval || 30000)
            setCurrentIndex(data.currentIndex || 0)
            setOpacityValue(data.opacity !== undefined ? data.opacity : 0.8)
        } catch (err) {
            console.error('Failed to load wallpapers:', err)
        }
    }, [])

    // 初始加载
    useEffect(() => {
        loadWallpapers()
    }, [loadWallpapers])

    // 获取当前壁纸
    const currentWallpaper = wallpapers.length > 0 ? wallpapers[currentIndex % wallpapers.length] : null

    // 切换到下一张壁纸
    const nextWallpaper = useCallback(() => {
        if (wallpapers.length <= 1) return

        setIsTransitioning(true)

        let nextIdx
        if (mode === 'random') {
            do {
                nextIdx = Math.floor(Math.random() * wallpapers.length)
            } while (nextIdx === currentIndex && wallpapers.length > 1)
        } else {
            nextIdx = (currentIndex + 1) % wallpapers.length
        }

        setTimeout(() => {
            setCurrentIndex(nextIdx)
            api.setCurrentWallpaperIndex(nextIdx).catch(console.error)
            setTimeout(() => setIsTransitioning(false), 300)
        }, 300)
    }, [wallpapers.length, currentIndex, mode])

    // 轮播定时器
    useEffect(() => {
        if (timerRef.current) {
            clearInterval(timerRef.current)
            timerRef.current = null
        }

        if (mode !== 'single' && wallpapers.length > 1) {
            timerRef.current = window.setInterval(() => {
                nextWallpaper()
            }, interval)
        }

        return () => {
            if (timerRef.current) {
                clearInterval(timerRef.current)
            }
        }
    }, [mode, wallpapers.length, interval, nextWallpaper])

    // 选择壁纸
    const selectWallpaper = useCallback(async () => {
        try {
            const newWallpapers = await api.selectWallpaper()
            if (newWallpapers) {
                setWallpapers(Array.isArray(newWallpapers) ? newWallpapers : [])
                if (wallpapers.length === 0 && newWallpapers.length > 0) {
                    setCurrentIndex(0)
                }
            }
        } catch (err) {
            console.error('Failed to select wallpaper:', err)
        }
    }, [wallpapers.length])

    // 删除壁纸
    const removeWallpaper = useCallback(async (wp) => {
        try {
            const newWallpapers = await api.removeWallpaper(wp)
            setWallpapers(newWallpapers || [])
            if (currentIndex >= (newWallpapers ? newWallpapers.length : 0)) {
                setCurrentIndex(Math.max(0, (newWallpapers ? newWallpapers.length : 1) - 1))
            }
        } catch (err) {
            console.error('Failed to remove wallpaper:', err)
        }
    }, [currentIndex])

    // 清空壁纸
    const clearWallpapers = useCallback(async () => {
        try {
            await api.clearWallpapers()
            setWallpapers([])
            setCurrentIndex(0)
        } catch (err) {
            console.error('Failed to clear wallpapers:', err)
        }
    }, [])

    // 设置壁纸模式
    const updateMode = useCallback(async (newMode) => {
        setMode(newMode)
        try {
            await api.setWallpaperMode(newMode)
        } catch (err) {
            console.error('Failed to update wallpaper mode:', err)
        }
    }, [])

    // 设置轮播间隔
    const updateInterval = useCallback(async (newInterval) => {
        setIntervalValue(newInterval)
        try {
            await api.setWallpaperInterval(newInterval)
        } catch (err) {
            console.error('Failed to update wallpaper interval:', err)
        }
    }, [])

    // 设置透明度
    const updateOpacity = useCallback(async (newOpacity) => {
        setOpacityValue(newOpacity)
        try {
            await api.setWallpaperOpacity(newOpacity)
        } catch (err) {
            console.error('Failed to update wallpaper opacity:', err)
        }
    }, [])

    // 手动切换到指定壁纸
    const goToWallpaper = useCallback(async (idx) => {
        if (idx >= 0 && idx < wallpapers.length) {
            setIsTransitioning(true)
            setTimeout(() => {
                setCurrentIndex(idx)
                api.setCurrentWallpaperIndex(idx).catch(console.error)
                setTimeout(() => setIsTransitioning(false), 300)
            }, 300)
        }
    }, [wallpapers.length])

    const value = {
        wallpapers,
        currentWallpaper,
        currentIndex,
        mode,
        interval,
        opacity,
        isTransitioning,
        selectWallpaper,
        removeWallpaper,
        clearWallpapers,
        updateMode,
        updateInterval,
        updateOpacity,
        nextWallpaper,
        goToWallpaper,
        reload: loadWallpapers,
    }

    return (
        <WallpaperContext.Provider value={value}>
            {children}
        </WallpaperContext.Provider>
    )
}

// Hook 使用壁纸 Context
export function useWallpaper() {
    const context = useContext(WallpaperContext)
    if (!context) {
        throw new Error('useWallpaper must be used within a WallpaperProvider')
    }
    return context
}
