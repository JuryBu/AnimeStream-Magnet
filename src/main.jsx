import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
// 本地字体（@fontsource，打包进 dist，离线零回退，替代 Google Fonts CDN）
// 只取 Nunito 的 latin 子集（圆润拉丁/数字）；中文/CJK 回退系统字体。
// M PLUS Rounded 1c 是日文字体（含上百日文子集文件、对中文覆盖有限），本地化不划算，故不打包。
import '@fontsource/nunito/latin-400.css'
import '@fontsource/nunito/latin-500.css'
import '@fontsource/nunito/latin-600.css'
import '@fontsource/nunito/latin-700.css'
import App from './App'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
        <HashRouter>
            <App />
        </HashRouter>
    </React.StrictMode>
)
