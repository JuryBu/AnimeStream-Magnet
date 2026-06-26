/**
 * API 适配层
 * 自动检测运行环境，在 Electron 中使用 IPC，在浏览器中使用 HTTP API
 */

const API_BASE = 'http://localhost:3001'

// 检测是否在 Electron 环境中
const isElectron = () => {
    return typeof window !== 'undefined' &&
        typeof window.electronAPI !== 'undefined'
}

// HTTP 请求辅助函数
async function httpRequest(method, endpoint, body = null) {
    const options = {
        method,
        headers: { 'Content-Type': 'application/json' },
    }
    if (body) {
        options.body = JSON.stringify(body)
    }
    const response = await fetch(`${API_BASE}${endpoint}`, options)
    return response.json()
}

// API 适配器
const api = {
    // === 种子操作 ===

    async addMagnet(magnetUri) {
        if (isElectron()) {
            return window.electronAPI.addMagnet(magnetUri)
        }
        return httpRequest('POST', '/api/magnet', { magnetUri })
    },

    // 获取正在解析中的磁力链接列表
    async getPendingMagnets() {
        if (isElectron()) {
            return window.electronAPI.getPendingMagnets?.() || []
        }
        return httpRequest('GET', '/api/pending')
    },

    // 中止指定磁力链接的解析
    async cancelPending(magnetUri) {
        if (isElectron()) {
            return window.electronAPI.cancelPending?.(magnetUri)
        }
        return httpRequest('DELETE', `/api/pending/${encodeURIComponent(magnetUri)}`)
    },

    // 中止所有正在解析的磁力链接
    async cancelAllPending() {
        if (isElectron()) {
            return window.electronAPI.cancelAllPending?.()
        }
        return httpRequest('DELETE', '/api/pending')
    },

    async getProgress() {
        if (isElectron()) {
            return window.electronAPI.getProgress()
        }
        return httpRequest('GET', '/api/progress')
    },

    async getTorrentProgress(torrentId) {
        if (isElectron()) {
            return window.electronAPI.getTorrentProgress(torrentId)
        }
        return httpRequest('GET', `/api/progress/${torrentId}`)
    },

    async pauseTorrent(torrentId) {
        if (isElectron()) {
            return window.electronAPI.pauseTorrent(torrentId)
        }
        return httpRequest('POST', `/api/torrent/${torrentId}/pause`)
    },

    async resumeTorrent(torrentId) {
        if (isElectron()) {
            return window.electronAPI.resumeTorrent(torrentId)
        }
        return httpRequest('POST', `/api/torrent/${torrentId}/resume`)
    },

    async removeTorrent(torrentId, deleteFiles = false) {
        if (isElectron()) {
            return window.electronAPI.removeTorrent(torrentId, deleteFiles)
        }
        return httpRequest('DELETE', `/api/torrent/${torrentId}?deleteFiles=${deleteFiles}`)
    },

    // === 下载和缓存管理 ===

    async downloadFile(torrentId, fileIndex) {
        if (isElectron()) {
            return window.electronAPI.downloadFile(torrentId, fileIndex)
        }
        return httpRequest('POST', `/api/download/${torrentId}/${fileIndex}`)
    },

    async saveFile(torrentId, fileIndex) {
        if (isElectron()) {
            return window.electronAPI.saveFile(torrentId, fileIndex)
        }
        return httpRequest('POST', `/api/save/${torrentId}/${fileIndex}`)
    },

    async clearCache() {
        if (isElectron()) {
            return window.electronAPI.clearCache()
        }
        return httpRequest('DELETE', '/api/cache')
    },

    async getDirectories() {
        if (isElectron()) {
            return window.electronAPI.getDirectories()
        }
        return httpRequest('GET', '/api/directories')
    },

    async getDirectoryInfo(type) {
        if (isElectron()) {
            return window.electronAPI.getDirectoryInfo(type)
        }
        return httpRequest('GET', `/api/directories/${type}/info`)
    },

    async deleteStorageItem(type, itemName) {
        if (isElectron()) {
            return window.electronAPI.deleteStorageItem(type, itemName)
        }
        return httpRequest('DELETE', `/api/directories/${type}/${encodeURIComponent(itemName)}`)
    },

    async showInFolder(folderPath) {
        if (isElectron()) {
            return window.electronAPI.showInFolder(folderPath)
        }
        // 浏览器环境无法打开文件夹
        console.log('Open folder:', folderPath)
        return { success: true }
    },

    // === 壁纸操作 ===

    async selectWallpaper() {
        if (isElectron()) {
            return window.electronAPI.selectWallpaper()
        }
        // 浏览器环境使用文件选择器
        return new Promise((resolve) => {
            const input = document.createElement('input')
            input.type = 'file'
            input.accept = 'image/*'
            input.multiple = true
            input.onchange = async (e) => {
                const files = Array.from(e.target.files)
                const wallpapers = files.map(f => URL.createObjectURL(f))
                await httpRequest('POST', '/api/wallpapers', { wallpapers })
                resolve(wallpapers)
            }
            input.click()
        })
    },

    async getWallpapers() {
        if (isElectron()) {
            return window.electronAPI.getWallpapers()
        }
        return httpRequest('GET', '/api/wallpapers')
    },

    async setWallpaperMode(mode) {
        if (isElectron()) {
            return window.electronAPI.setWallpaperMode(mode)
        }
        return httpRequest('PUT', '/api/wallpapers/mode', { mode })
    },

    async setWallpaperInterval(interval) {
        if (isElectron()) {
            return window.electronAPI.setWallpaperInterval(interval)
        }
        return httpRequest('PUT', '/api/wallpapers/interval', { interval })
    },

    async setCurrentWallpaperIndex(index) {
        if (isElectron()) {
            return window.electronAPI.setCurrentWallpaperIndex(index)
        }
        return httpRequest('PUT', '/api/wallpapers/index', { index })
    },

    async setWallpaperOpacity(opacity) {
        if (isElectron()) {
            return window.electronAPI.setWallpaperOpacity(opacity)
        }
        return httpRequest('PUT', '/api/wallpapers/opacity', { opacity })
    },

    async removeWallpaper(wallpaperPath) {
        if (isElectron()) {
            return window.electronAPI.removeWallpaper(wallpaperPath)
        }
        return httpRequest('DELETE', '/api/wallpapers', { wallpaperPath })
    },

    async clearWallpapers() {
        if (isElectron()) {
            return window.electronAPI.clearWallpapers()
        }
        return httpRequest('DELETE', '/api/wallpapers', {})
    },

    // === 历史记录操作 ===

    async getHistory() {
        if (isElectron()) {
            return window.electronAPI.getHistory()
        }
        return httpRequest('GET', '/api/history')
    },

    async clearHistory() {
        if (isElectron()) {
            return window.electronAPI.clearHistory()
        }
        return httpRequest('DELETE', '/api/history', {})
    },

    async removeHistoryItem(timestamp) {
        if (isElectron()) {
            return window.electronAPI.removeHistoryItem(timestamp)
        }
        return httpRequest('DELETE', '/api/history', { timestamp })
    },

    async getMaxHistory() {
        if (isElectron()) {
            return window.electronAPI.getMaxHistory()
        }
        const result = await httpRequest('GET', '/api/history/max')
        return result.max
    },

    async setMaxHistory(max) {
        if (isElectron()) {
            return window.electronAPI.setMaxHistory(max)
        }
        return httpRequest('PUT', '/api/history/max', { max })
    },

    // === 设置操作 ===

    async selectDownloadPath() {
        if (isElectron()) {
            return window.electronAPI.selectDownloadPath()
        }
        // 浏览器环境模拟返回
        const path = prompt('请输入下载路径:', 'C:\\Downloads')
        if (path) {
            await httpRequest('PUT', '/api/settings/downloadPath', { path })
        }
        return path
    },

    async getDownloadPath() {
        if (isElectron()) {
            return window.electronAPI.getDownloadPath()
        }
        const result = await httpRequest('GET', '/api/settings/downloadPath')
        return result.path
    },

    async setDownloadPath(path) {
        if (isElectron()) {
            return window.electronAPI.setDownloadPath(path)
        }
        return httpRequest('PUT', '/api/settings/downloadPath', { path })
    },

    // === 其他操作 ===

    async openInExternalPlayer(streamUrl) {
        if (isElectron()) {
            return window.electronAPI.openInExternalPlayer(streamUrl)
        }
        // 浏览器环境直接在新窗口打开
        window.open(streamUrl, '_blank')
        return { success: true }
    },

    async showInFolder(filePath) {
        if (isElectron()) {
            return window.electronAPI.showInFolder(filePath)
        }
        // 浏览器环境无法打开文件夹
        console.log('浏览器环境无法打开文件夹:', filePath)
        return true
    },

    // === 窗口控制（仅 Electron 有意义；浏览器降级为空操作）===
    windowMinimize() {
        if (isElectron()) return window.electronAPI.windowMinimize()
    },
    windowToggleMaximize() {
        if (isElectron()) return window.electronAPI.windowToggleMaximize()
        return false
    },
    windowClose() {
        if (isElectron()) return window.electronAPI.windowClose()
    },
    async windowIsMaximized() {
        if (isElectron()) return window.electronAPI.windowIsMaximized()
        return false
    },
    onWindowMaximizeState(cb) {
        if (isElectron()) return window.electronAPI.onWindowMaximizeState(cb)
        return () => { }
    },

    // === 主题（浏览器降级走 localStorage）===
    async getThemeMode() {
        if (isElectron()) return window.electronAPI.getThemeMode()
        return localStorage.getItem('themeMode') || 'dark'
    },
    async setThemeMode(mode) {
        if (isElectron()) return window.electronAPI.setThemeMode(mode)
        localStorage.setItem('themeMode', mode)
        return true
    },
    async setWindowBg(hex) {
        if (isElectron()) return window.electronAPI.setWindowBg(hex)
        return true  // 浏览器无原生标题栏，no-op
    },

    // === 收藏夹（浏览器降级走 localStorage，免补 mock）===
    async getFavorites() {
        if (isElectron()) return window.electronAPI.getFavorites()
        try { return JSON.parse(localStorage.getItem('favorites') || '[]') } catch { return [] }
    },
    async addFavorite(item) {
        if (isElectron()) return window.electronAPI.addFavorite(item)
        const list = await this.getFavorites()
        if (list.some(f => f.magnetUri === item.magnetUri)) return list
        const next = [{ ...item, createdAt: Date.now() }, ...list]
        localStorage.setItem('favorites', JSON.stringify(next))
        return next
    },
    async removeFavorite(magnetUri) {
        if (isElectron()) return window.electronAPI.removeFavorite(magnetUri)
        const next = (await this.getFavorites()).filter(f => f.magnetUri !== magnetUri)
        localStorage.setItem('favorites', JSON.stringify(next))
        return next
    },
    async updateFavorite(magnetUri, patch) {
        if (isElectron()) return window.electronAPI.updateFavorite(magnetUri, patch)
        const next = (await this.getFavorites()).map(f => f.magnetUri === magnetUri ? { ...f, ...patch } : f)
        localStorage.setItem('favorites', JSON.stringify(next))
        return next
    },

    // 获取当前运行环境
    getEnvironment() {
        return isElectron() ? 'electron' : 'browser'
    },
}

export default api
