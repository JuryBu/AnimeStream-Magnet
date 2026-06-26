# Plan_1 · Stage 6 · 主题自适应开关 + 种子健康度

> 本 Stage 属于「前端体验深化」批次，专攻两件事：① 让整套毛玻璃配色能在「固定深色玻璃」与「跟随壁纸主色调」之间切换，根治浅色壁纸下文字看不清的老问题；② 把种子的连接质量（peers / 可播性）摆到解析结果和文件列表里，让「观看优先」的灵魂理念在 UI 上有据可依——用户瞄一眼就知道这个种子值不值得点开播。

---

## 一、目标（这个 Stage 做完达到什么可见效果）

做完之后，主人能看到 / 用到这些**可见、可操作**的东西：

1. **设置页多出一张「外观主题」卡片**，里面有一个三选一开关：
   - `固定深色玻璃`（默认，等价现在的 `glass-dark`）
   - `跟随壁纸`（自动采样当前壁纸主色调，驱动侧边栏 / 内容区 / 标题栏配色）
   - `浅色玻璃`（适配亮色壁纸的浅色玻璃，文字转深色）
   - 选择后**立即生效**且**重启 App 后仍记得**（走 electron-store 持久化）。

2. **侧边栏 / 内容区毛玻璃随主题与壁纸联动**：
   - 「跟随壁纸」模式下，侧边栏 `glass-dark`、内容区 `glass` 的底色、文字色、激活高亮色，都由当前壁纸采样出的主色调推导，切换壁纸（轮播 / 手动）时跟着变。
   - 根治现状痛点：`Sidebar.jsx:71/77` 未选中项写死 `text-gray-600`，浅壁纸下几乎看不清；`App.jsx:58` 内容区 `.glass` = `rgba(255,255,255,0.35)` 太透，文字被壁纸吞掉。

3. **原生标题栏配色跟随主题**：`main.mjs:57` 当前 `backgroundColor: '#1a1a2e'` 写死。做完后窗口背景色（以及未来可能的自绘标题栏）能跟着主题色走，深色主题深、跟随壁纸时取壁纸暗色调，视觉不再割裂。

4. **解析结果卡片 + 文件列表显示种子健康度**：
   - 解析结果卡片头部新增一枚「健康度徽章」：绿色「源充足 · N peers」/ 黄色「源较少 · N peers」/ 红色「暂无连接源」，外加一句**可播性提示**（如「✅ 可以流畅预览」/「⚠️ 源较少，预览可能卡顿」/「❌ 暂无连接源，建议稍后重试」）。
   - 文件列表每个视频文件，在播放按钮旁显示一个小可播性圆点（绿 / 黄 / 红），呼应「观看优先」——让用户在点播放前就有预期。
   - 健康度数据**每秒随轮询自动刷新**（peers 是动态变化的，刚解析完可能 0，几秒后爬上来）。

> 一句话验收画面：换一张浅色壁纸 + 切到「跟随壁纸」主题，侧边栏文字清清楚楚不再糊；解析一个种子，卡片上挂着「🟢 源充足 · 12 peers · 可以流畅预览」的徽章。

---

## 二、背景与依据（现状代码定位 文件:行、为什么这么改、引用根因）

### 2.1 配色现状（已逐行核实）

| 位置 | 现状 | 问题 |
|---|---|---|
| `src/index.css:74-79` | `.glass-dark` = `background: rgba(30,30,50,0.4)` 写死 | 侧边栏底色固定深色，跟壁纸无关，无法自适应 |
| `src/index.css:66-72` | `.glass` = `var(--glass-white)` = `rgba(255,255,255,0.35)`（`:root` 第 32 行定义） | 内容区太透，亮壁纸下白底+浅灰字几乎不可读 |
| `src/components/Sidebar.jsx:71` | 未选中图标 `text-gray-600` | 浅壁纸下灰字看不清（根因点名） |
| `src/components/Sidebar.jsx:77` | 未选中标签 `text-gray-600` | 同上 |
| `src/components/Sidebar.jsx:26` | `<motion.aside className="... glass-dark">` | 整条侧边栏吃 `glass-dark`，硬编码深色 |
| `src/App.jsx:58` | `<div className="glass rounded-2xl ...">` | 内容区容器吃 `.glass`，硬编码半透白 |
| `electron/main.mjs:57` | `backgroundColor: '#1a1a2e'` 写死 | 标题栏 / 窗口底色固定深蓝紫，与主题无联动 |
| `electron/main.mjs:55` | `frame: true` | 露原生标题栏（本 Stage 不改 frame，但标题栏背景色要能跟随；自绘标题栏留到后续 Stage） |

**为什么要做主题开关而非一刀切**：深色玻璃在深色 / 高饱和壁纸下最稳，但主人的二次元壁纸很多是亮色系（樱花、晴空），深玻璃压在亮壁纸上会显脏。给「跟随壁纸」选项 + 保底「固定深色」+ 补「浅色玻璃」，覆盖所有壁纸场景，符合最高准则「能优化体验的都做」。

### 2.2 壁纸数据流与采样可行性（已核实）

- 壁纸状态全部集中在 `src/hooks/useWallpaper.jsx`（Context Provider）。当前壁纸 = `currentWallpaper`（第 37 行），是一个 `file://...` 或 `blob:` URL。
- `Background.jsx:24` 已经用 `<img src={currentWallpaper}>` 渲染，证明这个 URL 浏览器能加载 → **可以用一个隐藏 `<img>` + `<canvas>` 把它画上去采样主色，零额外依赖**（呼应要点「canvas 取色轻量不引库」）。
- `main.mjs:62` `webSecurity: false`，且第 42-47 行注册了 `local://` 协议、`file://` 直接可读，所以 canvas 读 `getImageData` **不会被跨域污染（taint）**，`file://` 同源可取像素。这是本方案成立的关键前提。
- 持久化通道现成：`main.mjs:15-27` 的 electron-store `defaults` 里加两个键即可（`themeMode`、可选 `themeAccent` 缓存），IPC 走 `preload.cjs` 既有模式，前端走 `api/index.js` 适配层——和壁纸设置一模一样的套路，零新基建。

### 2.3 健康度数据来源（已核实，有坑）

- `torrentManager.mjs:174` `getAllProgress()` 返回里**已经有 `numPeers: torrent.numPeers`**（第 174 行）——这就是健康度的核心数据源，每秒轮询 `getProgress` 时天然带回来。
- **但 `main.mjs:117-128` 的 `ADD_MAGNET` 解析返回里没带 `numPeers`**，所以 `useParse.jsx` 拿到的 `parsedTorrents` 里**没有 peers 字段**。这是要补的第一个洞。
- **WebTorrent 没有真正区分 seeders / leechers 的稳定字段**。`torrent.numPeers` 是当前已连接的 peer 总数（做种+下载者混合）。所以健康度只能基于 `numPeers`（+ 可选 `torrent.downloadSpeed`）来推断「可播性」，**不能伪造一个精确的 seeders 数字**——这点要在文档和 UI 文案上诚实（用「连接源」而非「做种者」）。
- `useTorrent.js:21` 已有每秒 `getProgress` 全量轮询；`parsedTorrents`（来自 `useParse`）和 `torrents`（来自 `useTorrent`）是两套独立 state，需要在解析页把两者按 `torrentId` 关联，才能让解析结果卡片拿到实时 peers。这是要补的第二个洞。
- `FileList.jsx:44` 已接收 `torrentId` prop，但内部没有 peers 信息；可播性圆点需要把种子级 peers 透传进来。

---

## 三、详细方案（分步骤，每步给具体 文件:行 + 改法 / 设计草案）

整体顺序：先做「主题状态层（持久化+IPC+适配）」→ 再做「采样 hook」→ 再「配色 token 化并接入组件」→ 最后「健康度数据补全+UI」。前三步是主题，第四步是健康度，互相独立可并行 review。

### 步骤 1 — 主题状态持久化（electron-store + IPC + mock + 适配层）

**1.1 electron-store 默认值**（`main.mjs:17-26` 的 `defaults`）新增：

```js
defaults: {
    // ...现有...
    themeMode: 'dark',        // 'dark' | 'wallpaper' | 'light'
    // themeAccent 不持久化主色（壁纸变就失效），仅持久化模式
}
```

**1.2 IPC handler**（`main.mjs` 在「壁纸相关」段后，约第 348 行后追加）：

```js
ipcMain.handle('GET_THEME_MODE', () => store.get('themeMode', 'dark'))
ipcMain.handle('SET_THEME_MODE', (event, mode) => {
    store.set('themeMode', mode)
    // 顺带把窗口底色调一下（步骤 5 会细化取值逻辑）
    if (mainWindow) {
        const bg = mode === 'light' ? '#f5f0f5' : '#1a1a2e'
        mainWindow.setBackgroundColor(bg)
    }
    return true
})
// 供「跟随壁纸」模式回写采样到的标题栏色（步骤 5）
ipcMain.handle('SET_WINDOW_BG', (event, hexColor) => {
    if (mainWindow && /^#[0-9a-fA-F]{6}$/.test(hexColor)) {
        mainWindow.setBackgroundColor(hexColor)
    }
    return true
})
```

**1.3 preload 暴露**（`preload.cjs` 在第 32 行 `setWallpaperOpacity` 后追加）：

```js
getThemeMode: () => ipcRenderer.invoke('GET_THEME_MODE'),
setThemeMode: (mode) => ipcRenderer.invoke('SET_THEME_MODE', mode),
setWindowBg: (hex) => ipcRenderer.invoke('SET_WINDOW_BG', hex),
```

**1.4 适配层**（`api/index.js` 在壁纸操作段后追加，浏览器降级用 localStorage 即可）：

```js
async getThemeMode() {
    if (isElectron()) return window.electronAPI.getThemeMode()
    return localStorage.getItem('themeMode') || 'dark'
},
async setThemeMode(mode) {
    if (isElectron()) return window.electronAPI.setThemeMode(mode)
    localStorage.setItem('themeMode', mode); return true
},
async setWindowBg(hex) {
    if (isElectron()) return window.electronAPI.setWindowBg(hex)
    return true // 浏览器无标题栏，no-op
},
```

> mock（`mockApi.mjs`）可选补对称的 `/api/theme` 路由，但调试态用 localStorage 降级已够，**优先不动 mock**，把精力放主线 Electron。若 Stage1 已抽 `torrentConfig` 共享模块，主题这块无共享必要，跳过。

### 步骤 2 — 壁纸主色采样 hook（canvas 取色，零依赖）

**新增文件** `src/hooks/useThemeColor.js`（或并入 `useWallpaper.jsx` 的 Provider，倾向**独立 hook 文件**便于后续扩展配色算法）。

设计：输入当前壁纸 URL，输出一组**派生配色 token**（主色 / 暗色 / 亮色 / 是否暗壁纸 / 推荐文字色）。采样用「缩小到 ~32×32 → 取像素均值 + 简单众数」轻量算法，不引 color-thief 之类库。

```js
import { useState, useEffect } from 'react'

// 把图片画到小 canvas 上采样平均色 + 亮度
function sampleImageColor(url) {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'  // file:// 同源不会污染，但显式声明更稳
    img.onload = () => {
      const size = 32
      const canvas = document.createElement('canvas')
      canvas.width = size; canvas.height = size
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(img, 0, 0, size, size)
      let r = 0, g = 0, b = 0, n = 0
      try {
        const { data } = ctx.getImageData(0, 0, size, size)
        for (let i = 0; i < data.length; i += 4) {
          // 跳过近透明像素
          if (data[i + 3] < 16) continue
          r += data[i]; g += data[i + 1]; b += data[i + 2]; n++
        }
      } catch (e) { resolve(null); return } // 跨域污染兜底
      if (!n) { resolve(null); return }
      r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n)
      // 感知亮度 (ITU-R BT.601)
      const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
      resolve({ r, g, b, luminance })
    }
    img.onerror = () => resolve(null)
    img.src = url
  })
}

// 由采样色派生整套主题 token
function deriveTokens(sample) {
  if (!sample) return null
  const { r, g, b, luminance } = sample
  const isDarkWallpaper = luminance < 0.5
  return {
    accentRgb: `${r}, ${g}, ${b}`,
    // 玻璃底色：暗壁纸用壁纸暗化版，亮壁纸用浅色玻璃
    sidebarGlass: isDarkWallpaper
      ? `rgba(${Math.round(r*0.4)}, ${Math.round(g*0.4)}, ${Math.round(b*0.5)}, 0.55)`
      : `rgba(255, 255, 255, 0.55)`,
    contentGlass: isDarkWallpaper
      ? `rgba(20, 20, 35, 0.45)`
      : `rgba(255, 255, 255, 0.45)`,
    textPrimary: isDarkWallpaper ? '#f0f0f5' : '#2a2a3a',
    textMuted: isDarkWallpaper ? 'rgba(240,240,245,0.7)' : 'rgba(40,40,60,0.7)',
    // 标题栏 / 窗口底色（回写给 main 进程）
    windowBg: '#' + [r, g, b].map(v =>
      Math.round(v * (isDarkWallpaper ? 0.5 : 0.85)).toString(16).padStart(2, '0')
    ).join(''),
    isDarkWallpaper,
  }
}

export function useThemeColor(currentWallpaper, themeMode) {
  const [tokens, setTokens] = useState(null)
  useEffect(() => {
    if (themeMode !== 'wallpaper' || !currentWallpaper) { setTokens(null); return }
    let alive = true
    sampleImageColor(currentWallpaper).then(s => {
      if (alive) setTokens(deriveTokens(s))
    })
    return () => { alive = false }
  }, [currentWallpaper, themeMode])
  return tokens
}
```

### 步骤 3 — 主题 Context（统一下发模式 + tokens + CSS 变量注入）

**改 `useWallpaper.jsx`**（或新建 `useTheme.jsx` Provider 包在 `WallpaperProvider` 内层）。倾向**新建 `src/hooks/useTheme.jsx`**，职责单一，`App.jsx:44-45` 的 Provider 嵌套里加一层：

```jsx
// App.jsx 包裹顺序
<WallpaperProvider>
  <ThemeProvider>      {/* 新增，需读到 currentWallpaper，故在 Wallpaper 内层 */}
    <ParseProvider>
      ...
```

`useTheme.jsx` 核心逻辑：
- `themeMode` state，初始 `await api.getThemeMode()`；`setThemeMode` 同步 `api.setThemeMode`。
- 用 `useWallpaper()` 拿 `currentWallpaper`，传入 `useThemeColor` 得到 `tokens`。
- **把 tokens 注入到 `document.documentElement` 的 CSS 变量上**（这样既能驱动 Tailwind 任意类，也能驱动 index.css 的 `.glass` / `.glass-dark`）：

```js
useEffect(() => {
  const root = document.documentElement.style
  if (themeMode === 'wallpaper' && tokens) {
    root.setProperty('--theme-sidebar-glass', tokens.sidebarGlass)
    root.setProperty('--theme-content-glass', tokens.contentGlass)
    root.setProperty('--theme-text-primary', tokens.textPrimary)
    root.setProperty('--theme-text-muted', tokens.textMuted)
    api.setWindowBg(tokens.windowBg)   // 回写标题栏色
  } else {
    // dark / light 用固定预设
    const preset = themeMode === 'light'
      ? { sg: 'rgba(255,255,255,0.55)', cg: 'rgba(255,255,255,0.5)', tp: '#2a2a3a', tm: 'rgba(40,40,60,0.7)', wb: '#f5f0f5' }
      : { sg: 'rgba(30,30,50,0.55)',   cg: 'rgba(30,30,50,0.4)',   tp: '#f0f0f5', tm: 'rgba(240,240,245,0.7)', wb: '#1a1a2e' }
    root.setProperty('--theme-sidebar-glass', preset.sg)
    root.setProperty('--theme-content-glass', preset.cg)
    root.setProperty('--theme-text-primary', preset.tp)
    root.setProperty('--theme-text-muted', preset.tm)
    api.setWindowBg(preset.wb)
  }
}, [themeMode, tokens])
```

**改 `index.css`**：把硬编码的 `.glass` / `.glass-dark` 背景改成吃 CSS 变量，并提供 fallback（保证变量未注入前不崩）：

```css
/* index.css:32-34 :root 里补默认值 */
:root {
  /* ...现有... */
  --theme-sidebar-glass: rgba(30, 30, 50, 0.55);
  --theme-content-glass: var(--glass-white);
  --theme-text-primary: #374151;     /* 约等于 text-gray-700 */
  --theme-text-muted: #6b7280;       /* 约等于 text-gray-500 */
}
/* index.css:66 .glass 改 */
.glass { background: var(--theme-content-glass); /* 其余 blur/border 不变 */ }
/* index.css:74 .glass-dark 改 */
.glass-dark { background: var(--theme-sidebar-glass); /* 其余不变 */ }
```

> 这样 `Sidebar.jsx:26` 的 `glass-dark` 和 `App.jsx:58` 的 `glass` **一行 className 都不用动**，背景自动跟随变量，改动面最小、回归风险最低。

### 步骤 4 — 文字色接入（解决 Sidebar 灰字看不清）

`Sidebar.jsx:71/77` 把写死的 `text-gray-600` 换成吃变量的 inline style（Tailwind 不便直接吃任意 CSS 变量，用 `style` 最干脆）：

```jsx
// Sidebar.jsx:70-73 图标
<item.icon
  className="w-6 h-6 transition-colors duration-300"
  style={{ color: isActive ? '#ec4899' /* pink-500 */ : 'var(--theme-text-primary)' }}
/>
// Sidebar.jsx:76-81 标签
<span
  className="text-xs mt-1 font-medium transition-colors duration-300"
  style={{ color: isActive ? '#ec4899' : 'var(--theme-text-muted)' }}
>{item.label}</span>
```

> hover 态的 `group-hover:text-pink-400` 可保留（Tailwind 类与 inline style 共存时，hover 由类接管即可；若冲突则改用 CSS 变量 + `:hover` 选择器，留小本本视实测）。

### 步骤 5 — 设置页「外观主题」卡片

`SettingsPage.jsx` 在「下载路径」卡片（第 114 行）之前或之后插入新卡片。从 `useTheme()` 取 `themeMode` / `setThemeMode`：

```jsx
const themeOptions = [
  { value: 'dark',      label: '深色玻璃', icon: '🌙', desc: '默认，适合深色/高饱和壁纸' },
  { value: 'wallpaper', label: '跟随壁纸', icon: '🎨', desc: '自动取壁纸主色调' },
  { value: 'light',     label: '浅色玻璃', icon: '☀️', desc: '适合明亮壁纸' },
]
// 卡片内：三个按钮，复用现有轮播模式按钮的样式（SettingsPage.jsx:286-298 那套 active 高亮）
```

样式直接抄第 286-298 行 `modeOptions` 那套 `bg-pink-400 text-white` / `bg-white/30` 的 active 写法，保持视觉一致。

### 步骤 6 — 健康度数据补全（后端）

**6.1 `main.mjs` ADD_MAGNET 返回补字段**（第 117-128 行 `return` 对象里加）：

```js
return {
  success: true,
  torrentId: torrent.infoHash,
  name: torrent.name,
  numPeers: torrent.numPeers,        // 新增：解析瞬间的连接数
  length: torrent.length,            // 新增：总大小，UI 可顺带展示
  files: torrent.files.map(...),     // 不变
}
```

**6.2 公共 tracker 注入（关键前置依赖）**：健康度要有意义，种子得真能连上 peer。这正是 Stage1 要根治的解析根因（`torrentManager.mjs:65` 没加 tracker）。**本 Stage 假定 Stage1 已落地共享 tracker 注入**；若 Stage1 尚未做，则本 Stage 的健康度会长期显示 0 peers——所以文档里把「Stage1 已完成」列为开始条件（见第五节风险）。

**6.3 实时刷新通道已现成**：`getAllProgress()`（`torrentManager.mjs:174`）已带 `numPeers`，`useTorrent.js:21` 每秒轮询。无需改后端轮询。

### 步骤 7 — 健康度 UI（前端）

**7.1 新增纯函数工具** `src/utils/health.js`（或就近放 `FileList.jsx` 顶部）：

```js
// 由 peers 数推导健康度等级 + 文案。诚实命名为「连接源」而非「做种者」
export function getHealth(numPeers = 0) {
  if (numPeers >= 8)  return { level: 'good', color: '#22c55e', dot: '🟢',
    label: `源充足 · ${numPeers} peers`, play: '可以流畅预览' }
  if (numPeers >= 1)  return { level: 'fair', color: '#eab308', dot: '🟡',
    label: `源较少 · ${numPeers} peers`, play: '源较少，预览可能卡顿' }
  return { level: 'none', color: '#ef4444', dot: '🔴',
    label: '暂无连接源', play: '暂无连接源，建议稍后重试' }
}
```

> 阈值（8 / 1）先拍脑袋定，留小本本，实测几个真实种子后再调。

**7.2 解析页关联实时 peers**（`ParsePage.jsx`）：从 `useTorrent()` 拿 `torrents`，按 `torrentId` 建 map，渲染时用实时值兜底解析瞬间的快照值：

```jsx
const { torrents } = useTorrent()
const liveMap = useMemo(
  () => Object.fromEntries(torrents.map(t => [t.torrentId, t])), [torrents])
// 卡片内（ParsePage.jsx:192 那块文件数/ID 行旁）
const live = liveMap[torrent.torrentId]
const peers = live?.numPeers ?? torrent.numPeers ?? 0
const health = getHealth(peers)
// 渲染健康度徽章
<span className="px-2 py-0.5 rounded-full text-xs font-medium"
      style={{ background: health.color + '22', color: health.color }}>
  {health.dot} {health.label}
</span>
<span className="text-xs text-gray-500">· {health.play}</span>
```

**7.3 文件列表可播性圆点**（`FileList.jsx`）：给 `FileList` 加一个 `numPeers` prop（`ParsePage.jsx:203` 传 `numPeers={peers}`），在视频文件播放按钮（第 96-104 行）旁加圆点：

```jsx
// FileList 函数签名加 numPeers
function FileList({ files, onPlayVideo, onDownload, torrentId, numPeers = 0 }) {
// 视频文件行，播放按钮前
{isVideo && (() => { const h = getHealth(numPeers); return (
  <span title={h.play} className="w-2.5 h-2.5 rounded-full shrink-0"
        style={{ background: h.color }} />
)})()}
```

> DownloadPage 已有 `torrents` 数据，若也想展示健康度可顺手复用 `getHealth`，但本 Stage 聚焦解析页，下载页留作可选增强。

---

## 四、为未来留的扩展口（呼应决策准则）

1. **主题模式枚举可扩展**：`themeMode` 用字符串枚举（`dark`/`wallpaper`/`light`）而非布尔，未来加「纯黑 OLED」「自定义强调色」「跟随系统亮暗」只需往 `themeOptions` 加项 + `deriveTokens` 加分支，UI 和持久化零改动。

2. **CSS 变量作为统一配色总线**：所有玻璃 / 文字色都收口到 `--theme-*` 变量。未来任何新组件想接入主题，只要吃这几个变量即可，不必再各自硬编码——为整站换肤铺好路。

3. **采样算法可插拔**：`useThemeColor.js` 把「采样」(`sampleImageColor`) 和「派生」(`deriveTokens`) 拆成两个纯函数。未来想升级成「取主色而非均值色」「提取调色板生成渐变」，只换实现不动调用方。`accentRgb` 已预留，后续可驱动按钮 / 进度条 / 激活指示器的强调色。

4. **健康度等级语义化**：`getHealth` 返回 `level` 字段（`good`/`fair`/`none`）而非只给颜色。未来要做「健康度排序」「自动过滤死种」「健康度趋势小图」都能复用这个等级。`play`（可播性文案）单独成字段，未来可结合 `downloadSpeed` / `timeRemaining` 做更精准的「预计可流畅播放」判断。

5. **标题栏色回写为后续自绘标题栏埋点**：`SET_WINDOW_BG` IPC + `windowBg` token 现在只调原生窗口背景，未来若 Stage 把 `frame:true` 改成自绘 frameless 标题栏（main.mjs:55），同一套色值直接喂给自绘标题栏，无缝衔接。

6. **诚实的数据语义**：用「连接源 / peers」而非编造「做种者数」，避免给用户错误信息——根本而非表面。未来若接入支持 scrape 的 tracker 拿到真实 seeders/leechers，再升级文案即可，数据契约不变。

---

## 五、边界情况与风险（容易踩的坑、需实测验证的点）

1. **canvas 跨域污染（taint）**：理论上 `webSecurity:false` + `file://` 同源不会污染，但 `blob:`（浏览器降级态）和某些壁纸路径可能触发 `SecurityError`。方案里 `getImageData` 已包 try/catch 返回 `null` 兜底，主题降级回深色预设。**必须实测**：换 `file://` 壁纸 + 浏览器 `blob:` 壁纸两种都验一遍取色不报错。

2. **采样性能**：每次换壁纸都 new Image + draw + getImageData。32×32 极小，单次 <5ms，但轮播频繁（最快 10s）时要确认无内存泄漏（`img` 用完即弃、`useEffect` cleanup 标 `alive=false` 已处理）。实测连续轮播 5 分钟看内存是否平稳。

3. **健康度长期为 0 的根因依赖**：若 **Stage1 的 tracker 注入未落地**，`torrentManager.mjs:65` 裸 `client.add` 连不上 peer，健康度永远红色「暂无连接源」。这不是本 Stage 的 bug，但会让验收看起来失败。**开始条件：Stage1 已完成 tracker 注入**；验收时用一个热门公开种子（peers 多）测试。

4. **peers 数字抖动**：`numPeers` 每秒变，徽章可能频繁绿黄红跳变，观感差。考虑加**去抖 / 滞回**（如降级要连续 3 秒低于阈值才变黄），留小本本，先上简单版实测抖动严重程度再决定。

5. **inline style 与 Tailwind hover 类共存**：步骤 4 给 Sidebar 文字用了 inline `style={{color}}`，而原 hover 是 Tailwind 类 `group-hover:text-pink-400`。inline style 优先级高于类，可能**压掉 hover 变色**。实测若 hover 失效，改用 CSS 变量 + 真实 `:hover` 选择器或 `data-` 属性方案。

6. **浅色主题下既有写死的 `text-gray-700`/`text-gray-500`**：全站卡片标题大量用 Tailwind 写死灰字（如 `ParsePage.jsx:181` `text-gray-700`、`SettingsPage` 一堆）。本 Stage 只接管 Sidebar 文字 + 玻璃底色，**内容区卡片里的写死灰字暂不全量替换**（工作量大、易回归）。深色主题下内容区玻璃仍偏暗时灰字可能偏淡——记小本本，后续 Stage 做「内容区文字 token 化」专项。先保证内容区玻璃在深色模式不要太透（已通过 `--theme-content-glass` 调到 0.4-0.45）。

7. **electron-store 旧用户迁移**：新增 `themeMode` 默认 `dark`，老用户配置文件没这个键 → `store.get('themeMode','dark')` 第二参兜底，安全。无需迁移逻辑。

8. **Provider 嵌套顺序**：`ThemeProvider` 必须在 `WallpaperProvider` **内层**（要读 `currentWallpaper`），否则 `useWallpaper()` 抛错。这是硬约束，code review 重点核对 `App.jsx` 嵌套层级。

---

## 六、验收标准（含用 web-fetcher 调 Electron 的具体验证步骤）

### 6.1 功能性验收清单

- [ ] 设置页出现「外观主题」卡片，三个按钮，当前选中态高亮正确。
- [ ] 切「跟随壁纸」→ 换一张亮色壁纸 → 侧边栏文字从糊变清晰，玻璃底转浅。
- [ ] 切「深色玻璃」→ 侧边栏恢复深色，文字浅色清晰。
- [ ] 切「浅色玻璃」→ 内容区 / 侧边栏转浅，文字转深。
- [ ] 重启 App（关掉重开）→ 主题选择被记住（electron-store 持久化生效）。
- [ ] 解析一个热门种子 → 卡片出现健康度徽章 + 可播性文案，且数字几秒内从 0 爬升。
- [ ] 文件列表视频行播放按钮旁出现对应颜色圆点，hover 显示可播性 tooltip。
- [ ] 原生窗口标题栏 / 边缘背景色随主题切换变化（深色主题深、浅色主题浅）。

### 6.2 用 web-fetcher 实测 Electron 的具体步骤

> 走 `desktop_*` 系列（CLAUDE.md「Electron 调试」流程）。先用 `StartApp.bat` 起 App（它会拉起 vite + electron 这套生产后端）。

1. **启动**：`StartApp.bat` 跑起来，确认 Electron 窗口出现（端口 5173 + 流媒体 9999 + 无 3001 mock）。
2. **连接**：`desktop_launch` / `desktop_connect_cdp` 连上 Electron 主窗口，`desktop_list_windows` 确认拿到渲染进程。
3. **基线截图**：`desktop_screenshot` 截「解析页 + 当前壁纸」初始态存档。
4. **主题切换验证**：
   - `desktop_interact` 点「设置」侧边栏 → 点「外观主题」三个按钮各一次，每次 `desktop_screenshot` 截图。
   - 重点对比「跟随壁纸」前后侧边栏文字清晰度（截图肉眼可辨）。
5. **持久化验证**：选「浅色玻璃」→ `desktop_close` 关 App → 重新 `StartApp.bat` 起 → 截图确认仍是浅色玻璃。
6. **健康度验证**：
   - 回解析页，`desktop_interact` 在输入框填一个**已知热门公开种子磁链**（验收前准备一个 peers 充足的，如某热门 Linux 发行版 ISO 磁链）→ 点解析。
   - 等 5-10 秒，`desktop_screenshot` 连续截 2-3 张，确认健康度徽章数字在变、颜色合理（应为绿/黄），文件行圆点出现。
   - `desktop_inspect` 查徽章 DOM，确认文案是「连接源 / peers」而非「做种者」。
7. **采样健壮性**：换一张 `blob:`（或异常）壁纸源，确认不白屏、不报 `SecurityError`（`desktop_inspect` 看 console）。
8. **回归**：跑一遍解析→播放→下载主流程，确认本 Stage 改动没破坏既有功能。

### 6.3 证据产物

- 主题三态 + 持久化前后截图（至少 5 张）。
- 健康度徽章随时间变化的连续截图（≥2 张）。
- console 无 `SecurityError` / 无新增报错的 `desktop_inspect` 输出。
- 改动文件 git diff。

---

## 七、涉及文件清单（改动 / 新增）

### 新增

| 文件 | 职责 |
|---|---|
| `src/hooks/useThemeColor.js` | 壁纸 canvas 采样 + 配色 token 派生（两个纯函数 + 一个 hook） |
| `src/hooks/useTheme.jsx` | 主题 Context Provider：管 `themeMode`、注入 CSS 变量、回写标题栏色 |
| `src/utils/health.js` | `getHealth(numPeers)` → 健康度等级 / 颜色 / 可播性文案纯函数 |

### 改动

| 文件 | 行号 / 位置 | 改动 |
|---|---|---|
| `electron/main.mjs` | `:17-26` defaults | 新增 `themeMode: 'dark'` |
| `electron/main.mjs` | `:348` 后 | 新增 `GET_THEME_MODE` / `SET_THEME_MODE` / `SET_WINDOW_BG` 三个 IPC handler |
| `electron/main.mjs` | `:117-128` | ADD_MAGNET 返回补 `numPeers`、`length` |
| `electron/main.mjs` | `:57`（间接） | `backgroundColor` 由 `SET_WINDOW_BG`/`SET_THEME_MODE` 动态调，初值保留 |
| `electron/preload.cjs` | `:32` 后 | 暴露 `getThemeMode`/`setThemeMode`/`setWindowBg` |
| `src/api/index.js` | 壁纸段后 | 新增 `getThemeMode`/`setThemeMode`/`setWindowBg`（浏览器走 localStorage 降级） |
| `src/index.css` | `:32-37` :root | 补 `--theme-sidebar-glass`/`--theme-content-glass`/`--theme-text-primary`/`--theme-text-muted` 默认值 |
| `src/index.css` | `:66 .glass` / `:74 .glass-dark` | `background` 改吃 `var(--theme-content-glass)` / `var(--theme-sidebar-glass)` |
| `src/App.jsx` | `:44-45` | 在 `WallpaperProvider` 内层套 `ThemeProvider` |
| `src/components/Sidebar.jsx` | `:70-73`、`:76-81` | 未选中图标 / 标签的 `text-gray-600` 改吃 `var(--theme-text-primary/-muted)` |
| `src/pages/SettingsPage.jsx` | `:114` 前后 | 新增「外观主题」卡片（三选一开关，复用第 286-298 行按钮样式） |
| `src/pages/ParsePage.jsx` | `:10`、`:176-209` | 引入 `useTorrent` 关联实时 peers；卡片头加健康度徽章；给 `FileList` 传 `numPeers` |
| `src/components/FileList.jsx` | `:44`、`:96-104` | 函数签名加 `numPeers`；视频行加可播性圆点 |

### 不改（但需确认 / 依赖）

- `electron/torrentManager.mjs:174` — `getAllProgress` 已含 `numPeers`，无需改，仅作健康度实时数据源。
- `electron/streamServer.mjs` — 不涉及。
- `src/hooks/useWallpaper.jsx` — 不改逻辑，仅被 `useTheme` 消费 `currentWallpaper`。
- `server/mockApi.mjs` — 本 Stage 主题持久化在调试态走 localStorage 降级，**优先不动 mock**（mock 仅调试用，主线以 Electron 为准）。

---

### 开始条件

- **Stage1（共享 torrentConfig + tracker 注入）已完成**——否则健康度长期 0 peers，验收无意义。
- 若 Stage1 未完成，本 Stage 主题部分（步骤 1-5）可独立先行，健康度部分（步骤 6-7）的验收推迟到 Stage1 后。
