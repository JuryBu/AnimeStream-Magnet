# Plan_1 · Stage 2 · 前端主题一致性与可读性（固定深色玻璃 + 无边框标题栏）

> 本 Stage 只解决「界面在任意壁纸下都看得清 + 拥有自定义无边框玻璃标题栏 + 切页/轮询不掉帧」三件事。
> ⚠️ 主题自适应（亮/暗自动切换、跟随壁纸明暗反色）整套留到 **Stage 6**，本 Stage 先做「固定一套深色玻璃」托底，先保证清晰，不做开关。

---

## 一、目标（这个 Stage 做完达到什么可见效果）

做完后启动 `StartApp.bat`（Electron 生产那套），应当肉眼可见以下变化：

1. **窗口没有 Windows 原生那条灰白标题栏**了，取而代之是一条和整体二次元玻璃风一致的自绘标题栏：左侧应用图标 + 标题「AnimeStream-Magnet」，右侧三个圆角玻璃按钮「最小化 / 最大化-还原 / 关闭」，关闭按钮 hover 变红。整条标题栏可以按住拖动窗口，按钮区不触发拖动。
2. **侧边栏导航文字在任何壁纸下都清晰可读**：以前未选中项是 `text-gray-600`（深灰），叠在浅色壁纸上几乎糊成一团；改后未选中项为高对比白色系 + 文字阴影，亮壁纸暗壁纸都看得清；整条侧边栏背景加深，玻璃质感更实。
3. **主内容区文字不再被「太透的白玻璃」吞掉**：以前内容卡片是 `rgba(255,255,255,0.35)` 的浅白玻璃，叠在亮壁纸上字几乎看不见。改后内容区是「深色玻璃 + 一层随壁纸透明度联动的暗色蒙版 + 文字阴影」，无论壁纸多亮多花，正文都浮在一层稳定的暗底上，清晰可读。
4. **明显更流畅**：切页不再每次把整页重挂导致闪烁掉帧；下载进度轮询不再每秒把整棵组件树重渲染；多层 `backdrop-filter` 叠加导致的卡顿被收敛。

可量化的验收口径见第六节（用 web-fetcher 连 Electron 实测截图对比）。

---

## 二、背景与依据（现状代码定位 + 为什么这么改 + 引用根因）

### 2.1 露原生标题栏 —— `electron/main.mjs:55`

```js
// main.mjs:49-66 createWindow()
frame: true,            // ← :55 露出 Windows 原生灰白标题栏，和二次元玻璃风格割裂
transparent: false,
backgroundColor: '#1a1a2e',
```

- 现状：`frame: true` 直接吃一条系统原生标题栏，颜色、字体、按钮全是系统默认灰白，跟下面整套粉/紫/玻璃风彻底两个世界，视觉割裂。
- 另外 `main.mjs` 全文没有 `Menu.setApplicationMenu(null)`，所以还挂着 Electron 默认菜单栏（File/Edit/View…），更碍眼。注释 `main.mjs:71` 甚至写「DevTools 可通过菜单 View -> Toggle Developer Tools」，说明默认菜单当前是开着的。
- 根因层面这属于「双后端以 Electron 为唯一标准」决策下，生产外观必须自己掌控，不能让系统默认外观漏进来。

### 2.2 侧边栏未选中文字看不清 —— `src/components/Sidebar.jsx:71` 与 `:77`

```jsx
// Sidebar.jsx:71  图标颜色
className={`w-6 h-6 ... ${isActive ? 'text-pink-500' : 'text-gray-600 group-hover:text-pink-400'}`}
// Sidebar.jsx:77  文字标签颜色
className={`text-xs mt-1 font-medium ... ${isActive ? 'text-pink-500' : 'text-gray-600 group-hover:text-pink-400'}`}
```

- 现状：未选中态用 `text-gray-600`（约 `#4B5563` 深灰）。问题在于侧边栏背景是半透明玻璃（`.glass-dark`），背后就是用户壁纸 —— **浅色/高亮壁纸**透上来时，深灰文字和浅背景对比度极低，几乎读不出来。
- 整条侧边栏 `Sidebar.jsx:26` 用的 `glass-dark`，当前定义在 `index.css:74-79` 是 `rgba(30,30,50,0.4)`，透明度 0.4 偏高，亮壁纸照样大面积透上来，托不住文字。

### 2.3 内容区太透文字被吞 —— `src/App.jsx:58` + `index.css:32/66-72`

```jsx
// App.jsx:58  主内容卡片
<div className="glass rounded-2xl h-full p-6 overflow-auto">
```

```css
/* index.css:32 */ --glass-white: rgba(255, 255, 255, 0.35);
/* index.css:66-72 .glass 用了 --glass-white */
.glass { background: var(--glass-white); backdrop-filter: blur(16px); ... }
```

- 现状：主内容区 `App.jsx:58` 用 `.glass`，背景是 `rgba(255,255,255,0.35)` 的**浅白玻璃**。页面正文（解析卡片、文件名、进度数字、设置项标签）大多是深色文字，而浅白玻璃在亮壁纸下几乎透明，深色文字直接糊进亮背景，对比度崩塌。
- 根因关键：壁纸透明度是用户可调的（`useWallpaper.jsx:13` 的 `opacity`，默认 0.8，存在 electron-store `wallpaperOpacity`）。用户把壁纸调得越实（opacity 越高），背景越花、越亮，内容区却是固定的浅白玻璃，**两者没有任何联动**，于是「壁纸越好看，正文越看不清」。这就是要做「受壁纸透明度联动的暗色蒙版」的直接动机。

### 2.4 缺少窗口控制 IPC —— `preload.cjs` 全文 + `main.mjs` IPC 区

- `frame:false` 之后，最小化/最大化/关闭这些原本由系统标题栏提供的能力就没了，必须自绘按钮 + 走 IPC 让主进程执行。
- 现状 `preload.cjs:4-44` 暴露的 `electronAPI` 里**没有任何窗口控制方法**（没有 minimize/maximize/close/isMaximized）；`main.mjs:94-399` 的 `setupIpcHandlers()` 里也**没有对应 handler**。所以做 `frame:false` 的同时必须把这套 IPC 补齐，否则窗口直接无法操作（连关都关不掉，只能任务管理器杀）。

### 2.5 流畅度三处根因

1. **每秒全量轮询 + 整树重渲染** —— `src/hooks/useTorrent.js:21`
   ```js
   const interval = setInterval(fetchProgress, 1000)   // useTorrent.js:21
   // :13 setTorrents(progress) 每次都 setState 新数组引用
   ```
   每秒 `setTorrents(新数组)`，即便进度没变也产生新引用，触发用到该 hook 的整棵子树重渲染。下载页有进度条 shimmer 动画（`index.css:185-201`）时，这种无脑重渲染叠加动画会肉眼掉帧。
2. **多层 `backdrop-filter` 叠加** —— `index.css` 里 `.glass`/`.glass-dark`/`.card`/`.input-glass`/`.btn-secondary` 全部各自 `backdrop-filter: blur(...)`。当内容区 `.glass`(:66) 里又套了若干 `.card`(:162)，就是「玻璃叠玻璃」，每层都要实时对背景做高斯模糊采样，是 Chromium 合成层的性能大户，层数越多越卡（尤其壁纸是大图/GIF 时）。
3. **切页整页重挂** —— `src/App.jsx:59` `<AnimatePresence mode="wait">` + `Routes key={location.pathname}`(:60)。`mode="wait"` 会等旧页退出动画完整播完再挂新页，配合 `key=pathname` 每次换路由都**整页卸载重挂**，切页有明显空窗 + 重新挂载开销。

### 2.6 壁纸透明度数据通路（联动蒙版的依据）

- `useWallpaper.jsx:13` `opacity` state，`:25` 从后端读 `wallpaperOpacity`，`:141 updateOpacity` 写回。
- `Background.jsx:4` 已经 `const { ..., opacity } = useWallpaper()`，`:21` 用它控制壁纸图层透明度。
- 结论：`opacity` 这个值已经是全局可取的 Context 值，内容区蒙版直接复用它做联动即可，**无需新增任何后端字段或 IPC**，零成本接入。

---

## 三、详细方案（分步骤 + 具体文件:行 + 改法/设计草案）

### 步骤 1：主进程去边框 + 去菜单 + 补窗口控制 IPC（`electron/main.mjs`）

**1a. 改 `createWindow()`（main.mjs:49-66）**

把 `frame: true` 改为 `frame: false`，并显式开启系统圆角阴影体验。建议：

```js
mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1200,
    minHeight: 800,
    frame: false,                 // ← 由 true 改为 false：去掉原生标题栏
    transparent: false,           // 维持不透明（避免 backdrop-filter 透到桌面 + 性能）
    backgroundColor: '#1a1a2e',
    // titleBarStyle 不设；Windows 下 frame:false 即完全自绘
    webPreferences: { /* 原样不动 */ },
    icon: path.join(__dirname, '../public/icon.ico'),
    show: false,
})
```

> 决策说明：不用 `titleBarStyle: 'hidden'` + `titleBarOverlay`（那是给系统画三键的方案，颜色受限、跨平台行为不一致），直接 `frame:false` 全自绘，才能做出玻璃质感按钮，符合「自己掌控外观」。

**1b. 关闭默认应用菜单**

在 `app.whenReady().then(...)`（main.mjs:419）里，`createWindow()` 之前加一行（需在文件顶部 `import` 补上 `Menu`，当前 `main.mjs:1` 的 import 没有 `Menu`）：

```js
import { app, BrowserWindow, ipcMain, dialog, shell, protocol, Menu } from 'electron'  // ← 补 Menu
...
app.whenReady().then(async () => {
    Menu.setApplicationMenu(null)   // ← 新增：彻底去掉 File/Edit/View 默认菜单
    registerFileProtocol()
    ...
})
```

> 注意：去掉默认菜单后，原本靠菜单开 DevTools 的路子没了。开发期保留快捷键即可——`frame:false` 不影响 `Ctrl+Shift+I`，Electron 默认仍可用；若被禁，可在 `createWindow` 里 `mainWindow.webContents` 上自行绑，但这属于开发便利，非本 Stage 必须项。

**1c. 在 `setupIpcHandlers()` 末尾（main.mjs:398 `SHOW_IN_FOLDER` handler 之后、:399 `}` 之前）新增窗口控制 handler：**

```js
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
```

**1d. 让标题栏的「最大化/还原」图标能随窗口状态切换** —— 主进程主动推事件给渲染层。在 `createWindow()` 里 `mainWindow.on('closed', ...)`（main.mjs:80）附近补：

```js
const sendMaxState = () => {
    mainWindow?.webContents.send('WINDOW_MAXIMIZE_STATE', mainWindow.isMaximized())
}
mainWindow.on('maximize', sendMaxState)
mainWindow.on('unmaximize', sendMaxState)
```

> 这样用户双击标题栏拖到屏幕顶 Aero Snap 最大化时，前端按钮图标也能正确变成「还原」。

### 步骤 2：preload 暴露窗口控制 API（`electron/preload.cjs`）

在 `electronAPI` 对象里（preload.cjs:43 `showInFolder` 之后、:44 `}` 之前）新增：

```js
    // 外部操作
    openInExternalPlayer: (streamUrl) => ipcRenderer.invoke('OPEN_IN_EXTERNAL_PLAYER', streamUrl),
    showInFolder: (filePath) => ipcRenderer.invoke('SHOW_IN_FOLDER', filePath),

    // === 窗口控制 ===
    windowMinimize: () => ipcRenderer.invoke('WINDOW_MINIMIZE'),
    windowToggleMaximize: () => ipcRenderer.invoke('WINDOW_TOGGLE_MAXIMIZE'),
    windowClose: () => ipcRenderer.invoke('WINDOW_CLOSE'),
    windowIsMaximized: () => ipcRenderer.invoke('WINDOW_IS_MAXIMIZED'),
    // 订阅最大化状态变更；返回取消订阅函数（务必能解绑，防 StrictMode 双挂泄漏）
    onWindowMaximizeState: (cb) => {
        const handler = (_e, isMax) => cb(isMax)
        ipcRenderer.on('WINDOW_MAXIMIZE_STATE', handler)
        return () => ipcRenderer.removeListener('WINDOW_MAXIMIZE_STATE', handler)
    },
```

> `onWindowMaximizeState` 返回解绑函数，是为了 React `useEffect` cleanup 时能 `removeListener`——否则 StrictMode 开发期双挂 + 热更新会累积监听器泄漏。

### 步骤 3：api 适配层补窗口控制（`src/api/index.js`）

虽然窗口控制是 Electron 专属，但为保持「前端只认 `api`、不直接摸 `window.electronAPI`」的分层约定（适配层的意义就在此），在 `api` 对象里（index.js:299 `showInFolder` 附近、`getEnvironment` 之前）补一组，浏览器降级为 no-op：

```js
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
        return () => {}   // 浏览器返回空解绑函数，调用方无需分支判断
    },
```

### 步骤 4：新建玻璃质感标题栏组件（`src/components/TitleBar.jsx`，新增）

设计草案（高约 40px，整条 `-webkit-app-region: drag`，按钮区 `no-drag`）：

```jsx
import { useEffect, useState } from 'react'
import { HiOutlineSparkles } from 'react-icons/hi'
import { VscChromeMinimize, VscChromeMaximize, VscChromeRestore, VscChromeClose } from 'react-icons/vsc'
import api from '../api'

export default function TitleBar() {
    const [isMax, setIsMax] = useState(false)

    useEffect(() => {
        // 初始同步一次 + 订阅主进程推送，返回的 unsubscribe 在 cleanup 调用
        api.windowIsMaximized().then(setIsMax)
        const unsub = api.onWindowMaximizeState(setIsMax)
        return unsub
    }, [])

    return (
        <div
            className="titlebar flex items-center justify-between h-10 px-3 select-none"
            style={{ WebkitAppRegion: 'drag' }}
        >
            {/* 左：图标 + 标题 */}
            <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg gradient-pink flex items-center justify-center shadow">
                    <HiOutlineSparkles className="w-4 h-4 text-white" />
                </div>
                <span className="text-sm font-semibold tracking-wide text-white/90"
                      style={{ textShadow: '0 1px 3px rgba(0,0,0,0.6)' }}>
                    AnimeStream-Magnet
                </span>
            </div>

            {/* 右：窗口控制按钮，整组 no-drag */}
            <div className="flex items-center gap-1" style={{ WebkitAppRegion: 'no-drag' }}>
                <button className="titlebar-btn" title="最小化"
                        onClick={() => api.windowMinimize()}>
                    <VscChromeMinimize className="w-4 h-4" />
                </button>
                <button className="titlebar-btn" title={isMax ? '还原' : '最大化'}
                        onClick={async () => setIsMax(await api.windowToggleMaximize())}>
                    {isMax ? <VscChromeRestore className="w-4 h-4" /> : <VscChromeMaximize className="w-4 h-4" />}
                </button>
                <button className="titlebar-btn titlebar-btn-close" title="关闭"
                        onClick={() => api.windowClose()}>
                    <VscChromeClose className="w-4 h-4" />
                </button>
            </div>
        </div>
    )
}
```

配套样式加到 `index.css` 末尾（第 291 行后）：

```css
/* 自绘标题栏 */
.titlebar {
    background: rgba(20, 20, 35, 0.55);
    backdrop-filter: blur(20px);
    -webkit-backdrop-filter: blur(20px);
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    position: relative;
    z-index: 50;            /* 高于侧边栏(z-30)与内容(z-10) */
    flex-shrink: 0;
}
.titlebar-btn {
    width: 32px; height: 28px;
    display: flex; align-items: center; justify-content: center;
    border-radius: 8px;
    color: rgba(255, 255, 255, 0.8);
    background: transparent;
    transition: background .18s ease, color .18s ease;
    cursor: pointer; border: none;
}
.titlebar-btn:hover { background: rgba(255, 255, 255, 0.16); color: #fff; }
.titlebar-btn-close:hover { background: #e53e3e; color: #fff; }
```

> `react-icons/vsc`（VS Code 风格 Chrome 窗口控制图标）项目已装 `react-icons`（Sidebar.jsx:3 已在用 `react-icons/hi`），直接用同库的 `vsc` 子集，零新依赖。

### 步骤 5：把标题栏挂进布局 + 重排层级（`src/App.jsx`）

当前根布局（App.jsx:46-71）是「Background 绝对定位 + 侧边栏绝对 + 内容区 `pl-20`」。要插入顶部标题栏，把整体改成「上下两段 flex」：标题栏在上，下面才是「侧边栏 + 内容」横向区。改 `App.jsx` 的 return（:43-74）：

```jsx
return (
  <WallpaperProvider>
    <ParseProvider>
      <div className="relative w-full h-full flex flex-col">
        {/* 背景层（铺满整窗，含标题栏下方）*/}
        <Background />

        {/* 顶部自绘标题栏 */}
        <div className="relative z-50">
          <TitleBar />
        </div>

        {/* 标题栏下方：侧边栏 + 内容 */}
        <div className="relative flex-1 min-h-0">
          <div className="absolute left-0 top-0 h-full z-30">
            <Sidebar />
          </div>
          <div className="relative z-10 h-full pl-20">
            <main className="h-full p-6 overflow-auto">
              {/* 内容区：深色玻璃 + 联动蒙版，详见步骤 7 */}
              <div className="content-surface rounded-2xl h-full p-6 overflow-auto">
                <AnimatePresence mode="wait">
                  <Routes location={location} key={location.pathname}>
                    {/* 路由原样不动 */}
                  </Routes>
                </AnimatePresence>
              </div>
            </main>
          </div>
        </div>
      </div>
    </ParseProvider>
  </WallpaperProvider>
)
```

顶部补 `import TitleBar from './components/TitleBar'`（与现有 import 同区，App.jsx:4 附近）。

> ⚠️ 注意 `min-h-0`：flex 子项默认 `min-height:auto` 会撑破 `overflow:auto`，必须给中间那段加 `min-h-0` 才能让内容区正确出现内部滚动条而不是把标题栏挤掉。这是 flexbox 滚动容器的经典坑。

### 步骤 6：侧边栏文字高对比 + 文字阴影 + 加深背景（`src/components/Sidebar.jsx` + `index.css`）

**6a. 图标颜色（Sidebar.jsx:71）** 未选中由 `text-gray-600` 改 `text-white/85`：

```jsx
className={`w-6 h-6 transition-colors duration-300 ${isActive ? 'text-pink-400' : 'text-white/85 group-hover:text-pink-300'}`}
```

**6b. 文字标签（Sidebar.jsx:77）** 同理，并补文字阴影类：

```jsx
className={`text-xs mt-1 font-medium nav-label transition-colors duration-300 ${isActive ? 'text-pink-400' : 'text-white/85 group-hover:text-pink-300'}`}
```

`index.css` 末尾加：

```css
.nav-label { text-shadow: 0 1px 3px rgba(0, 0, 0, 0.55); }
```

> 选 `text-white/85` 而非纯白：纯白在极亮壁纸上反而刺眼且无层次，85% 白 + 黑色文字阴影=亮底靠阴影描边、暗底靠白色本体，两端都清晰。激活色由 `pink-500` 提到 `pink-400`（更亮一档），因为现在底色变深，浅一点的粉在深底上更跳。

**6c. 加深 `.glass-dark`（index.css:74-79）** 把 `rgba(30,30,50,0.4)` 提到 `0.62` 并略增边框亮度：

```css
.glass-dark {
    background: rgba(24, 24, 42, 0.62);   /* 0.4 → 0.62，托得住白字 */
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
    border: 1px solid rgba(255, 255, 255, 0.12);
}
```

> 不直接改成纯不透明：保留玻璃通透感是这 app 的灵魂，0.62 是「能托住白字 + 仍透出壁纸氛围」的折中。

### 步骤 7：内容区暗色玻璃 + 受壁纸透明度联动蒙版 + 文字阴影（`src/App.jsx` + 新组件/CSS）

核心：内容区不再用浅白 `.glass`，改成深色玻璃底，并叠一层透明度随壁纸 `opacity` 联动的暗色蒙版——**壁纸越实（opacity 越高、越花），蒙版越浓**，保证正文始终浮在稳定暗底上。

**7a. 新增 `.content-surface` 基础玻璃（index.css 末尾）**

```css
/* 主内容区：深色玻璃底（替代过透的 .glass）*/
.content-surface {
    position: relative;
    background: rgba(22, 22, 40, 0.55);
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
    border: 1px solid rgba(255, 255, 255, 0.10);
    box-shadow: var(--shadow-soft);
    isolation: isolate;        /* 让伪元素蒙版与内部 .card 的层叠独立 */
}
/* 联动蒙版：用 CSS 变量 --veil 控浓度，由 React 注入 */
.content-surface::before {
    content: '';
    position: absolute; inset: 0;
    border-radius: inherit;
    background: rgba(10, 10, 22, var(--veil, 0.18));
    pointer-events: none;
    z-index: -1;               /* 压在内容下、玻璃上 */
}
```

**7b. 在 `App.jsx` 用壁纸 opacity 算出 `--veil` 注入**

`App.jsx` 内容区那层需要拿到 `opacity`。因为 `useWallpaper()` 必须在 `WallpaperProvider` 内部调用，把内容区抽成一个小子组件（放在 App.jsx 内或单独文件均可），示意：

```jsx
import { useWallpaper } from './hooks/useWallpaper.jsx'

function ContentSurface({ children }) {
    const { opacity, currentWallpaper } = useWallpaper()
    // 无壁纸 → 默认渐变背景本就柔和，蒙版给低值；有壁纸 → 随 opacity 线性加浓
    const veil = currentWallpaper ? 0.12 + opacity * 0.30 : 0.10
    return (
        <div className="content-surface text-shadow-soft rounded-2xl h-full p-6 overflow-auto"
             style={{ '--veil': veil }}>
            {children}
        </div>
    )
}
```

`opacity=0.8`（默认）时 `veil ≈ 0.36`，正文下方有一层明显但不死黑的暗膜；`opacity=0` 时 `veil=0.12`，几乎纯玻璃。把步骤 5 里的 `<div className="content-surface ...">` 换成 `<ContentSurface>...</ContentSurface>`。

**7c. 正文文字阴影类（index.css 末尾）** 给内容区一个温和文字阴影，让正文在任何残留亮斑上都有描边：

```css
.text-shadow-soft, .text-shadow-soft :where(p, span, h1, h2, h3, h4, label, a, li, div) {
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
}
```

> ⚠️ 风险：这条全局给后代加阴影可能影响个别已有深色文字的页面（解析/设置页正文当前多是深色 `#333`）。配套微调见步骤 8——内容区底色转深后，页面正文颜色也要同步从深色调浅，否则深字叠深底自己看不清。本条阴影对浅色字是加分、对深色字需配合 8 一起改。

### 步骤 8：内容区转深底后，正文/输入/卡片配色同步调浅（`index.css` 令牌微调）

内容区从浅白底变深底后，原先为浅底设计的深色文字会「深字叠深底」。最小必要联动（不动各页 JSX，只调 `index.css` 令牌与基础类）：

- `.card`（index.css:162-170）背景 `var(--glass-white)`(0.35 白) 在深底上偏灰糊，提到 `.card { background: rgba(255,255,255,0.10); border:1px solid rgba(255,255,255,0.18); }` 并把卡片内默认字色交给上面的浅色继承。
- `.input-glass`（:139-159）`color:#333` 在深底输入框里看不清，改 `color: #f3f3f7` + placeholder 提亮到 `rgba(230,230,240,0.55)`。
- `.btn-secondary`（:120-136）`color:#666` 改 `color: rgba(245,245,250,0.9)`。
- 给内容区根加一个默认浅色字基线（在 `.content-surface` 里）：`color: rgba(240, 240, 248, 0.92);`，让没显式设色的文字默认走浅色。

> 这一步是「深底化」的必然连带改动，范围控制在 `index.css` 基础类，不逐页改 JSX，降低回归面。各页若有写死 `text-gray-xxx` 深色的局部，列入第六节实测核查清单逐页扫。

### 步骤 9：流畅度三连优化

**9a. 轮询去抖：进度无变化不 setState（`src/hooks/useTorrent.js:11-23`）**

```js
useEffect(() => {
    let last = ''
    const fetchProgress = async () => {
        try {
            const progress = await api.getProgress()
            const arr = Array.isArray(progress) ? progress : []
            const sig = JSON.stringify(arr)   // 轻量签名；种子数量级很小，开销可忽略
            if (sig !== last) { last = sig; setTorrents(arr) }
        } catch (err) { console.error('Failed to get progress:', err) }
    }
    fetchProgress()
    const interval = setInterval(fetchProgress, 1000)
    return () => clearInterval(interval)
}, [])
```

> 进度真在变时该重渲染照样重渲染（边下边播本就要实时进度），优化的是「值没变也每秒重渲染」的空转。后续 Stage（共享 config / 增量进度推送）可再升级为主进程 push，本 Stage 先消除空转即可。

**9b. 收敛多层 backdrop-filter**：内容区 `.content-surface` 保留一层 blur，其内部的 `.card`（:162）**去掉自身 `backdrop-filter`**（改为半透明纯色 `rgba(255,255,255,0.10)`，见步骤 8）——因为它已经在一层玻璃内部，再 blur 是对「已模糊背景」二次模糊，收益几乎为零、成本翻倍。规则：**同一视觉层级只保留最外层一处 backdrop-filter**。

**9c. 切页动画轻量化（`src/App.jsx:59`）**：`AnimatePresence mode="wait"` 改 `mode="popLayout"` 或直接去掉 `mode`（让进出同时进行，消除空窗等待）；并把页面切换动画从「整页 translateX」收敛为纯 `opacity` 淡入淡出（位移动画在大模糊背景上更易掉帧）。若各页用了 `motion.div` 包裹，统一过渡设为 `{ duration: 0.18 }` 的 opacity-only。具体页面内的 `motion` 配置在 `src/pages/*.jsx`，本 Stage 在 App 层先改 `mode`，页面级过渡作为连带项核查。

---

## 四、为未来留的扩展口（呼应「扩展性之上·为未来留设计」）

1. **主题以 CSS 变量为单一真源**：本 Stage 把内容区/侧边栏/标题栏的关键颜色、蒙版浓度都收敛到 `index.css` 的 `:root` 令牌与 `--veil` 变量。Stage 6 做亮/暗自适应时，只需切换 `:root`（或加 `[data-theme="light"]`）一组变量值，**无需动任何组件 JSX**。预留：现在新增令牌时统一加 `--surface-bg`、`--surface-veil-base`、`--text-on-surface` 这类语义化名（而非散落的 magic number），为后续主题切换铺好开关位。
2. **`--veil` 联动机制是通用模式**：壁纸透明度→蒙版浓度的线性映射，未来可平滑扩展为「跟随壁纸主色亮度自动反色」（Stage 6 算法只需替换 `veil` 的计算函数，注入口不变）。
3. **窗口控制 IPC 自成一组、可复用**：`WINDOW_*` 这套 handler + preload 暴露 + api 适配 + 事件订阅解绑，是标准三层范式。未来加「置顶/全屏/贴边吸附/多窗口」只需照此扩一个方法，分层不破。
4. **`TitleBar` 组件预留插槽**：标题栏中段目前空着，未来可放「全局解析进度小环 / 当前在线预览数 / 网络状态点」等全局状态指示（呼应「观看优先」——让用户在任何页都能瞄一眼后台解析/下载态）。组件结构用 `justify-between` 三段式，中段插槽零改造成本。
5. **api 适配层窗口控制的 no-op 降级**：浏览器调试态（mock:3001）下窗口控制安全空转，保证「双后端复用同一前端」不报错，延续 Stage1 根除参数漂移的同源思路。

---

## 五、边界情况与风险（容易踩的坑 + 需实测验证的点）

1. **`frame:false` 后窗口完全无法操作的致命风险**：必须确认步骤 1c/2/3/4 全链路通了再启动，否则窗口连关都关不掉（只能任务管理器结束 electron 进程）。**实测第一件事就是点关闭按钮能不能关。**
2. **拖动区与按钮冲突**：`-webkit-app-region: drag` 会让该区域内的 `<button>` 默认点不动（drag 吃掉点击），所以按钮组**必须**显式 `no-drag`（步骤 4 已加）。实测：标题栏空白处能拖窗、三个按钮能点。
3. **`select-none` + drag**：标题栏文字要 `select-none`，否则拖窗时会变成选中文字。已在步骤 4 加 `select-none`。
4. **flex 滚动塌陷**：步骤 5 的 `min-h-0` 不能漏，否则内容超长时会把标题栏/侧边栏挤出可视区或内部滚动失效。重点实测「解析页塞很多卡片时内容区内部滚动正常、标题栏不被挤走」。
5. **`isMaximized` 初始态与 Aero Snap**：用户用 Win+↑ 或拖到顶触发的「贴边最大化」在某些 Windows 上 `isMaximized()` 返回 false，导致按钮图标不准。步骤 1d 用 `maximize/unmaximize` 事件推送已覆盖正常最大化；贴边吸附属边角，记入小本本，本 Stage 不强求。
6. **DevTools 入口丢失**：`Menu.setApplicationMenu(null)` 后默认菜单没了。确认 `Ctrl+Shift+I` 仍可开（开发期需要）；若被禁，开发期临时在 createWindow 绑快捷键。
7. **文字阴影全局后代选择器误伤**：步骤 7c 的 `:where(...)` 给内容区所有后代文字加阴影，需逐页核查是否有「本就在白卡片上的深色小字」被阴影搞糊。`:where` 零特异性，个别页要覆盖很容易，但**必须逐页截图核查**（解析、下载、历史、存储、设置五页全过一遍）。
8. **深底化导致写死深色文字的页面变看不清**：步骤 8 只改了基础类，各 `pages/*.jsx` 里若有硬编码 `text-gray-700`/`text-[#333]` 之类，会在新深底上糊掉。**这是本 Stage 最大回归面**，第六节列为逐页必检项。
9. **CSP 不受影响**：本 Stage 不新增外链资源（图标走已装的 `react-icons`，非 CDN），`index.html:8` 的 CSP 无需改。字体仍走 Google Fonts CDN（index.html:12），打包离线回退问题属 Stage1/其他 Stage 范畴，本 Stage 不碰。
10. **`transparent:false` 与 backdrop-filter**：窗口不透明是对的——若改 `transparent:true` 想要真·透到桌面，backdrop-filter 性能会暴跌且白屏闪烁。保持 `false`，玻璃模糊的是「壁纸图层」而非桌面，性能可控。
11. **轮询签名 `JSON.stringify`**：种子数量级很小（个位数），stringify 开销可忽略；但若未来进度对象里塞了高频抖动字段（如实时速度小数），签名会永远不等于上次→优化失效。记入小本本：进度推送增量化时一并处理。

---

## 六、验收标准（含 web-fetcher 连 Electron 的具体验证步骤）

### 6.1 静态自检（改完先过）

- [ ] `git diff` 仅触及第七节清单文件，无误伤。
- [ ] `npm run build`（或 vite 构建）通过，无未定义 import（`TitleBar`、`react-icons/vsc`、`ContentSurface`）。
- [ ] 浏览器调试态（`server/mockApi.mjs` + vite dev）打开 `http://localhost:5173`，窗口控制按钮存在但点击无副作用（no-op 降级生效），页面不报错。

### 6.2 用 web-fetcher 连 Electron 实测（核心验收）

> 工具：`desktop_launch` 启动 exe → `desktop_connect_cdp` 连 CDP → `desktop_screenshot` 截图 + `desktop_inspect` 查结构 + `desktop_interact` 点按。

1. **启动**：`StartApp.bat` 或 `desktop_launch` 拉起 Electron 主程序（生产那套）。
2. **去边框/去菜单核验**：`desktop_screenshot` 全窗截图 —— 确认①顶部无 Windows 原生灰白标题栏；②无 File/Edit/View 菜单条；③自绘标题栏出现（左图标+标题、右三按钮）。
3. **窗口控制功能**：
   - `desktop_interact` 点「最小化」→ 窗口最小化到任务栏（再点任务栏图标恢复）。
   - 点「最大化」→ 窗口铺满；截图确认按钮图标变「还原」；再点「还原」→ 恢复且图标变回。
   - **最后再测**点「关闭」→ 窗口关闭、进程退出（这条放最后，因为会关掉程序）。
4. **拖动区**：`desktop_interact` 在标题栏空白处做拖拽，确认窗口跟着移动；在按钮上点击不触发拖动。
5. **可读性对比（关键）**：依次切到解析/下载/历史/存储/设置五页，每页 `desktop_screenshot`。逐页确认：
   - 侧边栏未选中项的图标+文字清晰可读（不再灰糊）。
   - 内容区正文（标题、文件名、进度数字、设置项标签、输入框文字）在当前壁纸下清晰，无「深字叠深底」或「浅字被亮壁纸吞」。
   - 选一张**很亮/很花**的壁纸（设置页加一张），把壁纸 `opacity` 拉到最高，回到解析页截图——确认联动蒙版生效、正文依旧清晰（这是 `--veil` 联动的命门验收）。
6. **流畅度主观核验**：在下载页有进行中种子时观察进度条 shimmer 是否顺滑、快速切页是否无明显空窗/闪烁。可用 `desktop_inspect` 或 CDP performance 辅助，但主要靠连续截图 + 主观判断。

### 6.3 通过判据

- 上述 6.2 全部勾选；五页截图里**找不到一处文字读不清**；窗口三键功能全部正确；切页无空窗闪烁。
- 发现任一页有写死深色文字糊在深底上 → 当场修该页 JSX（属步骤 8 连带），不留到下个 Stage。

---

## 七、涉及文件清单（改动/新增）

**改动：**

| 文件 | 关键改动 | 对应步骤 |
|---|---|---|
| `electron/main.mjs` | `:55` `frame:true→false`；`:1` import 补 `Menu`；`whenReady` 加 `Menu.setApplicationMenu(null)`；`setupIpcHandlers` 末尾加 4 个 `WINDOW_*` handler；`createWindow` 加 maximize/unmaximize 事件推送 | 步骤 1 |
| `electron/preload.cjs` | `electronAPI` 加 `windowMinimize/windowToggleMaximize/windowClose/windowIsMaximized/onWindowMaximizeState`（含解绑） | 步骤 2 |
| `src/api/index.js` | `api` 加同名窗口控制方法，浏览器 no-op 降级 | 步骤 3 |
| `src/App.jsx` | 根布局改 `flex-col`，顶部挂 `<TitleBar/>`，中段加 `min-h-0`，内容区由 `.glass` 换 `<ContentSurface>`（深玻璃+联动蒙版+文字阴影）；`AnimatePresence` `mode` 调整 | 步骤 5/7/9c |
| `src/components/Sidebar.jsx` | `:71`/`:77` 未选中色 `text-gray-600→text-white/85`，激活色 `pink-500→pink-400`，文字标签加 `nav-label` 阴影类 | 步骤 6 |
| `src/index.css` | `.glass-dark` 加深(0.4→0.62)；新增 `.titlebar/.titlebar-btn/.titlebar-btn-close/.content-surface(含::before veil)/.nav-label/.text-shadow-soft`；`.card/.input-glass/.btn-secondary` 深底配色微调 | 步骤 4/6/7/8/9b |
| `src/hooks/useTorrent.js` | `:11-23` 轮询加签名去抖，值不变不 setState | 步骤 9a |

**新增：**

| 文件 | 内容 |
|---|---|
| `src/components/TitleBar.jsx` | 玻璃质感自绘标题栏（图标+标题+最小化/最大化-还原/关闭，drag/no-drag，订阅最大化状态） |
| （可选）`src/components/ContentSurface.jsx` | 若不想内联在 App.jsx，可抽成独立文件；读 `useWallpaper().opacity` 算 `--veil` 注入 |

**显式不改（划清边界）：**

- 主题亮/暗自适应开关、跟随壁纸明暗自动反色 → **Stage 6**，本 Stage 只做固定深色玻璃。
- 字体 Google Fonts CDN 离线回退（index.html:12）→ 非本 Stage。
- 共享 `torrentConfig`、解析可靠性、保存按钮、流媒体 Range → 各自对应 Stage，本 Stage 不碰。

---

## 待复核/小本本

- [ ] Aero Snap（Win+↑/拖顶贴边）下 `isMaximized()` 可能不准导致还原图标错乱——本 Stage 仅用 maximize/unmaximize 事件覆盖标准最大化，贴边吸附留待后续。
- [ ] `useTorrent` 轮询签名法在「进度对象含高频抖动小数」时会失效——等进度推送增量化时一并升级为主进程 push。
- [ ] 步骤 7c 全局后代文字阴影 `:where(...)` 可能误伤个别白卡片深字，逐页核查后若有问题，改为只给 `.content-surface > *` 直接子级或精确到具体文本类。
- [ ] 各 `pages/*.jsx` 若有写死 `text-gray-700/#333` 深色文字，深底化后需逐页修；验收时发现即改，别留到下个 Stage。
- [ ] DevTools 快捷键在 `Menu.setApplicationMenu(null)` 后是否仍可用，开发期确认一次。
