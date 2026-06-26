import { motion } from 'framer-motion'
import {
    HiOutlinePlay,
    HiOutlineDocument,
    HiOutlineFilm,
    HiOutlineMusicNote,
    HiOutlinePhotograph,
    HiOutlineArchive,
    HiOutlineDownload,
    HiOutlineSave,
    HiOutlineCheck,
    HiOutlineExclamation
} from 'react-icons/hi'
import { getHealth } from '../utils/health'

// 根据文件扩展名获取图标
function getFileIcon(fileName) {
    const ext = fileName.toLowerCase().slice(fileName.lastIndexOf('.'))

    const videoExts = ['.mp4', '.mkv', '.avi', '.webm', '.mov', '.wmv', '.flv', '.m4v']
    const audioExts = ['.mp3', '.flac', '.wav', '.aac', '.ogg', '.m4a']
    const imageExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg']
    const archiveExts = ['.zip', '.rar', '.7z', '.tar', '.gz']

    if (videoExts.includes(ext)) return { icon: HiOutlineFilm, color: 'text-purple-400' }
    if (audioExts.includes(ext)) return { icon: HiOutlineMusicNote, color: 'text-blue-400' }
    if (imageExts.includes(ext)) return { icon: HiOutlinePhotograph, color: 'text-green-400' }
    if (archiveExts.includes(ext)) return { icon: HiOutlineArchive, color: 'text-orange-400' }
    return { icon: HiOutlineDocument, color: 'text-gray-400' }
}

// 格式化文件大小
function formatFileSize(bytes) {
    if (bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

// 检查是否为视频文件
function isVideoFile(fileName) {
    const videoExts = ['.mp4', '.mkv', '.avi', '.webm', '.mov', '.wmv', '.flv', '.m4v']
    const ext = fileName.toLowerCase().slice(fileName.lastIndexOf('.'))
    return videoExts.includes(ext)
}

// 转圈 spinner
function Spinner() {
    return <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
}

// 三态按钮内部图标：pending 转圈 / done ✓ / error ✗ / 否则给默认图标
function statusIcon(state, DefaultIcon) {
    if (state === 'pending') return <Spinner />
    if (state === 'done') return <HiOutlineCheck className="w-5 h-5" />
    if (state === 'error') return <HiOutlineExclamation className="w-5 h-5" />
    return <DefaultIcon className="w-5 h-5" />
}

function FileList({ files, onPlayVideo, onDownload, onSave, torrentId, downloadStatus = {}, saveStatus = {}, fileProgress = {}, numPeers = 0 }) {
    const health = getHealth(numPeers)
    if (!files || files.length === 0) {
        return (
            <div className="text-center py-8 text-gray-400">
                <div className="text-4xl mb-2">📂</div>
                <p>暂无文件</p>
            </div>
        )
    }

    return (
        <div className="space-y-2">
            {files.map((file, index) => {
                const { icon: FileIcon, color } = getFileIcon(file.name)
                const isVideo = isVideoFile(file.name)
                const fidx = file.index ?? index
                const key = `${torrentId}-${fidx}`
                // 实时进度优先用轮询合并的 fileProgress，回退到解析返回的 file.progress
                const prog = fileProgress[fidx] ?? file.progress ?? 0
                const dState = downloadStatus[key] || 'idle'
                const sState = saveStatus[key] || 'idle'
                const canSave = prog >= 0.999
                // 非 idle 态常显，idle 态 hover 才显
                const showBtn = (state) => (state === 'idle' ? 'opacity-0 group-hover:opacity-100' : 'opacity-100')

                return (
                    <motion.div
                        key={fidx}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: index * 0.05 }}
                        className="flex items-center gap-3 p-3 rounded-xl bg-white/20 hover:bg-white/30 transition-colors group"
                    >
                        {/* 文件图标 */}
                        <div className={`p-2 rounded-lg bg-white/30 ${color}`}>
                            <FileIcon className="w-5 h-5" />
                        </div>

                        {/* 文件信息 */}
                        <div className="flex-1 min-w-0">
                            <p className="font-medium text-gray-700 truncate" title={file.name}>
                                {file.name}
                            </p>
                            <p className="text-xs text-gray-500">
                                {formatFileSize(file.size)}
                                {prog > 0 && ` · ${(prog * 100).toFixed(prog >= 0.999 ? 0 : 1)}%`}
                            </p>
                        </div>

                        {/* 临时下载（边下边播到缓存） */}
                        {onDownload && (
                            <button
                                onClick={() => onDownload(torrentId, fidx)}
                                disabled={dState === 'pending'}
                                className={`p-2 rounded-lg bg-green-400/80 hover:bg-green-400 text-white transition-all ${showBtn(dState)}`}
                                title="临时下载到缓存（用于边下边播预览）"
                            >
                                {statusIcon(dState, HiOutlineDownload)}
                            </button>
                        )}

                        {/* 永久保存（拷到下载目录），未下完置灰 */}
                        {onSave && (
                            <button
                                onClick={() => onSave(torrentId, fidx)}
                                disabled={!canSave || sState === 'pending'}
                                className={`p-2 rounded-lg text-white transition-all ${showBtn(sState)} ${canSave ? 'bg-pink-500/80 hover:bg-pink-500' : 'bg-gray-400/50 cursor-not-allowed'}`}
                                title={canSave ? '永久保存到下载目录' : '需先临时下载至 100% 才能永久保存'}
                            >
                                {statusIcon(sState, HiOutlineSave)}
                            </button>
                        )}

                        {/* 可播性圆点（仅视频，呼应「观看优先」——播放前就知道源好不好）*/}
                        {isVideo && (
                            <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ background: health.color }}
                                title={health.play}
                            />
                        )}

                        {/* 播放按钮（仅视频） */}
                        {isVideo && onPlayVideo && (
                            <button
                                onClick={() => onPlayVideo(file)}
                                className="p-2 rounded-lg bg-pink-400/80 hover:bg-pink-400 text-white opacity-0 group-hover:opacity-100 transition-all"
                                title="播放视频"
                            >
                                <HiOutlinePlay className="w-5 h-5" />
                            </button>
                        )}
                    </motion.div>
                )
            })}
        </div>
    )
}

export default FileList
