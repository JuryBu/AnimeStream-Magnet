import { useState, useEffect, useCallback } from 'react'
import api from '../api'

export function useHistory() {
    const [history, setHistory] = useState([])
    const [maxItems, setMaxItems] = useState(100)

    // 加载历史记录
    const loadHistory = useCallback(async () => {
        try {
            const data = await api.getHistory()
            setHistory(Array.isArray(data) ? data : [])
            const max = await api.getMaxHistory()
            setMaxItems(max || 100)
        } catch (err) {
            console.error('Failed to load history:', err)
        }
    }, [])

    // 初始加载
    useEffect(() => {
        loadHistory()
    }, [loadHistory])

    // 清空历史记录
    const clearHistory = useCallback(async () => {
        try {
            await api.clearHistory()
            setHistory([])
        } catch (err) {
            console.error('Failed to clear history:', err)
        }
    }, [])

    // 删除单条历史记录
    const removeHistoryItem = useCallback(async (timestamp) => {
        try {
            const newHistory = await api.removeHistoryItem(timestamp)
            setHistory(Array.isArray(newHistory) ? newHistory : [])
        } catch (err) {
            console.error('Failed to remove history item:', err)
        }
    }, [])

    // 设置最大历史记录数
    const updateMaxItems = useCallback(async (max) => {
        try {
            await api.setMaxHistory(max)
            setMaxItems(max)
            // 重新加载以应用清理
            await loadHistory()
        } catch (err) {
            console.error('Failed to update max history:', err)
        }
    }, [loadHistory])

    return {
        history,
        maxItems,
        clearHistory,
        removeHistoryItem,
        updateMaxItems,
        reload: loadHistory,
    }
}
