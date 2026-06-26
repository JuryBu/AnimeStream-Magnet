import { useEffect, useState } from 'react'
import { HiOutlineSparkles } from 'react-icons/hi'
import { VscChromeMinimize, VscChromeMaximize, VscChromeRestore, VscChromeClose } from 'react-icons/vsc'
import api from '../api'

// 自绘玻璃质感标题栏（frame:false 下替代系统原生标题栏）
export default function TitleBar() {
    const [isMax, setIsMax] = useState(false)

    useEffect(() => {
        // 初始同步一次 + 订阅主进程推送；返回的 unsubscribe 在 cleanup 调用
        api.windowIsMaximized().then(setIsMax)
        const unsub = api.onWindowMaximizeState(setIsMax)
        return unsub
    }, [])

    return (
        <div
            className="titlebar flex items-center justify-between h-10 px-3 select-none"
            style={{ WebkitAppRegion: 'drag' }}
        >
            {/* 左：图标 + 标题 */}
            <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg gradient-pink flex items-center justify-center shadow">
                    <HiOutlineSparkles className="w-4 h-4 text-white" />
                </div>
                <span
                    className="text-sm font-semibold tracking-wide text-white/90"
                    style={{ textShadow: '0 1px 3px rgba(0,0,0,0.6)' }}
                >
                    AnimeStream-Magnet
                </span>
            </div>

            {/* 右：窗口控制按钮，整组 no-drag */}
            <div className="flex items-center gap-1" style={{ WebkitAppRegion: 'no-drag' }}>
                <button className="titlebar-btn" title="最小化" onClick={() => api.windowMinimize()}>
                    <VscChromeMinimize className="w-4 h-4" />
                </button>
                <button
                    className="titlebar-btn"
                    title={isMax ? '还原' : '最大化'}
                    onClick={async () => setIsMax(await api.windowToggleMaximize())}
                >
                    {isMax ? <VscChromeRestore className="w-4 h-4" /> : <VscChromeMaximize className="w-4 h-4" />}
                </button>
                <button className="titlebar-btn titlebar-btn-close" title="关闭" onClick={() => api.windowClose()}>
                    <VscChromeClose className="w-4 h-4" />
                </button>
            </div>
        </div>
    )
}
