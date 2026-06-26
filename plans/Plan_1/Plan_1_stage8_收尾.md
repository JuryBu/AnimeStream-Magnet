# Plan_1 · Stage 8 · 收尾：字体本地化 + 死代码清理 + 生产打包 + 端到端回归 + push 上线

> 本 Stage 是整个 Plan_1 的最后一环，目标是把前 7 个 Stage 的成果「封装成可交付的离线桌面应用」并安全推到远端仓库。
> 核心心法仍是「解决根本而不是表面、为未来留口、不怕麻烦」——所以这一步不是简单「跑个 build 完事」，而是把所有「打包后才会暴雷」的隐患（CDN 字体回退、缺失 icon、死代码、设计令牌两处漂移、敏感信息入库）一次性根除。

---

## 一、目标（这个 Stage 做完达到什么可见效果）

做完后应同时满足下面这些**可见、可验证**的结果：

1. **离线字体不回退**：断网 / 打包后运行，界面标题与正文仍是 Nunito + M PLUS Rounded 1c 圆润字体，而不是退回系统默认黑体。现状 `index.html:12-14` 走 Google Fonts CDN，打包成 exe 离线运行时字体加载失败、悄悄回退到 `-apple-system / sans-serif`，圆润二次元质感全丢。
2. **代码干净无死肉**：
   - `src/api/index.js` 里 `showInFolder` 的**重复定义**（第 141 行与第 299 行各定义一次，后者覆盖前者）合并为一处。
   - `src/pages/ParsePage.jsx` 里 `downloadingStatus` 这套 state（第 25 行声明、第 45/48/51 行写入）**只写不读**（没有任何 UI 消费它），属死代码，清掉或真正接上 UI。
3. **设计令牌单一真相源**：`src/index.css` 的 CSS 变量（`--glass-white` 等）与 `tailwind.config.js` 的 `colors.glass`、`colors.primary` 当前**各写一份且数值不一致**（详见背景），收敛到一致，避免「改了 CSS 没改 Tailwind」的漂移。
4. **生产构建可用**：`npm run build` 生成 `dist/`，Electron 以 `loadFile('../dist/index.html')`（`main.mjs:73`）加载，**所有页面、流媒体、IPC 全部正常**，控制台无 404 / CSP 报错。
5. **Windows 安装包产出**：`npm run dist`（即 `vite build && electron-builder`）成功打出 `release/` 下的 NSIS 安装包（`.exe`），双击能装、装完能跑、能解析能播放。
6. **端到端回归通过**：解析 → 在线预览 → 保存 → 历史/存储/设置/壁纸 全链路在「打包后的生产版」上各走一遍无回归。
7. **安全上线**：补好 `.gitignore`、确认无敏感信息 / 无大文件入库后，给仓库加 `remote` 并 `push`，线上抽查通过。

---

## 二、背景与依据（现状代码定位 + 为什么这么改）

### 2.1 字体走 CDN，离线必回退（根因）

- `index.html:10-14` 现状：

  ```html
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link
      href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;500;600;700&family=M+PLUS+Rounded+1c:wght@400;500;700&display=swap"
      rel="stylesheet">
  ```

- `src/index.css:18` 把 `font-family` 设成 `'Nunito', 'M PLUS Rounded 1c', -apple-system, ..., sans-serif`；`tailwind.config.js:22` 也有 `fontFamily.cute`。
- `index.html:8` 的 CSP 里 `style-src` 放行了 `https://fonts.googleapis.com`、`font-src` 放行了 `https://fonts.gstatic.com`——说明现在完全依赖外网。
- **为什么必须改**：本工具是「自用桌面应用」，使用场景大量在「下载/解析磁链」时，用户网络环境不稳定甚至无网；而且 `@font-face` 经 CDN 在 Electron 打包后首帧常加载失败，字体直接回退、UI 掉档。**根本解法是把字体文件下载到本地、用本地 `@font-face` 引入**，与 CDN 彻底解耦。

### 2.2 `showInFolder` 重复定义

- `src/api/index.js:141-148` 定义了一次 `showInFolder(folderPath)`（参数名 `folderPath`，浏览器分支 `return { success: true }`）。
- `src/api/index.js:299-306` 又定义了一次 `showInFolder(filePath)`（参数名 `filePath`，浏览器分支 `return true`）。
- JS 对象字面量里**后定义的键覆盖前者**，所以第 141 行那份是死的、永远不会被调用。两份的浏览器返回值还不一致（`{success:true}` vs `true`），是个隐形 bug 温床。**保留一份、统一返回**。

### 2.3 `downloadingStatus` 死代码

- `src/pages/ParsePage.jsx:25` `const [downloadingStatus, setDownloadingStatus] = useState({})`。
- `:45/:48/:51` 在 `handleDownload` 里 `setDownloadingStatus(...)` 写了三次（downloading / done / error）。
- 但整个文件里**没有任何地方读取 `downloadingStatus`**（搜索全文无消费点），UI 上看不到下载状态。这套 state 是「写了一半没接 UI」的半成品。
- **决策**：本工具灵魂是「观看优先于下载」，`handleDownload` 走的是 `api.downloadFile`（仅触发后台下载、不等价于保存）。Stage8 收尾原则是「清死肉」，所以**默认方案是删掉 `downloadingStatus` 整套**（连同 `handleDownload` 里的三处 set）。⚠️ 但要先确认前序 Stage 是否已规划「下载按钮真实状态反馈」——若已规划则改为「接上 UI」而非删除（见三-步骤2 的两种处理）。

### 2.4 设计令牌两处定义且不一致（漂移）

逐字段比对（`index.css:32-34` vs `tailwind.config.js:16-19`）：

| 令牌 | index.css 值 | tailwind.config.js 值 | 是否一致 |
|---|---|---|---|
| glass-white | `rgba(255,255,255,0.35)` (`:32`) | `rgba(255,255,255,0.3)` (`:17`) | ❌ 0.35 vs 0.3 |
| glass-dark | `rgba(0,0,0,0.15)` (`:34`) | `rgba(0,0,0,0.2)` (`:18`) | ❌ 0.15 vs 0.2 |
| primary-pink | `#FFB7C5` (`:23`) | `#FFB7C5` (`:11`) | ✅ |
| primary-blue/purple/lavender | 一致 | 一致 | ✅ |

- 另外 `.glass-dark`（`index.css:74-79`）背景写死成 `rgba(30,30,50,0.4)`，**和变量 `--glass-dark` 完全不是一回事**——变量定义了却没人用，类里又另写一份。这是「设计令牌没收敛」的典型现场。
- **为什么改**：留着两套不一致的值，未来任何配色微调都要改两个地方、还容易漏；且 Tailwind 的 `bg-glass-white` 和 CSS 类 `.glass` 渲染出的透明度不同，视觉不统一。**收敛成单一来源**。

### 2.5 打包配置现状与缺口

- `package.json:13-16` 脚本：`build` = `vite build`；`dist` = `npm run build && electron-builder`；另有 `pack`(`--dir`，免安装目录)。
- `package.json:54-72` `build` 配置已就绪：`appId`、`productName: AnimeStream-Magnet`、输出目录 `release/`、`files: [dist/**, electron/**]`、win target `nsis`、`nsis.oneClick:false` + 允许改安装目录。
- ⚠️ **缺口1（必修）**：`package.json:66` `win.icon: "public/icon.ico"` 与 `main.mjs:64` `icon: path.join(__dirname, '../public/icon.ico')` 都引用 `public/icon.ico`，但**实测 `public/` 目录根本不存在、icon.ico 缺失**（已用 PowerShell 确认）。electron-builder 缺 icon 时会用默认 Electron 图标并可能告警，BrowserWindow 缺 icon 也会回退默认。要么补一个 `.ico`，要么暂时去掉引用。
- ⚠️ **缺口2（必查）**：`main.mjs:73` 生产加载 `loadFile(path.join(__dirname, '../dist/index.html'))`；`vite.config.js:7` `base: './'` 用相对路径——这俩配合是对的（相对路径才能在 `file://` 下加载 assets）。但必须实测验证 `dist/index.html` 里 assets 路径确实是相对的、没 404。
- ⚠️ **缺口3（必查）**：`index.html:8` CSP 含 `https://fonts.googleapis.com` / `https://fonts.gstatic.com` / `https://cdn.plyr.io`。字体本地化后这两个 fonts 域名应从 CSP 移除（最小权限）；plyr 的 CDN 若仍在用需保留，否则也清掉。

### 2.6 git 现状（push 相关，已实测）

- 当前分支 **`dev`**（不是 master/main），另有本地 `master`。已有 1 个提交 `62988a7 chore: 接手前 baseline 快照（去敏感后初始状态）`。
  - ⚠️ **与任务交接信息核对**：交接说"线上抽查 `9e6675`"，但实测当前 baseline 是 `62988a7`，**commit 短哈希对不上**。push 前务必跟主人确认：是 baseline 已被重写过、还是 `9e6675` 指的是别的东西。不要盲推。
- git user：`JuryBu` / `1064964702@qq.com`（**qq 邮箱**，非 gmail）。push 前确认这个邮箱是不是主人希望公开的（开源仓库邮箱会暴露）。
- **无 remote**（`git remote -v` 为空），需新增。
- `.gitignore` 已较完善：忽略了 `node_modules/ dist/ release/`、`Sintel/`、`test-download/`、`AnimeStream-Cache/`、`.env*` 等。实测工作区有 `Sintel/Sintel.mp4`（123.3MB）但**已被 ignore、git 未跟踪**，安全；`plans/` 当前未跟踪（`?? plans/`），需决定是否入库。

---

## 三、详细方案（分步骤，可直接照做）

### 步骤 0：动手前的安全快照（必做）

1. 确认当前分支与干净度：`git -C <root> status`。
2. 本 Stage 会动构建/打包，先建工作分支（不在 `dev` 直接搞）：
   ```bash
   git checkout -b stage8-finalize
   ```
3. 记录基线提交哈希 `62988a7`，便于回滚。

### 步骤 1：字体本地化（彻底离线，根除 CDN）

**1.1 下载字体文件到本地**

- 新建目录 `src/assets/fonts/`（或 `public/fonts/`；推荐 `src/assets/fonts/` 让 Vite 做指纹哈希、随 `dist` 打包）。
- 需要的字重（对齐现状 CDN 请求）：
  - Nunito：400 / 500 / 600 / 700
  - M PLUS Rounded 1c：400 / 500 / 700
- 优先 `.woff2`（体积最小、Electron Chromium 完全支持）。获取途径：
  - 从 Google Fonts 下载 ttf 后用 `fonttools`/`woff2` 转 woff2；或
  - 直接用 `@fontsource/nunito` 和 `@fontsource/m-plus-rounded-1c` 这两个 npm 包（它们自带 woff2 + 现成 `@font-face` css，最省事、也最稳）。
  - **推荐 @fontsource 方案**：`npm i @fontsource/nunito @fontsource/m-plus-rounded-1c`，然后在 `src/main.jsx` 顶部 import 需要的字重 css，例如：
    ```js
    import '@fontsource/nunito/400.css'
    import '@fontsource/nunito/500.css'
    import '@fontsource/nunito/600.css'
    import '@fontsource/nunito/700.css'
    import '@fontsource/m-plus-rounded-1c/400.css'
    import '@fontsource/m-plus-rounded-1c/500.css'
    import '@fontsource/m-plus-rounded-1c/700.css'
    ```
    Vite 会把字体文件打进 `dist/assets/`，离线零回退。**这是首选，避免手搓 @font-face 路径错。**

**1.2 若不用 @fontsource，手写本地 `@font-face`（备选）**

- 在 `src/index.css` 顶部（`@tailwind` 之前）加 `@font-face` 块，`src: url('./assets/fonts/Nunito-Regular.woff2') format('woff2')` 等，`font-display: swap`。

**1.3 删除 CDN 引用**

- 删 `index.html:10-14` 的三行 `<link preconnect>` + `<link stylesheet>`（fonts.googleapis / fonts.gstatic）。
- 改 `index.html:8` CSP：移除 `style-src` 里的 `https://fonts.googleapis.com`、移除 `font-src` 里的 `https://fonts.gstatic.com`。`font-src` 收敛为 `'self'`（本地字体走 self）。plyr CDN 视下面步骤决定。
- `src/index.css:18` 和 `tailwind.config.js:22` 的 `font-family` 名字保持 `'Nunito'`、`'M PLUS Rounded 1c'` 不变（@fontsource 注册的 family name 一致），无需动。

**1.4 plyr CDN 顺带核查**

- CSP 里还有 `https://cdn.plyr.io`。查 `src/components/VideoPlayer.jsx` 用的是 `plyr-react`（npm 包，`package.json:33` 有 `plyr-react`）还是 CDN 的 css/js。若是 npm 包，则把 `cdn.plyr.io` 从 CSP（`style-src`/`img-src`/`media-src`/`connect-src` 四处）一并清掉，做到「零外网依赖」；若仍引 CDN，则本 Stage 也应把 plyr css 本地化（同字体逻辑），实现完全离线。

### 步骤 2：清死代码

**2.1 合并 `showInFolder` 重复定义（`src/api/index.js`）**

- 删除 `:141-148` 那一份（较早、被覆盖的那份）。
- 保留 `:299-306` 那份，但把浏览器分支返回值与 Electron 分支语义统一。建议统一签名为 `showInFolder(targetPath)`，浏览器分支返回 `{ success: false, reason: 'browser-unsupported' }`（比裸 `true` 更可判断）。调用方若依赖布尔值需同步核对（搜 `showInFolder(` 的调用点）。

**2.2 处理 `downloadingStatus`（`src/pages/ParsePage.jsx`）**

- **默认方案（清死肉）**：删除 `:25` 的 `useState`，删除 `handleDownload`（`:43-53`）里三处 `setDownloadingStatus`。若 `handleDownload` 仍要保留（FileList 的 onDownload 回调），保留其 `await api.downloadFile(...)` 主体、仅去掉无人读的状态写入。
- **备选方案（接上 UI）**：若前序 Stage 规划过「文件行展示下载/保存状态徽标」，则不要删，而是把 `downloadingStatus[key]` 传进 `<FileList>`（`:203-208`）作为 prop，在文件行渲染「下载中/已完成/失败」小标。
- **决策依据**：先看 `plans/` 里是否已有「保存按钮 / 下载状态」的 Stage 设计（交接提到 saveFile/保存按钮缺失是前序 Stage 的事）。若那部分由别的 Stage 负责，则本 Stage 只管删死肉、不越界实现 UI。

### 步骤 3：设计令牌收敛（单一真相源）

**3.1 统一数值**

- 在 `index.css` 和 `tailwind.config.js` 之间二选一为「源」。推荐**以 `index.css` 的 CSS 变量为唯一来源**，Tailwind 配置改为引用 CSS 变量：
  ```js
  // tailwind.config.js
  colors: {
    primary: {
      pink: 'var(--primary-pink)',
      blue: 'var(--primary-blue)',
      purple: 'var(--primary-purple)',
      lavender: 'var(--primary-lavender)',
    },
    glass: {
      white: 'var(--glass-white)',
      dark: 'var(--glass-dark)',
    },
  },
  ```
  这样以后只改 `:root` 一处，Tailwind 与原生 CSS 同步生效，**彻底根除漂移**。
- 若担心 `var()` 在某些 Tailwind 透明度修饰符（`bg-glass-white/50`）下不工作，则退一步：手动把两边数值改成一致（统一取 0.35 / 0.15 或 0.3 / 0.2，由视觉为准），并在 `index.css` 顶部加注释「⚠️ 改这里要同步 tailwind.config.js」。

**3.2 修 `.glass-dark` 与变量脱节**

- `index.css:74-79` 的 `.glass-dark` 背景写死 `rgba(30,30,50,0.4)`，与 `--glass-dark`(`rgba(0,0,0,0.15)`) 不一致。两种处理：
  - 若 UI 实际用的是 `rgba(30,30,50,0.4)` 这个深蓝紫（Sidebar 的 glass-dark 即用此值，交接里提到 Sidebar 整条 glass-dark），则**把变量 `--glass-dark` 改成 `rgba(30,30,50,0.4)`，让类引用变量**：`.glass-dark { background: var(--glass-dark); }`。
  - 这样变量名才名副其实，且 Sidebar 配色与令牌挂钩。⚠️ 改前确认 Sidebar 视觉（交接说前序 Stage 在调 Sidebar 可读性，本 Stage 别和它打架——若 Sidebar 的 Stage 已重定义了这个值，以那个为准，本步只做「让类引用变量、不再写死」的机械收敛）。

### 步骤 4：补 icon / 修打包配置缺口

**4.1 解决缺失的 `public/icon.ico`**

- 实测 `public/` 目录不存在。两种处理（推荐前者）：
  - **补真 icon**：建 `public/` 目录，放一个 256x256（含多尺寸）的 `icon.ico`（二次元风格小图标，可用项目现有 emoji 主题临时生成）。保留 `package.json:66` 和 `main.mjs:64` 的引用。
  - **暂时摘引用**：若一时没有合适 icon，先把 `package.json:66` 的 `win.icon` 行删掉、`main.mjs:64` 的 `icon` 字段删掉，让 electron-builder 用默认图标先跑通打包，icon 留到后续补（记进小本本）。
- ⚠️ 不能放着「引用了不存在的文件」不管——electron-builder 某些版本会因 icon 路径无效**直接报错中断打包**。

**4.2 校验 `files` 白名单**

- `package.json:60-63` `files: ["dist/**/*", "electron/**/*"]`。确认 `electron/preload.cjs`、`streamServer.mjs`、`torrentManager.mjs` 都在 `electron/` 下会被打进去（实测它们都在）。`server/mockApi.mjs` 是调试后端，**不应**进生产包——确认 `files` 没把 `server/` 带上（现状没带，正确）。

### 步骤 5：生产构建 + 验证 loadFile

1. `npm run build` → 生成 `dist/`。
2. 检查 `dist/index.html`：assets 引用应是相对路径（`./assets/xxx.js`），因 `vite.config.js:7` `base:'./'`。
3. **不开 vite dev server**，直接以生产模式跑 Electron 验证 `loadFile`：
   - 临时设 `NODE_ENV=production` 或确保 `app.isPackaged` 逻辑走到 `main.mjs:73` 的 `loadFile` 分支。
   - `main.mjs:69` 判断是 `process.env.NODE_ENV === 'development' || !app.isPackaged`——未打包时即使 build 了也会走 dev 分支去连 5173。所以**真验证 loadFile 要在打出的安装包里跑**，或临时改判断验证。
4. 打开 DevTools（Ctrl+Shift+I）看 Console：不应有字体 404、assets 404、CSP 违规。

### 步骤 6：electron-builder 打 Windows 安装包

1. `npm run dist`（= `vite build && electron-builder`）。
2. 产物在 `release/`（`package.json:58`），NSIS `.exe` 安装器。
3. 安装包体积核查：webtorrent + electron 通常较大（百 MB 级正常），但若异常膨胀检查是否误打了缓存/测试视频。
4. 安装到本机 → 桌面快捷方式 → 启动 → 走端到端回归（步骤 7）。
5. ⚠️ 首次 `electron-builder` 会联网下载对应版本的 electron 二进制和 winCodeSign，**第一次较慢**，开后台跑别卡死。

### 步骤 7：端到端回归（在打包后的生产版上）

按本工具「解析→预览→保存」灵魂主线逐项过：

1. 解析：贴一个真实磁链 → 出种子卡片 + 文件列表（验证 Stage1 抽的 torrentConfig 公共 tracker 生效、能连上 peer）。
2. 软失败检查：贴一个不存在/超时的磁链 → 应出**错误提示**而非空卡片（验证 `useParse.jsx:49` 那条软失败隐患是否已在前序 Stage 修掉；若打包版仍渲染空卡片，记小本本回头修 `if (result && result.success)`）。
3. 在线预览：点视频文件 → VideoPlayer 弹出 → 能拖进度条（验证 Range 请求，含 MP4 `bytes=-N` 后缀 Range）。
4. 保存：点保存 → 文件落到下载目录、多文件种子路径不错位。
5. 取消解析：解析中点「中止」按钮 → 真能停（Electron 端 CANCEL_PENDING 是否已补，前序 Stage 的事，本步只回归）。
6. 历史 / 存储 / 设置 / 壁纸四页：各开一遍，无白屏、无报错。
7. 字体：肉眼确认圆润字体在位（最直接：断网重启 app 再看）。

### 步骤 8：加 remote + push（安全上线，最后做）

**8.1 push 前线上抽查（交接强调，逐条做）**

1. **敏感信息**：`git -C <root> log -p | grep -iE "qq.com|gmail|C:\\\\Users|Stardust|密码|token|magnet:"` 抽查历史提交是否夹带本机绝对路径、私密磁链、密钥。baseline `62988a7` 号称「去敏感后初始状态」，但仍要亲自抽一遍。
2. **大文件**：确认 `Sintel/`（123MB）、`test-download/`、`AnimeStream-Cache/`、`node_modules/`、`dist/`、`release/` 均被 `.gitignore` 命中且未被 `git ls-files` 跟踪（实测 Sintel 未跟踪，OK）。`git ls-files | xargs ls -la` 抽查无 >50MB 文件，避免触发 GitHub 100MB 硬上限。
3. **邮箱**：确认 commit author 邮箱 `1064964702@qq.com` 是主人愿意公开的；若不愿意，push 前用 `git config user.email` 改成噪音邮箱或 GitHub noreply 邮箱，并视情况 rebase 改写历史 author。
4. **commit 哈希核对**：交接说抽查 `9e6675`，实测 baseline 是 `62988a7`，**对不上必须先问主人**，不要盲推一个哈希对不上的历史。
5. `plans/` 是否入库：本目录是项目规划文档，决定要不要随仓库公开（自用项目可入库；若含私密讨论则加进 `.gitignore`）。

**8.2 加 remote 并推送**

```bash
git -C <root> remote add origin <主人提供的仓库URL>
git -C <root> push -u origin <分支>
```
- ⚠️ 分支策略：当前在 `dev`/`stage8-finalize`，主分支按惯例是 `main`。push 目标分支、是否合并到 main、要不要 PR，**这几个要主人拍板**（涉及 `.git` 远端操作，属高风险，先说明再动手）。
- ⚠️ remote URL、是否用 HTTPS/SSH、仓库公开还是私有，必须主人提供，不擅自创建。

---

## 四、为未来留的扩展口（呼应「扩展性之上·为未来留设计」）

1. **字体本地化 = 完全离线化的第一块砖**：字体本地化后，顺势把 plyr css/js、任何剩余 CDN 资源全部本地化，最终实现「断网也能 100% 运行」。CSP 收敛到只剩 `'self' + localhost(流媒体) + file:/blob:`，既是安全最小权限，也是离线能力的护城河。后续若引入新前端库，约定「一律走 npm 本地打包，禁止再加 CDN」。
2. **设计令牌单源（CSS 变量为真相源）**：把 Tailwind 配置改为引用 `var(--xxx)` 后，未来做「主题切换 / 暗色模式 / 多套配色皮肤」时，只需切换 `:root` 上的一组变量（甚至 `data-theme` 属性切换），全站 CSS + Tailwind 同步换肤，零散改。这是为「换肤/主题系统」这个未来功能预埋的地基。
3. **打包配置参数化**：`package.json` build 配置目前写死 win/nsis。未来要出 mac/linux 版或便携版（`pack --dir`）时，配置结构已就位，只需补 `mac`/`linux` target。icon 补齐后也为「自定义品牌图标 / 安装器美化」留口。
4. **死代码清理是「可维护性」的复利**：`showInFolder` 统一签名、`downloadingStatus` 要么删要么接 UI——清完后代码读起来「所见即所用」，未来接手者（包括未来的自己/子代理）不会被半成品误导。这正是「解决根本而不是表面」。
5. **生产模式判断口子**：`main.mjs:69` 的 `NODE_ENV/isPackaged` 判断，未来可扩展成「staging / beta 通道」多环境加载，本 Stage 验证它工作正常即为未来多环境留路。

---

## 五、边界情况与风险（容易踩的坑 + 必须实测的点）

1. **`public/icon.ico` 缺失会让 electron-builder 直接报错**（已实测目录不存在）。这是本 Stage 最可能第一脚就踩雷的点——务必先补 icon 或先摘引用，再跑 `npm run dist`。
2. **@fontsource 字重要按现状对齐**：CDN 现请求 Nunito 400/500/600/700 + M PLUS 400/500/700。漏 import 某个字重，对应 `font-weight` 会回退临近字重，标题加粗可能变样。import 时逐个核对。
3. **CSP 改错全站白屏**：`index.html:8` CSP 是一长串，删 fonts 域名时只删该删的，别误删 `media-src http://localhost:*`（流媒体 9999 端口靠它）或 `connect-src`。改完务必在 DevTools Console 看有无 CSP 违规红字。
4. **`main.mjs:69` 未打包时不走 loadFile 分支**：直接 `electron .` 即使 build 过也会去连 5173。**真正验证生产 loadFile 必须在打出的安装包里跑，或临时改判断**，否则「验证了个寂寞」。
5. **`base:'./'` 与 loadFile 的相对路径耦合**：若有人为别的目的把 `vite.config.js:7` 改成 `base:'/'`，打包后 `file://` 下 assets 会 404 全白。本 Stage 别动它，并在回归时确认。
6. **Tailwind `var()` 颜色 + 透明度修饰符兼容性**：若步骤3.1 选了 `colors.glass.white: 'var(--glass-white)'`，注意 `bg-glass-white/50` 这类带斜杠透明度的写法对 `var()` 颜色不一定生效（Tailwind 需要颜色是可被 `<alpha-value>` 占位的格式）。若全站没用斜杠透明度修饰则无碍；用了就退回「手动同步数值」方案。
7. **push 高风险（动 .git 远端）**：commit 哈希对不上（`62988a7` vs 交接的 `9e6675`）、qq 邮箱公开、分支策略——这三件**push 前必须问主人拍板**，不可自动决定。改写历史 author（如换邮箱）属不可逆，更要先确认。
8. **electron-builder 首次联网下载**：第一次打包会下 electron 预编译包 + winCodeSign，慢且可能被墙。开后台跑、给足超时，别误判成卡死。
9. **安装包体积异常**：若 `release/` 的 exe 异常大，排查是否 `dist/` 里混进了字体的全字重未压缩版、或 `files` 误带了缓存。
10. **`downloadingStatus` 删除影响面**：删前确认 `handleDownload` 是否被 `FileList` 的 `onDownload`（`:206`）真实调用、删 state 后 `handleDownload` 仍能正常触发下载（只是没了状态反馈）。

---

## 六、验收标准（含用 web-fetcher / desktop 工具调 Electron 的具体验证步骤）

### 6.1 自动化/命令行验收

- [ ] `npm run build` 退出码 0，`dist/index.html` 存在且 assets 为相对路径（`./assets/...`）。
- [ ] `dist/` 下能找到本地字体文件（woff2），证明字体已打进包、不依赖外网。
- [ ] `grep -i "fonts.googleapis\|fonts.gstatic" index.html` 无结果（CDN 字体引用已清干净）。
- [ ] `npm run dist` 退出码 0，`release/` 下生成 NSIS `.exe` 安装器。
- [ ] `git ls-files` 列表中无 `dist/ release/ node_modules/ Sintel/ test-download/`，无 >50MB 文件。

### 6.2 用 web-fetcher desktop 工具实测打包后 Electron（核心验收）

> 不能只看代码就交付——必须启动真实 app 截图核验。按交接的 desktop_* 流程：

1. **启动安装后的 exe**：`desktop_launch` 启动 `release/` 安装后的 `AnimeStream-Magnet.exe`（或 `npm run pack` 的免安装版 exe）。
2. **连 CDP**：`desktop_connect_cdp` 连上窗口；`desktop_list_windows` 确认主窗口已注册。
3. **截图首屏核验字体**：`desktop_screenshot` 截解析页 → 肉眼确认标题/正文是圆润 Nunito/M PLUS 字体，不是系统默认黑体。**断网后重启再截一次**，确认离线不回退（这是字体本地化的关键验收）。
4. **DevTools Console 无红字**：通过 `desktop_inspect` 或截 Console，确认无字体 404 / assets 404 / CSP 违规。
5. **走解析主线**：`desktop_interact` 在磁链输入框贴一个真实磁链 → 点解析 → 截图确认出种子卡片+文件列表。
6. **预览**：点一个视频文件 → 截图确认 VideoPlayer 弹出且能播（拖进度条验证 Range）。
7. **软失败**：贴一个无效/超时磁链 → 截图确认出错误提示（红条）而非空卡片。
8. **四个子页**：历史/存储/设置/壁纸各 `desktop_interact` 切过去 + `desktop_screenshot`，无白屏无报错。
9. **设计令牌一致性**：截 Sidebar（glass-dark 区）+ 内容区（glass）→ 肉眼确认毛玻璃透明度统一、文字可读（呼应令牌收敛）。
10. 收尾：`desktop_close` 关闭。

### 6.3 push 验收

- [ ] 敏感信息抽查无命中（本机绝对路径 / 私密磁链 / 密钥 / 非预期邮箱）。
- [ ] commit 哈希 `62988a7` vs `9e6675` 的疑点已向主人确认。
- [ ] remote URL、分支策略、邮箱公开与否，均经主人拍板。
- [ ] `git push` 成功，GitHub 网页端打开仓库抽查：无大文件警告、文件结构正确、README 正常渲染。

---

## 七、涉及文件清单（改动 / 新增）

### 改动

| 文件 | 改动内容 | 行号锚点 |
|---|---|---|
| `index.html` | 删 CDN 字体 link（`:10-14`）；CSP 移除 fonts.googleapis/gstatic（必要时一并清 cdn.plyr.io）（`:8`） | 8, 10-14 |
| `src/main.jsx` | （若用 @fontsource）顶部 import 各字重 css | 文件头部 |
| `src/index.css` | （备选）顶部加本地 `@font-face`；统一/修正设计令牌变量；`.glass-dark` 改为引用 `var(--glass-dark)` | 18, 32-34, 74-79 |
| `tailwind.config.js` | `colors.primary`/`colors.glass` 改为引用 `var(--xxx)` 或同步数值 | 9-20 |
| `src/api/index.js` | 删除重复的 `showInFolder`（`:141-148`），保留并统一 `:299-306` 那份的返回值 | 141-148, 299-306 |
| `src/pages/ParsePage.jsx` | 删除 `downloadingStatus` state 与三处 set（或接上 FileList UI） | 25, 45, 48, 51, 203-208 |
| `package.json` | 修 `win.icon`：补真 icon 或暂摘引用 | 66 |
| `electron/main.mjs` | 修 `icon` 字段：与 `package.json` 一致（补或摘） | 64 |
| `.gitignore` | 视需要补充（如决定不入库 `plans/` 则加一行） | — |

### 新增

| 文件/目录 | 用途 |
|---|---|
| `src/assets/fonts/*.woff2`（或 @fontsource 依赖） | 本地字体文件，离线零回退 |
| `public/icon.ico`（若选「补真 icon」方案） | 应用图标，供 BrowserWindow 与 electron-builder 使用 |
| `release/AnimeStream-Magnet Setup x.x.x.exe`（构建产物，**不入库**） | NSIS 安装包 |
| `dist/`（构建产物，**不入库**） | Vite 生产产物 |

### 不应入库（确认 `.gitignore` 已覆盖）

`node_modules/`、`dist/`、`release/`、`Sintel/`（123MB 测试视频）、`test-download/`、`AnimeStream-Cache/`、`.env*`。

---

## 八、给主人拍板的事项（动手前需确认）

> 这些是「不问就没法往下走」的真决策，不是兜揽：

1. **commit 哈希疑点**：交接说线上抽查 `9e6675`，实测 baseline 是 `62988a7`，对不上——是被重写过还是另有所指？
2. **远端仓库**：remote URL 是什么？公开还是私有？HTTPS 还是 SSH？
3. **作者邮箱**：当前 `1064964702@qq.com` 是否愿意公开？要不要换 GitHub noreply 邮箱（涉及改写历史）？
4. **分支与合并**：push 到哪个分支？要不要合进 `main`？走 PR 还是直接推？
5. **icon**：是给我一个现成 `.ico`，还是先摘引用、icon 留后续？
6. **`plans/` 是否入库**：项目规划文档随仓库公开，还是加进 `.gitignore` 留本地？
7. **`downloadingStatus`**：删死肉，还是前序 Stage 已规划要接「下载状态 UI」（决定删 vs 接）？
