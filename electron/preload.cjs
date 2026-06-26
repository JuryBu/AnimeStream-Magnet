const { contextBridge, ipcRenderer } = require('electron')

// 安全地暴露 API 到渲染进程
contextBridge.exposeInMainWorld('electronAPI', {
    // 种子操作
    addMagnet: (magnetUri) => ipcRenderer.invoke('ADD_MAGNET', magnetUri),
    getPendingMagnets: () => ipcRenderer.invoke('GET_PENDING_MAGNETS'),
    cancelPending: (magnetUri) => ipcRenderer.invoke('CANCEL_PENDING', magnetUri),
    cancelAllPending: () => ipcRenderer.invoke('CANCEL_ALL_PENDING'),
    getProgress: () => ipcRenderer.invoke('GET_PROGRESS'),
    getTorrentProgress: (torrentId) => ipcRenderer.invoke('GET_TORRENT_PROGRESS', torrentId),
    pauseTorrent: (torrentId) => ipcRenderer.invoke('PAUSE_TORRENT', torrentId),
    resumeTorrent: (torrentId) => ipcRenderer.invoke('RESUME_TORRENT', torrentId),
    removeTorrent: (torrentId, deleteFiles) => ipcRenderer.invoke('REMOVE_TORRENT', torrentId, deleteFiles),
    downloadFile: (torrentId, fileIndex) => ipcRenderer.invoke('DOWNLOAD_FILE', torrentId, fileIndex),
    saveFile: (torrentId, fileIndex) => ipcRenderer.invoke('SAVE_FILE', torrentId, fileIndex),
    clearCache: () => ipcRenderer.invoke('CLEAR_CACHE'),
    getDirectories: () => ipcRenderer.invoke('GET_DIRECTORIES'),
    getDirectoryInfo: (type) => ipcRenderer.invoke('GET_DIRECTORY_INFO', type),
    deleteStorageItem: (type, itemName) => ipcRenderer.invoke('DELETE_STORAGE_ITEM', type, itemName),

    // 下载路径
    selectDownloadPath: () => ipcRenderer.invoke('SELECT_DOWNLOAD_PATH'),
    getDownloadPath: () => ipcRenderer.invoke('GET_DOWNLOAD_PATH'),
    setDownloadPath: (path) => ipcRenderer.invoke('SET_DOWNLOAD_PATH', path),

    // 壁纸操作
    selectWallpaper: () => ipcRenderer.invoke('SELECT_WALLPAPER'),
    getWallpapers: () => ipcRenderer.invoke('GET_WALLPAPERS'),
    setWallpaperMode: (mode) => ipcRenderer.invoke('SET_WALLPAPER_MODE', mode),
    setWallpaperInterval: (interval) => ipcRenderer.invoke('SET_WALLPAPER_INTERVAL', interval),
    setCurrentWallpaperIndex: (index) => ipcRenderer.invoke('SET_CURRENT_WALLPAPER_INDEX', index),
    removeWallpaper: (path) => ipcRenderer.invoke('REMOVE_WALLPAPER', path),
    clearWallpapers: () => ipcRenderer.invoke('CLEAR_WALLPAPERS'),
    setWallpaperOpacity: (opacity) => ipcRenderer.invoke('SET_WALLPAPER_OPACITY', opacity),

    // 历史记录
    getHistory: () => ipcRenderer.invoke('GET_HISTORY'),
    clearHistory: () => ipcRenderer.invoke('CLEAR_HISTORY'),
    removeHistoryItem: (timestamp) => ipcRenderer.invoke('REMOVE_HISTORY_ITEM', timestamp),
    setMaxHistory: (max) => ipcRenderer.invoke('SET_MAX_HISTORY', max),
    getMaxHistory: () => ipcRenderer.invoke('GET_MAX_HISTORY'),

    // 外部操作
    openInExternalPlayer: (streamUrl) => ipcRenderer.invoke('OPEN_IN_EXTERNAL_PLAYER', streamUrl),
    showInFolder: (filePath) => ipcRenderer.invoke('SHOW_IN_FOLDER', filePath),

    // === 窗口控制（frame:false 自绘标题栏用）===
    windowMinimize: () => ipcRenderer.invoke('WINDOW_MINIMIZE'),
    windowToggleMaximize: () => ipcRenderer.invoke('WINDOW_TOGGLE_MAXIMIZE'),
    windowClose: () => ipcRenderer.invoke('WINDOW_CLOSE'),
    windowIsMaximized: () => ipcRenderer.invoke('WINDOW_IS_MAXIMIZED'),
    // 订阅最大化状态变更；返回取消订阅函数（防 StrictMode 双挂泄漏）
    onWindowMaximizeState: (cb) => {
        const handler = (_e, isMax) => cb(isMax)
        ipcRenderer.on('WINDOW_MAXIMIZE_STATE', handler)
        return () => ipcRenderer.removeListener('WINDOW_MAXIMIZE_STATE', handler)
    },

    // === 主题 ===
    getThemeMode: () => ipcRenderer.invoke('GET_THEME_MODE'),
    setThemeMode: (mode) => ipcRenderer.invoke('SET_THEME_MODE', mode),
    setWindowBg: (hex) => ipcRenderer.invoke('SET_WINDOW_BG', hex),

    // 收藏夹
    getFavorites: () => ipcRenderer.invoke('GET_FAVORITES'),
    addFavorite: (item) => ipcRenderer.invoke('ADD_FAVORITE', item),
    removeFavorite: (magnetUri) => ipcRenderer.invoke('REMOVE_FAVORITE', magnetUri),
    updateFavorite: (magnetUri, patch) => ipcRenderer.invoke('UPDATE_FAVORITE', magnetUri, patch),
})
