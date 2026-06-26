import { createContext, useContext, useState, useCallback, useRef } from 'react'
import api from '../api'

// 解析并发上限：3-5 折中，兼顾「批量快」与「不打爆网络/WebTorrent」（高速且稳定）
const PARSE_CONCURRENCY = 4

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
    // 已请求取消的链接（含还没轮到 worker 的队列项），让取消对未开始项也生效
    const cancelledRef = useRef(new Set())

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

        // 受控并发解析：最多 PARSE_CONCURRENCY 条同时跑，跑完一条补一条（高速且稳定）
        const queue = [...magnetLinks]

        const runOne = async (link) => {
            // 排队期间已被取消的，直接跳过不发起
            if (cancelledRef.current.has(link)) {
                cancelledRef.current.delete(link)
                parsingRef.current.delete(link)
                setParsingLinks(prev => prev.filter(l => l !== link))
                return
            }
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
                    // 软失败（后端返回 {success:false}）走错误提示而非渲染空卡片；
                    // CANCELLED 是用户主动取消，不当错误弹提示
                    const msg = result?.error || '解析失败：未知错误'
                    if (msg !== 'CANCELLED') {
                        setError(prev => prev ? `${prev}\n${msg}` : msg)
                    }
                }
            } catch (err) {
                // IPC/网络层异常；CANCELLED 同样静默
                if (err && err.message === 'CANCELLED') {
                    console.log(`已取消解析: ${link}`)
                } else {
                    console.error(`解析失败: ${link}`, err)
                    setError(prev => prev ? `${prev}\n${err.message}` : err.message)
                }
            } finally {
                cancelledRef.current.delete(link)
                parsingRef.current.delete(link)
                setParsingLinks(prev => prev.filter(l => l !== link))
            }
        }

        const worker = async () => {
            while (queue.length > 0) {
                const link = queue.shift()
                if (link === undefined) break
                await runOne(link)
            }
        }
        const workers = Array.from(
            { length: Math.min(PARSE_CONCURRENCY, magnetLinks.length) },
            () => worker()
        )
        await Promise.all(workers)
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
        cancelledRef.current.add(magnetUri)  // 对还没轮到 worker 的队列项也生效
        try {
            await api.cancelPending(magnetUri)
        } catch (err) {
            console.error('取消解析失败:', err)
        }
        parsingRef.current.delete(magnetUri)
        setParsingLinks(prev => prev.filter(l => l !== magnetUri))
    }, [])

    // 取消所有正在解析的磁力链接
    const cancelAllParsing = useCallback(async () => {
        parsingRef.current.forEach(l => cancelledRef.current.add(l))  // 全部标记取消，含未开始项
        try {
            await api.cancelAllPending()
        } catch (err) {
            console.error('取消所有解析失败:', err)
        }
        parsingRef.current.clear()
        setParsingLinks([])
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
