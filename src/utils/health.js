// 由连接源数（peers）推导种子健康度等级 + 文案。
// 诚实命名「连接源」而非「做种者」——WebTorrent 的 numPeers 是已连接 peer 总数（做种+下载者混合），
// 无法精确区分 seeders/leechers，不编造精确做种数。
export function getHealth(numPeers = 0) {
    if (numPeers >= 8) {
        return { level: 'good', color: '#22c55e', dot: '🟢', label: `源充足 · ${numPeers} peers`, play: '可以流畅预览' }
    }
    if (numPeers >= 1) {
        return { level: 'fair', color: '#eab308', dot: '🟡', label: `源较少 · ${numPeers} peers`, play: '源较少，预览可能卡顿' }
    }
    return { level: 'none', color: '#ef4444', dot: '🔴', label: '暂无连接源', play: '暂无连接源，建议稍后重试' }
}
