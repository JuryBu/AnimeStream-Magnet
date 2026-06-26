// electron/torrentConfig.mjs
// 两套后端（Electron 生产 / mock 调试）共享的 WebTorrent 配置「单一真相源」。
// 改这里，两边同步生效，根除参数漂移。
// 纯 ESM、无 Electron API 依赖，普通 Node（mock）也能 import。

import path from 'path'
import os from 'os'

// 缓存目录（解析/边下边播的临时落盘位置），Electron 与 mock 一致
export const CACHE_DIR = path.join(os.tmpdir(), 'AnimeStream-Cache')

// 流媒体就绪探测窗口（ms）：窗口内拿到真实可读数据才放行，否则回 503（绝不放行空 206）
export const STREAM_PROBE_MS = 8000
// 前端缓冲重试：最多次数 + 间隔（ms）
export const STREAM_RETRY_MAX = 6
export const STREAM_RETRY_INTERVAL = 4000

// ─────────────────────────────────────────────
// Tracker 列表
// ⚠️ Node 端（Electron 主进程 / mock Express）只有 UDP/HTTP tracker 真正生效。
//    wss:// 是 WebRTC tracker，仅浏览器 WebTorrent 有效，Node 端 announce 它属于噪音。
//    所以拆成两个数组，Node 后端只用 UDP_TRACKERS。
// ─────────────────────────────────────────────

// Node 端有效：公共 UDP tracker（提升解析成功率的关键）
export const UDP_TRACKERS = [
    'udp://tracker.opentrackr.org:1337/announce',
    'udp://open.stealth.si:80/announce',
    'udp://tracker.openbittorrent.com:6969/announce',
    'udp://open.demonii.com:1337/announce',
    'udp://tracker.torrent.eu.org:451/announce',
    'udp://exodus.desync.com:6969/announce',
    'udp://tracker.moeking.me:6969/announce',
    'udp://tracker.dler.org:6969/announce',
    'udp://opentracker.i2p.rocks:6969/announce',
    'udp://explodie.org:6969/announce',
    // HTTP(S) tracker 在 Node 端也有效，作为 UDP 的补充冗余
    'https://tracker.tamersunion.org:443/announce',
    'http://tracker.openbittorrent.com:80/announce',
]

// 仅 Web/WebRTC 端有效，Node 端不用（保留以便将来若做网页版直接复用）
export const WSS_TRACKERS = [
    'wss://tracker.openwebtorrent.com',
    'wss://tracker.btorrent.xyz',
    'wss://tracker.fastcast.nz',
]

// Node 后端实际 announce 用这个（语义清晰的别名）
export const NODE_TRACKERS = UDP_TRACKERS

// ─────────────────────────────────────────────
// WebTorrent 客户端构造选项
// utp:false —— Windows 上 uTP 实现不稳，是已知崩溃源，禁用
// dht:true  —— 开 DHT，磁链找人主力之一
// ─────────────────────────────────────────────
export const WT_OPTIONS = {
    utp: false,
    dht: true,
    tracker: true,
}

// add() 时附加的选项（path 由各后端自己的 CACHE_DIR 传入，这里只给通用项）
export const ADD_OPTIONS = {
    announce: NODE_TRACKERS,
    // skipVerify 统一为 false（两套后端原本一个 true 一个 false，是漂移样本）
    skipVerify: false,
}

// ─────────────────────────────────────────────
// 分级超时策略（毫秒）
// 旧逻辑：60s（Electron）/ 30s（mock）一刀切。
// 新逻辑：给 metadata 阶段统一更长窗口，并在超时时按 numPeers 区分失败原因。
// ─────────────────────────────────────────────
export const TIMEOUTS = {
    // metadata（拿到种子文件结构）整体硬上限。统一放宽到 90s，
    // 给慢速但有人做种的资源留够下 metadata 的时间。
    METADATA_MS: 90_000,
    // 「连不上任何人」的早判窗口：到这个点若 numPeers 仍为 0 且无 metadata，
    // 大概率死种，提前判定失败（不必干等满 90s）。
    NO_PEERS_GRACE_MS: 25_000,
}

// 超时失败原因分类码（给前端按 code 渲染不同提示/重试策略用）
export const PARSE_FAIL = {
    NO_PEERS: 'NO_PEERS',     // 全网找不到做种者
    SLOW: 'SLOW',             // 找到人了但 metadata 下载慢
}

// 根据超时那一刻的 peers 数，生成人话错误信息（两套后端共用，话术不漂移）
export function classifyTimeout(numPeers) {
    if (numPeers > 0) {
        return {
            code: PARSE_FAIL.SLOW,
            message: `已连接到 ${numPeers} 个做种者，但元数据下载较慢，请检查网络后重试`,
        }
    }
    return {
        code: PARSE_FAIL.NO_PEERS,
        message: '找不到做种者，该资源可能已无人做种（死种），请换一个磁力链接',
    }
}
