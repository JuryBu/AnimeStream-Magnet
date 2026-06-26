// 简单的 WebTorrent 测试脚本
import WebTorrent from 'webtorrent'

console.log('🧪 测试 WebTorrent 基本功能...')

// 全局错误处理
process.on('uncaughtException', (err) => {
    console.error('❌ 未捕获的异常:', err.message)
    console.error(err.stack)
})

process.on('unhandledRejection', (reason) => {
    console.error('❌ 未处理的 Promise 拒绝:', reason)
})

// Sintel（Blender 开源短片，公开授权，业界标准测试种子，做种良好）
const magnetUri = 'magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel'

console.log('📦 创建 WebTorrent 客户端...')
const client = new WebTorrent()

client.on('error', (err) => {
    console.error('❌ 客户端错误:', err.message)
})

console.log('✅ 客户端创建成功')
console.log('📥 添加磁力链接...')

const torrent = client.add(magnetUri, {
    path: './test-download',
})

torrent.on('error', (err) => {
    console.error('❌ 种子错误:', err.message)
})

torrent.on('warning', (warn) => {
    console.warn('⚠️ 警告:', warn)
})

torrent.on('metadata', () => {
    console.log(`📦 Metadata 已获取: ${torrent.name}`)
    console.log(`   文件数: ${torrent.files.length}`)
    torrent.files.forEach((f, i) => {
        console.log(`   [${i}] ${f.name} (${(f.length / 1024 / 1024).toFixed(2)} MB)`)
    })
})

torrent.on('ready', () => {
    console.log(`✅ 种子就绪: ${torrent.name}`)
    console.log(`   Peers: ${torrent.numPeers}`)

    // 10秒后退出
    setTimeout(() => {
        console.log(`📊 最终状态:`)
        console.log(`   进度: ${Math.round(torrent.progress * 100)}%`)
        console.log(`   Peers: ${torrent.numPeers}`)
        console.log(`   下载速度: ${(torrent.downloadSpeed / 1024).toFixed(2)} KB/s`)

        // 找视频文件测试 createReadStream
        const videoFile = torrent.files.find(f =>
            f.name.endsWith('.mp4') || f.name.endsWith('.mkv')
        )

        if (videoFile) {
            console.log(`\\n🎬 测试视频文件流...`)
            console.log(`   文件: ${videoFile.name}`)
            console.log(`   进度: ${Math.round(videoFile.progress * 100)}%`)

            if (videoFile.progress > 0) {
                try {
                    const stream = videoFile.createReadStream({ start: 0, end: 1023 })
                    let bytes = 0
                    stream.on('data', (chunk) => {
                        bytes += chunk.length
                    })
                    stream.on('end', () => {
                        console.log(`   ✅ 流测试成功，读取 ${bytes} 字节`)
                        cleanup()
                    })
                    stream.on('error', (err) => {
                        console.log(`   ❌ 流错误: ${err.message}`)
                        cleanup()
                    })
                } catch (err) {
                    console.log(`   ❌ createReadStream 失败: ${err.message}`)
                    cleanup()
                }
            } else {
                console.log(`   ⚠️ 文件尚未下载任何数据`)
                cleanup()
            }
        } else {
            console.log(`\\n⚠️ 未找到视频文件`)
            cleanup()
        }
    }, 10000)
})

torrent.on('download', (bytes) => {
    // 只打印一次下载开始
    if (!torrent._downloadStarted) {
        torrent._downloadStarted = true
        console.log(`📥 开始下载... 第一个数据块: ${bytes} 字节`)
    }
})

function cleanup() {
    console.log('\\n🧹 清理并退出...')
    client.destroy(() => {
        console.log('✅ 退出')
        process.exit(0)
    })
}

// 超时处理
setTimeout(() => {
    console.log('⏰ 超时（60秒），强制退出')
    cleanup()
}, 60000)
