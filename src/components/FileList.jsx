import { motion } from 'framer-motion'
import {
    HiOutlinePlay,
    HiOutlineDocument,
    HiOutlineFilm,
    HiOutlineMusicNote,
    HiOutlinePhotograph,
    HiOutlineArchive,
    HiOutlineDownload
} from 'react-icons/hi'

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

function FileList({ files, onPlayVideo, onDownload, torrentId }) {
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

                return (
                    <motion.div
                        key={file.index ?? index}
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
                                {file.progress !== undefined && ` · ${(file.progress * 100).toFixed(1)}%`}
                            </p>
                        </div>

                        {/* 下载按钮 */}
                        {onDownload && (
                            <button
                                onClick={() => onDownload(torrentId, file.index ?? index)}
                                className="p-2 rounded-lg bg-green-400/80 hover:bg-green-400 text-white opacity-0 group-hover:opacity-100 transition-all transform group-hover:scale-100 scale-90"
                                title="下载文件"
                            >
                                <HiOutlineDownload className="w-5 h-5" />
                            </button>
                        )}

                        {/* 播放按钮（仅视频） */}
                        {isVideo && onPlayVideo && (
                            <button
                                onClick={() => onPlayVideo(file)}
                                className="p-2 rounded-lg bg-pink-400/80 hover:bg-pink-400 text-white opacity-0 group-hover:opacity-100 transition-all transform group-hover:scale-100 scale-90"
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
