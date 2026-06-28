import { useRef, useState, useEffect } from 'react'
import Plyr from 'plyr-react'
import 'plyr-react/plyr.css'
import { motion, AnimatePresence } from 'framer-motion'
import { HiOutlineExternalLink, HiOutlineX, HiOutlineExclamation } from 'react-icons/hi'

// 不支持直接播放的格式
const UNSUPPORTED_FORMATS = ['.mkv', '.avi', '.wmv', '.flv', '.rmvb', '.rm']
const HEVC_WARNING_FORMATS = ['.mkv', '.mp4']  // 可能包含 H.265
const MAX_RETRY = 6
const RETRY_INTERVAL = 4000
// 「有连接但传不动」(弱种/假死种)判定：连续 N 次探测数据零增长即提前失败，治「傻等」
const STALL_LIMIT = 3

function VideoPlayer({ file, streamUrl, onClose }) {
    const playerRef = useRef(null)
    const [showWarning, setShowWarning] = useState(false)
    const [errorMessage, setErrorMessage] = useState('')
    // 播放状态机：probing(探测中) | buffering(缓冲中,自动重试) | ready(可播) | failed(真失败)
    const [playerState, setPlayerState] = useState('probing')
    const [retryCount, setRetryCount] = useState(0)
    const [isDeadTorrent, setIsDeadTorrent] = useState(false)  // 死种(全网无源)：外部播放器也救不了
    const retryRef = useRef(0)
    const lastDownloadedRef = useRef(0)  // 上次探测的已下载字节(判数据是否在增长)
    const stalledRef = useRef(0)         // 连续零增长次数(有连接但传不动)

    const fileExtension = file?.name?.toLowerCase().slice(file.name.lastIndexOf('.')) || ''
    const isUnsupported = UNSUPPORTED_FORMATS.includes(fileExtension)
    const mightBeHEVC = HEVC_WARNING_FORMATS.includes(fileExtension)

    // 视频源配置
    const videoSources = {
        type: 'video',
        sources: [
            {
                src: streamUrl,
                type: fileExtension === '.webm' ? 'video/webm' : 'video/mp4',
            },
        ],
    }

    // Plyr 配置
    const plyrOptions = {
        controls: [
            'play-large',
            'play',
            'progress',
            'current-time',
            'duration',
            'mute',
            'volume',
            'settings',
            'pip',
            'fullscreen',
        ],
        settings: ['quality', 'speed'],
        ratio: '16:9',
        keyboard: { focused: true, global: true },
    }

    // 在系统播放器中打开
    const openInExternalPlayer = async () => {
        if (window.electronAPI) {
            await window.electronAPI.openInExternalPlayer(streamUrl)
        }
    }

    // 后端就绪探测 + 503 自动重试（替代旧的 15 秒死等：按后端状态码区分「缓冲中」vs「真失败」）
    useEffect(() => {
        if (isUnsupported) {
            setPlayerState('failed')
            setShowWarning(true)
            setErrorMessage('该视频格式不支持浏览器播放')
            return
        }
        let cancelled = false
        let timer = null
        const probe = async () => {
            try {
                const res = await fetch(streamUrl, { headers: { Range: 'bytes=0-1' } })
                if (cancelled) return
                if (res.status === 206 || res.status === 200) {
                    setPlayerState('ready')   // 有数据，交给 Plyr
                } else if (res.status === 503) {
                    // 诚实化（Stage 10）：先读 body 的 code 区分「死种」与「缓冲中」
                    const data = await res.json().catch(() => ({}))
                    if (data.code === 'NO_SOURCE') {
                        // 真死种：全网无人做种，立即诚实告知，别傻等 6 次重试
                        setErrorMessage(data.error || '该资源当前无人做种（死种），无法播放')
                        setIsDeadTorrent(true)
                        setShowWarning(true)
                        setPlayerState('failed')
                    } else {
                        // STREAM_NOT_READY：有 peer 在缓冲。检测「有连接但传输停滞」(弱种/假死种)：
                        // 数据在涨→重置停滞计数继续等；连续零增长达 STALL_LIMIT→提前失败，治「傻等」。
                        const dl = data.downloaded || 0
                        if (dl > lastDownloadedRef.current) {
                            lastDownloadedRef.current = dl
                            stalledRef.current = 0
                        } else {
                            stalledRef.current += 1
                        }
                        if (stalledRef.current >= STALL_LIMIT) {
                            // 有连接却收不到数据 → 弱种/假死种，别再傻等(区别于死种：有 peer，仍可试外部播放器)
                            setErrorMessage(`连接不稳定，数据传输停滞（已连上 ${data.numPeers || 0} 个源但收不到数据），建议稍后重试或换源`)
                            setShowWarning(true)
                            setPlayerState('failed')
                        } else if (retryRef.current < MAX_RETRY) {
                            // 数据在缓冲增长 → 给机会维持重试
                            retryRef.current += 1
                            setRetryCount(retryRef.current)
                            setPlayerState('buffering')
                            timer = setTimeout(probe, RETRY_INTERVAL)
                        } else {
                            // 重试耗尽
                            setErrorMessage(data.error || '视频缓冲超时，请用外部播放器重试')
                            setShowWarning(true)
                            setPlayerState('failed')
                        }
                    }
                } else {
                    const data = await res.json().catch(() => ({}))
                    setErrorMessage(data.error || '视频暂时无法播放，请用外部播放器')
                    setShowWarning(true)
                    setPlayerState('failed')
                }
            } catch (e) {
                if (!cancelled) {
                    setErrorMessage('无法连接流媒体服务')
                    setShowWarning(true)
                    setPlayerState('failed')
                }
            }
        }
        probe()
        return () => { cancelled = true; if (timer) clearTimeout(timer) }
    }, [streamUrl, isUnsupported])

    // 视频真正可播
    const handleCanPlay = () => setPlayerState('ready')

    // <video> 报错：缓冲态下报的网络错是预期的(忽略)；ready 态下才算真失败
    const handleError = () => {
        if (playerState !== 'ready') return
        setPlayerState('failed')
        setShowWarning(true)
        const video = playerRef.current?.plyr?.media
        if (video?.error?.code === video?.error?.MEDIA_ERR_DECODE) {
            setErrorMessage('解码错误：视频格式不支持（可能是 H.265/HEVC），请用外部播放器')
        } else {
            setErrorMessage('视频加载失败，请使用外部播放器')
        }
    }

    const buffering = playerState === 'probing' || playerState === 'buffering'
    const failed = playerState === 'failed'

    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
            onClick={onClose}
        >
            <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="relative w-full max-w-5xl mx-4"
                onClick={(e) => e.stopPropagation()}
            >
                {/* 关闭按钮 */}
                <button
                    onClick={onClose}
                    className="absolute -top-12 right-0 p-2 rounded-full bg-white/20 hover:bg-white/30 transition-colors"
                >
                    <HiOutlineX className="w-6 h-6 text-white" />
                </button>

                {/* 视频标题 */}
                <div className="mb-4 text-white">
                    <h3 className="text-lg font-semibold truncate">{file?.name}</h3>
                    <p className="text-sm text-gray-300">
                        {(file?.size / (1024 * 1024)).toFixed(2)} MB
                    </p>
                </div>

                {/* 视频播放器 */}
                <div className="rounded-2xl overflow-hidden shadow-2xl bg-black relative">
                    {/* 缓冲指示器 */}
                    {buffering && !isUnsupported && (
                        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/50">
                            <div className="text-center">
                                <div className="animate-spin w-12 h-12 border-4 border-purple-500 border-t-transparent rounded-full mx-auto mb-4"></div>
                                <p className="text-white">{playerState === 'probing' ? '正在连接...' : '正在连接 Peer，缓冲中…'}</p>
                                {retryCount > 0 && <p className="text-gray-400 text-sm mt-1">第 {retryCount} 次重试</p>}
                            </div>
                        </div>
                    )}

                    {!failed && !isUnsupported ? (
                        playerState === 'ready' ? (
                            <Plyr
                                ref={playerRef}
                                source={videoSources}
                                options={plyrOptions}
                                onError={handleError}
                                onCanPlay={handleCanPlay}
                            />
                        ) : (
                            // 缓冲占位（缓冲指示器盖在上面），Plyr 仅在 ready 才挂载，避免它先拿到 503
                            <div className="aspect-video bg-gray-900" />
                        )
                    ) : (
                        <div className="aspect-video flex items-center justify-center bg-gray-900">
                            <div className="text-center p-8 max-w-md">
                                <div className="text-6xl mb-4">⚠️</div>
                                <p className="text-white text-lg mb-2">
                                    {errorMessage || '该格式可能不支持浏览器播放'}
                                </p>
                                <p className="text-gray-400 text-sm">{isDeadTorrent ? '建议换一个磁链试试' : '请使用系统播放器观看'}</p>
                            </div>
                        </div>
                    )}
                </div>

                {/* 警告区（Stage 10 诚实化）：死种 vs 格式不支持/缓冲失败 两种形态 */}
                <AnimatePresence>
                    {(showWarning || mightBeHEVC) && (
                        <motion.div
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 10 }}
                            className={`mt-4 p-4 rounded-xl border ${isDeadTorrent ? 'bg-red-500/20 border-red-500/30' : 'bg-yellow-500/20 border-yellow-500/30'}`}
                        >
                            {isDeadTorrent ? (
                                // 死种：外部播放器同样救不了（数据下不到），给「换磁链」建议、不显示打开按钮
                                <div className="flex items-start gap-3">
                                    <HiOutlineExclamation className="w-6 h-6 text-red-400 flex-shrink-0 mt-0.5" />
                                    <div className="flex-1">
                                        <p className="text-red-200 font-medium">该资源当前无人做种（死种）</p>
                                        <p className="text-red-200/70 text-sm mt-1">
                                            全网找不到做种者，内容数据无法下载——这是 P2P 的物理限制，换用 VLC 等其它工具同样无效，建议换一个磁链。
                                        </p>
                                    </div>
                                </div>
                            ) : (
                                <div className="flex items-start gap-3">
                                    <HiOutlineExclamation className="w-6 h-6 text-yellow-400 flex-shrink-0 mt-0.5" />
                                    <div className="flex-1">
                                        <p className="text-yellow-200 font-medium">
                                            {isUnsupported || failed
                                                ? '该视频无法在浏览器播放'
                                                : '如果视频无法正常播放（如 H.265/HEVC 编码）'}
                                        </p>
                                        <p className="text-yellow-200/70 text-sm mt-1">
                                            推荐使用 VLC、PotPlayer 等播放器打开本地流地址
                                        </p>
                                    </div>
                                    <button
                                        onClick={openInExternalPlayer}
                                        className="flex items-center gap-2 px-4 py-2 rounded-xl bg-yellow-500 hover:bg-yellow-400 text-black font-semibold transition-colors"
                                    >
                                        <HiOutlineExternalLink className="w-5 h-5" />
                                        <span>在系统播放器中打开</span>
                                    </button>
                                </div>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>
            </motion.div>
        </motion.div>
    )
}

export default VideoPlayer
