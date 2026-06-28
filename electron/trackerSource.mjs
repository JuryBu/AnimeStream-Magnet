// electron/trackerSource.mjs
// 运行时从公共榜单拉取最新可用 tracker，合并本地兜底。
// 背景：实测写死的 12 个 tracker 几乎全超时（你的网络对 UDP 有限制），解析全靠 DHT 撑。
// 对策：① 动态拉 ngosang 最新 best 榜（写死的会过期）② 重点补 HTTPS tracker——
//       HTTPS 走 443/TCP，不受 UDP QoS 影响，是「暂无连接源」最实在的补充。
// 纯 Node 内置 https，无新依赖；失败静默回退本地，绝不阻塞解析。

import https from 'https'
import { TRACKER_LIST_URLS, TRACKER_FETCH_TIMEOUT_MS, MAX_ANNOUNCE_TRACKERS, NODE_TRACKERS } from './torrentConfig.mjs'

function fetchText(url, timeoutMs) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, { timeout: timeoutMs }, (res) => {
            if (res.statusCode !== 200) { res.resume(); reject(new Error(`HTTP ${res.statusCode}`)); return }
            let buf = ''
            res.setEncoding('utf8')
            res.on('data', (c) => (buf += c))
            res.on('end', () => resolve(buf))
        })
        req.on('error', reject)
        req.on('timeout', () => req.destroy(new Error('timeout')))
    })
}

// HTTPS 优先排序 + 限流：用户网络 UDP 受限，HTTPS(443/TCP) 更可能连上，排前面；
// 再 http、最后 udp，截断到 cap，避免 announce 列表过长拖慢握手。
function prioritizeAndCap(list, cap) {
    const httpsT = list.filter((t) => t.startsWith('https://'))
    const httpT = list.filter((t) => t.startsWith('http://'))
    const udpT = list.filter((t) => t.startsWith('udp://'))
    return [...httpsT, ...httpT, ...udpT].slice(0, cap)
}

/**
 * 拉取并合并多个公共榜单 + 本地兜底 → HTTPS 优先 → 限流后返回。
 * 任一榜单失败不影响其它；全失败则只返回本地 NODE_TRACKERS（绝不抛错阻塞解析）。
 */
export async function fetchBestTrackers(timeoutMs = TRACKER_FETCH_TIMEOUT_MS) {
    const results = await Promise.allSettled(TRACKER_LIST_URLS.map((u) => fetchText(u, timeoutMs)))
    const fromWeb = []
    for (const r of results) {
        if (r.status !== 'fulfilled') continue
        for (const line of r.value.split(/\r?\n/)) {
            const t = line.trim()
            if (/^(udp|https?):\/\/.+\/.+/.test(t)) fromWeb.push(t)
        }
    }
    // 本地兜底 + 网络榜合并去重 → HTTPS 优先 → 限流
    const merged = [...new Set([...NODE_TRACKERS, ...fromWeb])]
    const final = prioritizeAndCap(merged, MAX_ANNOUNCE_TRACKERS)
    return final.length ? final : NODE_TRACKERS
}
