import { app, BrowserWindow, ipcMain, dialog, shell, protocol, Menu } from 'electron'
import path from 'path'
import { fileURLToPath } from 'url'
import Store from 'electron-store'
import TorrentManager from './torrentManager.mjs'
import StreamServer from './streamServer.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// 默认下载目录（AnimeStream 子文件夹）
const defaultDownloadPath = path.join(app.getPath('downloads'), 'AnimeStream')

// 初始化 electron-store
const store = new Store({
    name: 'animestream-config',
    defaults: {
        downloadPath: defaultDownloadPath,
        wallpapers: [],
        wallpaperMode: 'single', // 'single', 'sequential', 'random'
        wallpaperInterval: 30000, // 30 秒
        currentWallpaperIndex: 0,
        wallpaperOpacity: 0.8, // 壁纸透明度
        history: [],
        maxHistoryItems: 100,
        themeMode: 'dark', // 'dark' | 'wallpaper' | 'light'
        favorites: [],
    }
})

// 迁移旧配置：确保下载路径为 AnimeStream 子目录
const currentPath = store.get('downloadPath')
if (currentPath && !currentPath.endsWith('AnimeStream')) {
    const newPath = path.join(currentPath, 'AnimeStream')
    store.set('downloadPath', newPath)
    console.log(`📁 迁移下载路径: ${currentPath} -> ${newPath}`)
}

let mainWindow = null
let torrentManager = null
let streamServer = null

// 注册 file:// 协议以允许加载本地图片
function registerFileProtocol() {
    protocol.registerFileProtocol('local', (request, callback) => {
        const filePath = request.url.replace('local://', '')
        callback({ path: decodeURIComponent(filePath) })
    })
}

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1400,
        height: 900,
        minWidth: 1200,
        minHeight: 800,
        frame: false,
        transparent: false,
        backgroundColor: '#1a1a2e',
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.cjs'),
            webSecurity: false, // 允许加载本地资源和流媒体
        },
        icon: path.join(__dirname, '../public/icon.ico'),
        show: false,
    })

    // 开发模式或生产模式加载
    if (process.env.NODE_ENV === 'development' || !app.isPackaged) {
        mainWindow.loadURL('http://localhost:5173')
        // DevTools 可通过菜单 View -> Toggle Developer Tools 或 Ctrl+Shift+I 打开
    } else {
        mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
    }

    mainWindow.once('ready-to-show', () => {
        mainWindow.show()
    })

    mainWindow.on('closed', () => {
        mainWindow = null
    })

    // 通知渲染层最大化状态变化（自绘标题栏按钮图标用）
    const sendMaxState = () => {
        mainWindow?.webContents.send('WINDOW_MAXIMIZE_STATE', mainWindow.isMaximized())
    }
    mainWindow.on('maximize', sendMaxState)
    mainWindow.on('unmaximize', sendMaxState)
}

// 初始化 Torrent 管理器和流媒体服务器
async function initServices() {
    streamServer = new StreamServer(9999)
    await streamServer.start()

    torrentManager = new TorrentManager(store, streamServer)
}

// IPC 处理器
function setupIpcHandlers() {
    // 添加磁力链接
    ipcMain.handle('ADD_MAGNET', async (event, magnetUri) => {
        try {
            // 验证磁力链接格式
            if (!magnetUri || !magnetUri.startsWith('magnet:')) {
                return { success: false, error: '无效的磁力链接格式' }
            }

            const torrent = await torrentManager.addMagnet(magnetUri)

            // 检查返回值是否有效
            if (!torrent || !torrent.name) {
                return { success: false, error: '解析失败：无法获取种子信息' }
            }

            // 添加到历史记录
            addToHistory({
                type: 'magnet',
                magnetUri,
                name: torrent.name,
                timestamp: Date.now(),
            })
            return {
                success: true,
                torrentId: torrent.infoHash,
                magnetUri,                    // 原始磁链（供收藏用）
                name: torrent.name,
                numPeers: torrent.numPeers,   // 健康度初值（解析瞬间连接数，前端会随轮询刷新）
                length: torrent.length,       // 种子总大小
                files: torrent.files.map((f, index) => ({
                    index,
                    name: f.name,
                    size: f.length,
                    path: f.path,
                    streamUrl: `http://localhost:9999/stream/${torrent.infoHash}/${index}`,
                })),
            }
        } catch (error) {
            return { success: false, error: error.message }
        }
    })

    // 列出解析中的磁链
    ipcMain.handle('GET_PENDING_MAGNETS', async () => {
        return torrentManager.getPendingMagnets()
    })

    // 中止单个解析
    ipcMain.handle('CANCEL_PENDING', async (event, magnetUri) => {
        return torrentManager.cancelPending(magnetUri)
    })

    // 中止全部解析
    ipcMain.handle('CANCEL_ALL_PENDING', async () => {
        return torrentManager.cancelAllPending()
    })

    // 获取所有种子进度
    ipcMain.handle('GET_PROGRESS', async () => {
        return torrentManager.getAllProgress()
    })

    // 获取单个种子进度
    ipcMain.handle('GET_TORRENT_PROGRESS', async (event, torrentId) => {
        return torrentManager.getProgress(torrentId)
    })

    // 暂停种子
    ipcMain.handle('PAUSE_TORRENT', async (event, torrentId) => {
        return torrentManager.pause(torrentId)
    })

    // 恢复种子
    ipcMain.handle('RESUME_TORRENT', async (event, torrentId) => {
        return torrentManager.resume(torrentId)
    })

    // 删除种子
    ipcMain.handle('REMOVE_TORRENT', async (event, torrentId, deleteFiles) => {
        return torrentManager.remove(torrentId, deleteFiles)
    })

    // 下载指定文件
    ipcMain.handle('DOWNLOAD_FILE', async (event, torrentId, fileIndex) => {
        return torrentManager.downloadFile(torrentId, fileIndex)
    })

    // 保存文件到下载目录
    ipcMain.handle('SAVE_FILE', async (event, torrentId, fileIndex) => {
        return torrentManager.saveFile(torrentId, fileIndex)
    })

    // 清理所有缓存
    ipcMain.handle('CLEAR_CACHE', async () => {
        return torrentManager.clearCache()
    })

    // 获取目录配置
    ipcMain.handle('GET_DIRECTORIES', async () => {
        return torrentManager.getDirectories()
    })

    // 获取目录详细信息（文件列表和大小）
    ipcMain.handle('GET_DIRECTORY_INFO', async (event, type) => {
        const fs = await import('fs')
        const pathModule = await import('path')
        const dirs = torrentManager.getDirectories()
        const targetPath = type === 'cache' ? dirs.cachePath : dirs.downloadPath

        try {
            if (!fs.existsSync(targetPath)) {
                return { size: 0, files: [] }
            }

            const entries = fs.readdirSync(targetPath, { withFileTypes: true })
            let totalSize = 0
            const files = []

            for (const entry of entries) {
                const fullPath = pathModule.join(targetPath, entry.name)
                let size = 0

                if (entry.isDirectory()) {
                    // 递归计算目录大小
                    const calcDirSize = (dir) => {
                        let s = 0
                        try {
                            const items = fs.readdirSync(dir, { withFileTypes: true })
                            for (const item of items) {
                                const itemPath = pathModule.join(dir, item.name)
                                if (item.isDirectory()) {
                                    s += calcDirSize(itemPath)
                                } else {
                                    s += fs.statSync(itemPath).size
                                }
                            }
                        } catch { }
                        return s
                    }
                    size = calcDirSize(fullPath)
                } else {
                    size = fs.statSync(fullPath).size
                }

                totalSize += size
                files.push({
                    name: entry.name,
                    isDirectory: entry.isDirectory(),
                    size
                })
            }

            return { size: totalSize, files }
        } catch (err) {
            console.error('获取目录信息失败:', err)
            return { size: 0, files: [] }
        }
    })

    // 删除存储项
    ipcMain.handle('DELETE_STORAGE_ITEM', async (event, type, itemName) => {
        const fs = await import('fs')
        const pathModule = await import('path')
        const dirs = torrentManager.getDirectories()
        const targetPath = type === 'cache' ? dirs.cachePath : dirs.downloadPath
        const itemPath = pathModule.join(targetPath, itemName)

        try {
            if (fs.existsSync(itemPath)) {
                fs.rmSync(itemPath, { recursive: true, force: true })
                return { success: true }
            }
            return { success: false, error: '文件不存在' }
        } catch (err) {
            return { success: false, error: err.message }
        }
    })

    // 选择下载路径
    ipcMain.handle('SELECT_DOWNLOAD_PATH', async () => {
        const result = await dialog.showOpenDialog(mainWindow, {
            properties: ['openDirectory'],
            title: '选择下载目录',
        })
        if (!result.canceled && result.filePaths.length > 0) {
            store.set('downloadPath', result.filePaths[0])
            return result.filePaths[0]
        }
        return null
    })

    // 获取下载路径
    ipcMain.handle('GET_DOWNLOAD_PATH', async () => {
        return store.get('downloadPath')
    })

    // 设置下载路径
    ipcMain.handle('SET_DOWNLOAD_PATH', async (event, newPath) => {
        store.set('downloadPath', newPath)
        return true
    })

    // === 壁纸相关 ===

    // 选择壁纸图片
    ipcMain.handle('SELECT_WALLPAPER', async () => {
        const result = await dialog.showOpenDialog(mainWindow, {
            properties: ['openFile', 'multiSelections'],
            filters: [
                { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'] }
            ],
            title: '选择壁纸图片',
        })
        if (!result.canceled && result.filePaths.length > 0) {
            const wallpapers = store.get('wallpapers', [])
            const newWallpapers = result.filePaths.map(p => `file://${p.replace(/\\/g, '/')}`)
            const uniqueWallpapers = [...new Set([...wallpapers, ...newWallpapers])]
            store.set('wallpapers', uniqueWallpapers)
            return uniqueWallpapers
        }
        return null
    })

    // 获取壁纸列表
    ipcMain.handle('GET_WALLPAPERS', async () => {
        return {
            wallpapers: store.get('wallpapers', []),
            mode: store.get('wallpaperMode', 'single'),
            interval: store.get('wallpaperInterval', 30000),
            currentIndex: store.get('currentWallpaperIndex', 0),
            opacity: store.get('wallpaperOpacity', 0.8),
        }
    })

    // 设置壁纸模式
    ipcMain.handle('SET_WALLPAPER_MODE', async (event, mode) => {
        store.set('wallpaperMode', mode)
        return true
    })

    // 设置壁纸轮播间隔
    ipcMain.handle('SET_WALLPAPER_INTERVAL', async (event, interval) => {
        store.set('wallpaperInterval', interval)
        return true
    })

    // 设置当前壁纸索引
    ipcMain.handle('SET_CURRENT_WALLPAPER_INDEX', async (event, index) => {
        store.set('currentWallpaperIndex', index)
        return true
    })

    // 删除壁纸
    ipcMain.handle('REMOVE_WALLPAPER', async (event, wallpaperPath) => {
        const wallpapers = store.get('wallpapers', [])
        const newWallpapers = wallpapers.filter(w => w !== wallpaperPath)
        store.set('wallpapers', newWallpapers)
        return newWallpapers
    })

    // 清空所有壁纸
    ipcMain.handle('CLEAR_WALLPAPERS', async () => {
        store.set('wallpapers', [])
        store.set('currentWallpaperIndex', 0)
        return []
    })

    // 设置壁纸透明度
    ipcMain.handle('SET_WALLPAPER_OPACITY', async (event, opacity) => {
        store.set('wallpaperOpacity', opacity)
        return true
    })

    // === 历史记录相关 ===

    // 获取历史记录
    ipcMain.handle('GET_HISTORY', async () => {
        return store.get('history', [])
    })

    // 清空历史记录
    ipcMain.handle('CLEAR_HISTORY', async () => {
        store.set('history', [])
        return []
    })

    // 删除单条历史记录
    ipcMain.handle('REMOVE_HISTORY_ITEM', async (event, timestamp) => {
        const history = store.get('history', [])
        const newHistory = history.filter(h => h.timestamp !== timestamp)
        store.set('history', newHistory)
        return newHistory
    })

    // 设置最大历史记录数
    ipcMain.handle('SET_MAX_HISTORY', async (event, max) => {
        store.set('maxHistoryItems', max)
        // 立即清理超出的记录
        cleanupHistory()
        return true
    })

    // 获取最大历史记录设置
    ipcMain.handle('GET_MAX_HISTORY', async () => {
        return store.get('maxHistoryItems', 100)
    })

    // 在系统播放器中打开
    ipcMain.handle('OPEN_IN_EXTERNAL_PLAYER', async (event, streamUrl) => {
        try {
            await shell.openExternal(streamUrl)
            return { success: true }
        } catch (error) {
            return { success: false, error: error.message }
        }
    })

    // 打开文件所在目录
    ipcMain.handle('SHOW_IN_FOLDER', async (event, filePath) => {
        shell.showItemInFolder(filePath)
        return true
    })

    // === 窗口控制（frame:false 自绘标题栏用）===
    ipcMain.handle('WINDOW_MINIMIZE', () => {
        mainWindow?.minimize()
        return true
    })
    ipcMain.handle('WINDOW_TOGGLE_MAXIMIZE', () => {
        if (!mainWindow) return false
        if (mainWindow.isMaximized()) mainWindow.unmaximize()
        else mainWindow.maximize()
        return mainWindow.isMaximized()
    })
    ipcMain.handle('WINDOW_CLOSE', () => {
        mainWindow?.close()
        return true
    })
    ipcMain.handle('WINDOW_IS_MAXIMIZED', () => {
        return mainWindow?.isMaximized() ?? false
    })

    // === 主题 ===
    ipcMain.handle('GET_THEME_MODE', () => store.get('themeMode', 'dark'))
    ipcMain.handle('SET_THEME_MODE', (event, mode) => {
        store.set('themeMode', mode)
        return true
    })
    ipcMain.handle('SET_WINDOW_BG', (event, hex) => {
        if (mainWindow && /^#[0-9a-fA-F]{6}$/.test(hex)) {
            mainWindow.setBackgroundColor(hex)
        }
        return true
    })

    // === 收藏夹 ===
    ipcMain.handle('GET_FAVORITES', () => store.get('favorites', []))
    ipcMain.handle('ADD_FAVORITE', (event, item) => {
        const favorites = store.get('favorites', [])
        if (favorites.some(f => f.magnetUri === item.magnetUri)) return favorites
        favorites.unshift({
            magnetUri: item.magnetUri,
            name: item.name || '',
            torrentId: item.torrentId || null,
            note: item.note || '',
            tags: item.tags || [],
            createdAt: Date.now(),
        })
        store.set('favorites', favorites)
        return favorites
    })
    ipcMain.handle('REMOVE_FAVORITE', (event, magnetUri) => {
        const favorites = store.get('favorites', []).filter(f => f.magnetUri !== magnetUri)
        store.set('favorites', favorites)
        return favorites
    })
    ipcMain.handle('UPDATE_FAVORITE', (event, magnetUri, patch) => {
        const favorites = store.get('favorites', []).map(f => f.magnetUri === magnetUri ? { ...f, ...patch } : f)
        store.set('favorites', favorites)
        return favorites
    })
}

// 添加到历史记录
function addToHistory(item) {
    const history = store.get('history', [])
    history.unshift(item)
    store.set('history', history)
    cleanupHistory()
}

// 清理超出的历史记录
function cleanupHistory() {
    const maxItems = store.get('maxHistoryItems', 100)
    const history = store.get('history', [])
    if (history.length > maxItems) {
        store.set('history', history.slice(0, maxItems))
    }
}

// 应用启动
app.whenReady().then(async () => {
    Menu.setApplicationMenu(null)
    registerFileProtocol()
    await initServices()
    setupIpcHandlers()
    createWindow()

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow()
        }
    })
})

// 关闭所有窗口时退出应用 (Windows & Linux)
app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        if (torrentManager) {
            torrentManager.destroy()
        }
        if (streamServer) {
            streamServer.stop()
        }
        app.quit()
    }
})

// 阻止多实例
const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
    app.quit()
} else {
    app.on('second-instance', () => {
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore()
            mainWindow.focus()
        }
    })
}
