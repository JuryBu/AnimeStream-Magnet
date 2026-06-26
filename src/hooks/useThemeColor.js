import { useState, useEffect } from 'react'

// 把壁纸图缩小到 32×32 采样平均色 + 感知亮度（零依赖，不引 color-thief）
function sampleImageColor(url) {
    return new Promise((resolve) => {
        const img = new Image()
        img.crossOrigin = 'anonymous'  // file:// 同源不会污染，显式声明更稳
        img.onload = () => {
            const size = 32
            const canvas = document.createElement('canvas')
            canvas.width = size
            canvas.height = size
            const ctx = canvas.getContext('2d', { willReadFrequently: true })
            ctx.drawImage(img, 0, 0, size, size)
            let r = 0, g = 0, b = 0, n = 0
            try {
                const { data } = ctx.getImageData(0, 0, size, size)
                for (let i = 0; i < data.length; i += 4) {
                    if (data[i + 3] < 16) continue  // 跳过近透明像素
                    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
                }
            } catch (e) {
                resolve(null); return  // 跨域污染兜底 → 降级回固定预设
            }
            if (!n) { resolve(null); return }
            r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n)
            const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255  // ITU-R BT.601
            resolve({ r, g, b, luminance })
        }
        img.onerror = () => resolve(null)
        img.src = url
    })
}

// 由采样色派生整套主题 token
function deriveTokens(sample) {
    if (!sample) return null
    const { r, g, b, luminance } = sample
    const isDarkWallpaper = luminance < 0.5
    const hex = (arr) => '#' + arr.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
    return {
        accentRgb: `${r}, ${g}, ${b}`,
        // 暗壁纸 → 壁纸暗化版玻璃；亮壁纸 → 浅色玻璃
        sidebarGlass: isDarkWallpaper
            ? `rgba(${Math.round(r * 0.35)}, ${Math.round(g * 0.35)}, ${Math.round(b * 0.45)}, 0.62)`
            : 'rgba(255, 255, 255, 0.62)',
        contentGlass: isDarkWallpaper
            ? 'rgba(20, 20, 35, 0.5)'
            : 'rgba(255, 255, 255, 0.58)',
        textPrimary: isDarkWallpaper ? 'rgba(240,240,248,0.92)' : '#2a2a3a',
        windowBg: hex([r * (isDarkWallpaper ? 0.5 : 0.85), g * (isDarkWallpaper ? 0.5 : 0.85), b * (isDarkWallpaper ? 0.5 : 0.85)]),
        isDarkWallpaper,
    }
}

// 仅在 themeMode==='wallpaper' 且有壁纸时采样，否则返回 null（用固定预设）
export function useThemeColor(currentWallpaper, themeMode) {
    const [tokens, setTokens] = useState(null)
    useEffect(() => {
        if (themeMode !== 'wallpaper' || !currentWallpaper) { setTokens(null); return }
        let alive = true
        sampleImageColor(currentWallpaper).then(s => { if (alive) setTokens(deriveTokens(s)) })
        return () => { alive = false }
    }, [currentWallpaper, themeMode])
    return tokens
}
