import { useWallpaper } from '../hooks/useWallpaper.jsx'

// 主内容区容器：深色玻璃底 + 受壁纸透明度联动的暗色蒙版（--veil）+ 文字阴影
// 壁纸越实（opacity 越高、越花），蒙版越浓，保证正文始终浮在稳定暗底上清晰可读。
export default function ContentSurface({ children }) {
    const { opacity, currentWallpaper } = useWallpaper()
    // 无壁纸 → 默认渐变背景本就柔和，蒙版给低值；有壁纸 → 随 opacity 线性加浓
    const veil = currentWallpaper ? 0.12 + opacity * 0.30 : 0.10
    return (
        <div
            className="content-surface text-shadow-soft rounded-2xl h-full p-6 overflow-auto"
            style={{ '--veil': veil }}
        >
            {children}
        </div>
    )
}
