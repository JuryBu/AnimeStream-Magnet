import { createContext, useContext, useState, useEffect } from 'react'
import api from '../api'
import { useWallpaper } from './useWallpaper.jsx'
import { useThemeColor } from './useThemeColor.js'

const ThemeContext = createContext(null)

// 固定预设（dark 与 Stage 2 现有深色玻璃一致；light 为浅色玻璃深色字）
const PRESETS = {
    dark: {
        sidebar: 'rgba(24, 24, 42, 0.62)',
        content: 'rgba(22, 22, 40, 0.55)',
        text: 'rgba(240, 240, 248, 0.92)',
        sidebarText: 'rgba(255, 255, 255, 0.85)',
        veilRgb: '10, 10, 22',
        windowBg: '#1a1a2e',
        dataTheme: 'dark',
    },
    light: {
        sidebar: 'rgba(255, 255, 255, 0.62)',
        content: 'rgba(255, 255, 255, 0.60)',
        text: '#2a2a3a',
        sidebarText: 'rgba(40, 40, 60, 0.88)',
        veilRgb: '255, 255, 255',
        windowBg: '#f5f0f5',
        dataTheme: 'light',
    },
}

export function ThemeProvider({ children }) {
    const [themeMode, setThemeModeState] = useState('dark')
    const { currentWallpaper } = useWallpaper()
    const tokens = useThemeColor(currentWallpaper, themeMode)

    // 初次加载持久化的主题模式
    useEffect(() => {
        api.getThemeMode().then(m => { if (m) setThemeModeState(m) }).catch(() => { })
    }, [])

    const setThemeMode = (mode) => {
        setThemeModeState(mode)
        api.setThemeMode(mode).catch(() => { })
    }

    // 注入 CSS 变量 + data-theme（驱动灰字remap）+ 回写窗口底色
    useEffect(() => {
        const root = document.documentElement
        let v
        if (themeMode === 'wallpaper' && tokens) {
            v = {
                sidebar: tokens.sidebarGlass,
                content: tokens.contentGlass,
                text: tokens.textPrimary,
                sidebarText: tokens.textPrimary,
                veilRgb: tokens.isDarkWallpaper ? '10, 10, 22' : '255, 255, 255',
                windowBg: tokens.windowBg,
                dataTheme: tokens.isDarkWallpaper ? 'dark' : 'light',
            }
        } else {
            v = PRESETS[themeMode === 'light' ? 'light' : 'dark']
        }
        root.style.setProperty('--surface-sidebar', v.sidebar)
        root.style.setProperty('--surface-content', v.content)
        root.style.setProperty('--surface-text', v.text)
        root.style.setProperty('--sidebar-text', v.sidebarText)
        root.style.setProperty('--veil-rgb', v.veilRgb)
        root.dataset.theme = v.dataTheme
        api.setWindowBg(v.windowBg).catch(() => { })
    }, [themeMode, tokens])

    return (
        <ThemeContext.Provider value={{ themeMode, setThemeMode }}>
            {children}
        </ThemeContext.Provider>
    )
}

export function useTheme() {
    const ctx = useContext(ThemeContext)
    if (!ctx) throw new Error('useTheme must be used within a ThemeProvider')
    return ctx
}
