import { useRef, useState, useEffect } from 'react'
import Plyr from 'plyr-react'
import 'plyr-react/plyr.css'
import { motion, AnimatePresence } from 'framer-motion'
import { HiOutlineExternalLink, HiOutlineX, HiOutlineExclamation } from 'react-icons/hi'

// 不支持直接播放的格式
const UNSUPPORTED_FORMATS = ['.mkv', '.avi', '.wmv', '.flv', '.rmvb', '.rm']
const HEVC_WARNING_FORMATS = ['.mkv', '.mp4']  // 可能包含 H.265

function VideoPlayer({ file, streamUrl, onClose }) {
    const playerRef = useRef(null)
    const [showWarning, setShowWarning] = useState(false)
    const [hasError, setHasError] = useState(false)
    const [errorMessage, setErrorMessage] = useState('')
    const [isLoading, setIsLoading] = useState(true)
    const loadTimeoutRef = useRef(null)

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

    // 处理视频错误
    const handleError = (e) => {
        console.error('视频播放错误:', e)
        setIsLoading(false)
        setHasError(true)
        setShowWarning(true)

        // 尝试获取更详细的错误信息
        const video = playerRef.current?.plyr?.media
        if (video?.error) {
            switch (video.error.code) {
                case video.error.MEDIA_ERR_NETWORK:
                    setErrorMessage('网络错误：无法加载视频流。可能是文件尚未下载或网络问题。')
                    break
                case video.error.MEDIA_ERR_DECODE:
                    setErrorMessage('解码错误：视频格式不支持（可能是 H.265/HEVC）')
                    break
                case video.error.MEDIA_ERR_SRC_NOT_SUPPORTED:
                    setErrorMessage('不支持的格式：请使用外部播放器')
                    break
                default:
                    setErrorMessage('视频加载失败，请使用外部播放器')
            }
        } else {
            setErrorMessage('视频加载失败，可能是文件尚未下载或格式不支持')
        }
    }

    // 视频加载成功
    const handleCanPlay = () => {
        setIsLoading(false)
        if (loadTimeoutRef.current) {
            clearTimeout(loadTimeoutRef.current)
        }
    }

    useEffect(() => {
        if (isUnsupported) {
            setShowWarning(true)
        }

        // 设置加载超时检测（15秒）
        loadTimeoutRef.current = setTimeout(() => {
            if (isLoading && !hasError) {
                setIsLoading(false)
                setHasError(true)
                setShowWarning(true)
                setErrorMessage('加载超时：视频文件可能还没有下载数据。请等待下载开始后重试。')
            }
        }, 15000)

        return () => {
            if (loadTimeoutRef.current) {
                clearTimeout(loadTimeoutRef.current)
            }
        }
    }, [isUnsupported])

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
                    {/* 加载指示器 */}
                    {isLoading && !hasError && !isUnsupported && (
                        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/50">
                            <div className="text-center">
                                <div className="animate-spin w-12 h-12 border-4 border-purple-500 border-t-transparent rounded-full mx-auto mb-4"></div>
                                <p className="text-white">正在加载视频...</p>
                                <p className="text-gray-400 text-sm mt-1">等待数据下载中</p>
                            </div>
                        </div>
                    )}

                    {!isUnsupported && !hasError ? (
                        <Plyr
                            ref={playerRef}
                            source={videoSources}
                            options={plyrOptions}
                            onError={handleError}
                            onCanPlay={handleCanPlay}
                        />
                    ) : (
                        <div className="aspect-video flex items-center justify-center bg-gray-900">
                            <div className="text-center p-8 max-w-md">
                                <div className="text-6xl mb-4">{hasError ? '⚠️' : '🎬'}</div>
                                <p className="text-white text-lg mb-2">
                                    {errorMessage || '该格式可能不支持浏览器播放'}
                                </p>
                                <p className="text-gray-400 text-sm">请使用系统播放器观看</p>
                            </div>
                        </div>
                    )}
                </div>

                {/* 警告和外部播放器按钮 */}
                <AnimatePresence>
                    {(showWarning || mightBeHEVC) && (
                        <motion.div
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 10 }}
                            className="mt-4 p-4 rounded-xl bg-yellow-500/20 border border-yellow-500/30"
                        >
                            <div className="flex items-start gap-3">
                                <HiOutlineExclamation className="w-6 h-6 text-yellow-400 flex-shrink-0 mt-0.5" />
                                <div className="flex-1">
                                    <p className="text-yellow-200 font-medium">
                                        {isUnsupported || hasError
                                            ? '该视频格式不支持浏览器播放'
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
                        </motion.div>
                    )}
                </AnimatePresence>
            </motion.div>
        </motion.div>
    )
}

export default VideoPlayer
