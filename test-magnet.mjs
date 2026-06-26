// 测试磁力链接解析和流媒体播放
// Sintel（Blender 开源短片，公开授权，业界标准测试种子，做种良好）
const magnetUri = 'magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel'

async function test() {
    console.log('🧹 清理缓存...')
    try {
        const clearRes = await fetch('http://localhost:3001/api/cache', { method: 'DELETE' })
        console.log('清理结果:', await clearRes.json())
    } catch (e) {
        console.log('清理失败:', e.message)
    }

    console.log('\n📥 解析磁力链接...')
    console.log('URI:', magnetUri)

    const startTime = Date.now()

    try {
        const res = await fetch('http://localhost:3001/api/magnet', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ magnetUri })
        })

        const data = await res.json()
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(2)

        console.log(`\n✅ 解析完成 (耗时 ${elapsed}s):`)
        console.log('种子ID:', data.torrentId)
        console.log('名称:', data.name)
        console.log('文件数:', data.files?.length)

        if (data.files && data.files.length > 0) {
            console.log('\n📁 文件列表:')
            data.files.forEach((f, i) => {
                const sizeMB = (f.size / (1024 * 1024)).toFixed(2)
                console.log(`  [${i}] ${f.name} (${sizeMB} MB)`)
                console.log(`      StreamURL: ${f.streamUrl}`)
            })

            // 查找视频文件
            const videoFile = data.files.find(f =>
                f.name.endsWith('.mp4') ||
                f.name.endsWith('.mkv') ||
                f.name.endsWith('.avi')
            )

            if (videoFile) {
                console.log('\n🎬 发现视频文件:', videoFile.name)
                console.log('尝试访问流媒体URL...')

                // 测试流媒体端点
                try {
                    const streamRes = await fetch(videoFile.streamUrl, {
                        method: 'GET',
                        headers: { 'Range': 'bytes=0-1023' } // 只请求前1KB
                    })

                    console.log('流媒体响应状态:', streamRes.status)
                    console.log('Content-Type:', streamRes.headers.get('content-type'))
                    console.log('Content-Range:', streamRes.headers.get('content-range'))
                    console.log('Accept-Ranges:', streamRes.headers.get('accept-ranges'))

                    if (streamRes.ok || streamRes.status === 206) {
                        const buffer = await streamRes.arrayBuffer()
                        console.log('接收到数据:', buffer.byteLength, '字节')
                        console.log('\n✅ 流媒体测试成功!')
                    } else {
                        console.log('❌ 流媒体请求失败:', streamRes.status)
                        const text = await streamRes.text()
                        console.log('响应内容:', text)
                    }
                } catch (e) {
                    console.log('❌ 流媒体请求错误:', e.message)
                }
            }
        }

        // 获取进度信息
        console.log('\n📊 获取下载进度...')
        const progressRes = await fetch(`http://localhost:3001/api/progress/${data.torrentId}`)
        const progress = await progressRes.json()
        console.log('进度:', (progress.progress * 100).toFixed(2) + '%')
        console.log('Peers:', progress.numPeers)
        console.log('下载速度:', (progress.downloadSpeed / 1024).toFixed(2), 'KB/s')
        console.log('状态:', progress.status)

    } catch (e) {
        console.error('❌ 错误:', e.message)
    }
}

test()
