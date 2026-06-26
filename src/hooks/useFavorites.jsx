import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import api from '../api'

// 全局收藏态（Provider 模式，确保各页星标同步）
const FavoritesContext = createContext(null)

export function FavoritesProvider({ children }) {
    const [favorites, setFavorites] = useState([])

    const load = useCallback(async () => {
        try {
            const data = await api.getFavorites()
            setFavorites(Array.isArray(data) ? data : [])
        } catch (err) {
            console.error('加载收藏失败:', err)
        }
    }, [])

    useEffect(() => { load() }, [load])

    const isFavorited = useCallback((magnetUri) => favorites.some(f => f.magnetUri === magnetUri), [favorites])

    const addFavorite = useCallback(async (item) => {
        const next = await api.addFavorite(item)
        setFavorites(Array.isArray(next) ? next : [])
    }, [])

    const removeFavorite = useCallback(async (magnetUri) => {
        const next = await api.removeFavorite(magnetUri)
        setFavorites(Array.isArray(next) ? next : [])
    }, [])

    const toggleFavorite = useCallback(async (item) => {
        if (favorites.some(f => f.magnetUri === item.magnetUri)) {
            await removeFavorite(item.magnetUri)
        } else {
            await addFavorite(item)
        }
    }, [favorites, addFavorite, removeFavorite])

    const updateFavorite = useCallback(async (magnetUri, patch) => {
        const next = await api.updateFavorite(magnetUri, patch)
        setFavorites(Array.isArray(next) ? next : [])
    }, [])

    return (
        <FavoritesContext.Provider value={{ favorites, isFavorited, addFavorite, removeFavorite, toggleFavorite, updateFavorite, reload: load }}>
            {children}
        </FavoritesContext.Provider>
    )
}

export function useFavorites() {
    const ctx = useContext(FavoritesContext)
    if (!ctx) throw new Error('useFavorites must be used within a FavoritesProvider')
    return ctx
}
