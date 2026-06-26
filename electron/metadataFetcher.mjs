// electron/metadataFetcher.mjs
// 解析「第二赛道」：用 infohash 从公共 .torrent 缓存站直接 HTTP 拉取 .torrent 文件。
// 拿到的 buffer 喂给 webtorrent client.add(buffer) 即可秒就绪、列出完整文件——
// 对「死种 / 慢种」尤其有效（不依赖能否连上 peer）。
// 纯 Node 内置模块实现（https/http/zlib），无额外依赖；两套后端均可复用。
//
// 处理要点：重定向、gzip/deflate 自适应解码、忽略自签证书、超时、bencode 合法性校验。

import https from 'https'
import http from 'http'
import zlib from 'zlib'
import { TORRENT_CACHE_SITES, CACHE_FETCH_TIMEOUT_MS } from './torrentConfig.mjs'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'

// 单站点拉取一个 .torrent。成功 resolve(Buffer)，失败 reject(Error)。
function fetchOne(url, timeoutMs, redirectsLeft = 4) {
    return new Promise((resolve, reject) => {
        let settled = false
        const fail = (err) => { if (!settled) { settled = true; reject(err) } }
        const ok = (buf) => { if (!settled) { settled = true; resolve(buf) } }

        const lib = url.startsWith('https') ? https : http
        const req = lib.get(url, {
            rejectUnauthorized: false,            // 缓存站常用自签证书
            headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate' },
            timeout: timeoutMs,
        }, (res) => {
            const code = res.statusCode

            // 重定向跟随
            if ([301, 302, 303, 307, 308].includes(code) && res.headers.location && redirectsLeft > 0) {
                res.resume()
                const next = new URL(res.headers.location, url).toString()
                fetchOne(next, timeoutMs, redirectsLeft - 1).then(ok, fail)
                return
            }
            if (code !== 200) { res.resume(); fail(new Error(`HTTP ${code}`)); return }

            // gzip/deflate 自适应解码
            const enc = String(res.headers['content-encoding'] || '').toLowerCase()
            let stream = res
            if (enc === 'gzip') stream = res.pipe(zlib.createGunzip())
            else if (enc === 'deflate') stream = res.pipe(zlib.createInflate())

            const chunks = []
            let total = 0
            stream.on('data', (c) => {
                chunks.push(c)
                total += c.length
                if (total > 8 * 1024 * 1024) { req.destroy(); fail(new Error('文件过大，非 .torrent')) } // .torrent 元数据通常 <几 MB
            })
            stream.on('end', () => {
                const buf = Buffer.concat(chunks)
                // bencode 字典以 'd'(0x64) 开头；粗校验杜绝拿到 HTML 错误页
                if (buf.length > 0 && buf[0] === 0x64) ok(buf)
                else fail(new Error('返回内容非 .torrent（可能是错误页）'))
            })
            stream.on('error', fail)
        })

        req.on('timeout', () => req.destroy(new Error('timeout')))
        req.on('error', fail)
    })
}

/**
 * 多站点并发竞速拉取 .torrent。
 * @param {string} infoHashHex 40 位 HEX infohash（大小写均可，内部转大写）
 * @param {number} timeoutMs 单站超时
 * @returns {Promise<Buffer|null>} 任一站点成功返回其 Buffer；全失败返回 null（不抛）
 */
export async function fetchTorrentFromCache(infoHashHex, timeoutMs = CACHE_FETCH_TIMEOUT_MS) {
    if (!infoHashHex || !/^[0-9a-fA-F]{40}$/.test(infoHashHex)) return null
    const hex = infoHashHex.toUpperCase()
    const urls = TORRENT_CACHE_SITES.map((tmpl) => tmpl.replace('{HASH}', hex))
    try {
        // Promise.any：第一个成功者胜出；全失败抛 AggregateError → 归一为 null
        return await Promise.any(urls.map((u) => fetchOne(u, timeoutMs)))
    } catch {
        return null
    }
}
