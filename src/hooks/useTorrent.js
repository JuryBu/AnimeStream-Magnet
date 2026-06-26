import { useState, useEffect, useCallback } from 'react'
import api from '../api'

export function useTorrent() {
    const [torrents, setTorrents] = useState([])
    const [isLoading, setIsLoading] = useState(false)
    const [error, setError] = useState(null)

    // 轮询获取进度（值无变化不 setState，避免每秒空转触发整树重渲染）
    useEffect(() => {
        let last = ''
        const fetchProgress = async () => {
            try {
                const progress = await api.getProgress()
                const arr = Array.isArray(progress) ? progress : []
                const sig = JSON.stringify(arr)
                if (sig !== last) {
                    last = sig
                    setTorrents(arr)
                }
            } catch (err) {
                console.error('Failed to get progress:', err)
            }
        }

        fetchProgress()
        const interval = setInterval(fetchProgress, 1000)
        return () => clearInterval(interval)
    }, [])

    // 添加磁力链接
    const addMagnet = useCallback(async (magnetUri) => {
        setIsLoading(true)
        setError(null)

        try {
            const result = await api.addMagnet(magnetUri)
            if (result.success) {
                return result
            } else {
                setError(result.error || '添加失败')
                return null
            }
        } catch (err) {
            setError(err.message)
            return null
        } finally {
            setIsLoading(false)
        }
    }, [])

    // 暂停种子
    const pauseTorrent = useCallback(async (torrentId) => {
        try {
            const result = await api.pauseTorrent(torrentId)
            return result.success
        } catch (err) {
            console.error('Failed to pause torrent:', err)
            return false
        }
    }, [])

    // 恢复种子
    const resumeTorrent = useCallback(async (torrentId) => {
        try {
            const result = await api.resumeTorrent(torrentId)
            return result.success
        } catch (err) {
            console.error('Failed to resume torrent:', err)
            return false
        }
    }, [])

    // 删除种子
    const removeTorrent = useCallback(async (torrentId, deleteFiles = false) => {
        try {
            const result = await api.removeTorrent(torrentId, deleteFiles)
            return result.success
        } catch (err) {
            console.error('Failed to remove torrent:', err)
            return false
        }
    }, [])

    // 在系统播放器中打开
    const openInExternalPlayer = useCallback(async (streamUrl) => {
        try {
            return await api.openInExternalPlayer(streamUrl)
        } catch (err) {
            return { success: false, error: err.message }
        }
    }, [])

    return {
        torrents,
        isLoading,
        error,
        addMagnet,
        pauseTorrent,
        resumeTorrent,
        removeTorrent,
        openInExternalPlayer,
        clearError: () => setError(null),
        environment: api.getEnvironment(),
    }
}
