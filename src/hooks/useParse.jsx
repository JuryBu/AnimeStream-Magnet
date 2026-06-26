import { createContext, useContext, useState, useCallback, useRef } from 'react'
import api from '../api'

// 创建解析状态 Context
const ParseContext = createContext(null)

// 解析状态 Provider
export function ParseProvider({ children }) {
    // 输入状态（保持不变）
    const [magnetUri, setMagnetUri] = useState('')

    // 解析结果（全局保持）
    const [parsedTorrents, setParsedTorrents] = useState([])

    // 正在解析的链接
    const [parsingLinks, setParsingLinks] = useState([])

    // 错误信息
    const [error, setError] = useState(null)

    // 防止重复解析
    const parsingRef = useRef(new Set())

    // 清除错误
    const clearError = useCallback(() => {
        setError(null)
    }, [])

    // 添加磁力链接解析
    const addMagnet = useCallback(async (links) => {
        clearError()

        // 分割多个磁力链接
        const magnetLinks = (Array.isArray(links) ? links : links.split(/[\s,\n]+/))
            .map(link => link.trim())
            .filter(link => link.startsWith('magnet:'))
            .filter(link => !parsingRef.current.has(link)) // 过滤已在解析的链接

        if (magnetLinks.length === 0) return

        // 标记为正在解析
        magnetLinks.forEach(link => parsingRef.current.add(link))
        setParsingLinks(prev => [...prev, ...magnetLinks])

        // 逐个解析（在后台进行，不会被页面切换中断）
        for (const link of magnetLinks) {
            try {
                const result = await api.addMagnet(link)
                if (result && result.success) {
                    setParsedTorrents(prev => {
                        // 避免重复添加
                        if (prev.some(t => t.torrentId === result.torrentId)) {
                            return prev
                        }
                        return [result, ...prev]
                    })
                } else {
                    // 软失败（后端返回 {success:false}，不抛异常）也要喂给错误提示，
                    // 否则会渲染出没有 name/files 的空卡片
                    const msg = result?.error || '解析失败：未知错误'
                    setError(prev => prev ? `${prev}\n${msg}` : msg)
                }
            } catch (err) {
                console.error(`解析失败: ${link}`, err)
                setError(prev => prev ? `${prev}\n${err.message}` : err.message)
            } finally {
                // 移除正在解析状态
                parsingRef.current.delete(link)
                setParsingLinks(prev => prev.filter(l => l !== link))
            }
        }
    }, [clearError])

    // 移除解析结果
    const removeParsedTorrent = useCallback((torrentId) => {
        setParsedTorrents(prev => prev.filter(t => t.torrentId !== torrentId))
    }, [])

    // 清空所有解析结果
    const clearParsedTorrents = useCallback(() => {
        setParsedTorrents([])
    }, [])

    // 取消单个磁力链接的解析
    const cancelParsing = useCallback(async (magnetUri) => {
        try {
            await api.cancelPending(magnetUri)
            parsingRef.current.delete(magnetUri)
            setParsingLinks(prev => prev.filter(l => l !== magnetUri))
        } catch (err) {
            console.error('取消解析失败:', err)
        }
    }, [])

    // 取消所有正在解析的磁力链接
    const cancelAllParsing = useCallback(async () => {
        try {
            await api.cancelAllPending()
            parsingRef.current.clear()
            setParsingLinks([])
        } catch (err) {
            console.error('取消所有解析失败:', err)
        }
    }, [])

    // 检查是否正在解析
    const isLoading = parsingLinks.length > 0

    const value = {
        // 输入状态
        magnetUri,
        setMagnetUri,

        // 解析状态
        parsedTorrents,
        parsingLinks,
        isLoading,
        error,

        // 操作方法
        addMagnet,
        removeParsedTorrent,
        clearParsedTorrents,
        cancelParsing,
        cancelAllParsing,
        clearError,
    }

    return (
        <ParseContext.Provider value={value}>
            {children}
        </ParseContext.Provider>
    )
}

// Hook 使用解析 Context
export function useParse() {
    const context = useContext(ParseContext)
    if (!context) {
        throw new Error('useParse must be used within a ParseProvider')
    }
    return context
}
