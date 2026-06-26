import { useWallpaper } from '../hooks/useWallpaper.jsx'

function Background() {
    const { currentWallpaper, isTransitioning, opacity } = useWallpaper()

    return (
        <div className="fixed inset-0 z-0">
            {/* 默认渐变背景 */}
            <div
                className="absolute inset-0 bg-gradient-to-br from-pink-100 via-purple-50 to-blue-100"
                style={{ zIndex: -2 }}
            />

            {/* 用户壁纸 */}
            {currentWallpaper && (
                <div
                    className={`absolute inset-0 transition-opacity duration-500 ${isTransitioning ? 'opacity-0' : ''
                        }`}
                    style={{
                        zIndex: -1,
                        opacity: isTransitioning ? 0 : opacity
                    }}
                >
                    <img
                        src={currentWallpaper}
                        alt="Wallpaper"
                        className="w-full h-full object-cover"
                        onError={(e) => {
                            // 图片加载失败时隐藏
                            e.target.style.display = 'none'
                        }}
                    />
                    {/* 壁纸遮罩层，增加可读性 */}
                    <div className="absolute inset-0 bg-black/10" />
                </div>
            )}

            {/* 装饰性粒子效果 */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none" style={{ zIndex: 0 }}>
                {[...Array(6)].map((_, i) => (
                    <div
                        key={i}
                        className="absolute w-2 h-2 rounded-full bg-white/30 animate-float"
                        style={{
                            left: `${15 + i * 15}%`,
                            top: `${10 + (i % 3) * 30}%`,
                            animationDelay: `${i * 0.5}s`,
                            animationDuration: `${3 + i * 0.5}s`,
                        }}
                    />
                ))}

                {/* 星星装饰 */}
                {[...Array(8)].map((_, i) => (
                    <div
                        key={`star-${i}`}
                        className="absolute text-white/20 animate-sparkle"
                        style={{
                            left: `${5 + i * 12}%`,
                            top: `${5 + (i % 4) * 25}%`,
                            fontSize: `${8 + (i % 3) * 4}px`,
                            animationDelay: `${i * 0.3}s`,
                        }}
                    >
                        ✦
                    </div>
                ))}
            </div>
        </div>
    )
}

export default Background
