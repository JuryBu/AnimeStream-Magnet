# Plan_1 · AnimeStream-Magnet 恢复与增强 · 总纲

> 本文件是 Plan_1 的总纲领：项目概述 / 架构现状 / 根因 / 完成度 / 阶段划分 / 项目结构 / 技术选型 / 决策记录。
> 每个 Stage 的细化见同目录 `Plan_1_stageN_xxx.md`；执行清单见 `Task_1.md`。

---

## 一、项目概述

### 1.1 是什么
Electron + React(Vite) + WebTorrent 的二次元风格桌面应用，**主人自用**，非对外产品。

### 1.2 设计意图（灵魂）——从代码反推复原
把三件事捏成一个 App：**解析磁链 → 在线边下边播预览 → 看中了再保存本地**。
核心理念是 **「观看优先于下载」**：普通下载器要先下完才能看，这个工具是粘进磁链先抓文件列表、点开就边下边播瞄一眼「是不是我要的」，是了再存、不是就删。这是它区别于普通下载器的灵魂。
外观套一层日系清新皮：樱花粉 / 天蓝 / 淡紫 + 毛玻璃 + 浮动星星粒子 + framer-motion 动画 + 可自定义壁纸轮播。
**强自用属性证据**：`webSecurity:false` + CSP `unsafe-inline`（只有自己用才敢这么松）；`test-download/` 里是成人/PT 资源（真实用途即抓这类磁链先在线预览）；二次元皮 + 颜文字风命名纯个人审美。

### 1.3 现状定性
**「差临门一脚」的半成品**，不是概念空壳：主链路（加磁链解析 → 注册 → 本地流地址 → 分段播放）端到端是通的，卡点集中在「解析配置没回灌 Electron + 几个低成本 bug」。救活性价比很高。

---

## 二、架构现状（理解全局的关键）

三层 + **双后端并行**：

```
前端（React + Vite，:5173）—— 5 标签页(解析/下载/历史/存储/设置)
  └─ src/api/index.js 适配层（isElectron() 检测 window.electronAPI 切换）
       ├─ 后端A【生产】Electron：main.mjs(≈30 IPC) + torrentManager.mjs + streamServer.mjs(流媒体 127.0.0.1:9999)
       │     └─ StartApp.bat / npm run dev 日常启动的就是这套
       └─ 后端B【调试】server/mockApi.mjs（Express :3001）—— npm run dev:web
```

**致命反差**：生产实际跑的 A，解析能力反而比调试用的 B 弱（B 配了 tracker、禁了 uTP，A 啥都没有）。两套互不引用、参数各写各的（超时 60 vs 30s、skipVerify true vs false），是参数漂移的根源。

**架构决策**：以 **Electron(A) 为唯一标准**。但**不简单复制粘贴配置**——Stage 1 抽出一份**共享 WebTorrent 配置/核心模块**，让 A 和 B 都引用同一份（B 留作调试，但复用同一内核），从根上消除漂移。这符合「解决根本 + 为未来留设计」。

---

## 三、磁链解析失败根因（头号痛点，已逐行核实）

> 「很多磁链解析失败 / 不完全」的真相：**日常启动的 Electron 引擎是没修过的旧版，修对的配置全在只给调试用的 mock 里，从没回灌。**

| # | 根因 | 可能性 | 证据 | 修复方向 |
|---|---|---|---|---|
| 1 | Electron `client.add` 没追加任何公共 tracker | 高 | `torrentManager.mjs:65` 只传 `{path,skipVerify}`，无 `announce`；对照 `mockApi.mjs:144` 配了 10 个 | 把公共 tracker（重点 7 个 udp，wss 在 Node 无效）注入 announce |
| 2 | 没禁 uTP + 没显式配 DHT，Windows 下 uTP 已知会崩，且被 `uncaughtException` 静默吞 | 高 | `torrentManager.mjs:21` 裸 `new WebTorrent()`；对照 `mockApi.mjs:51` 显式 `{utp:false,dht:true}` | `new WebTorrent({dht:true,utp:false})` |
| 3 | 60s 硬超时一刀切，不重试/不分级 | 高 | `torrentManager.mjs:71-75` | 分级：metadata 阶段 90-120s；超时前按 `numPeers` 区分「找不到做种者」vs「连接慢」给不同提示 |
| 4 | 前端「空卡片」bug：软失败 `{success:false}` 被当成功渲染空卡片且不弹错误 | 中 | `useParse.jsx:49` 只判 `if(result)` | 改 `if(result && result.success)`，失败走错误条 |
| 5 | 取消解析是死的 / 解析成功≠能播 | 中 | preload 无 CANCEL_PENDING；streamServer 无就绪探测 | Stage 3 / Stage 5 处理 |

---

## 四、完成度地图

| 功能 | 状态 | 备注 |
|---|---|---|
| 磁链解析 | 🟡 半成品 | 头号痛点，见第三节 |
| 边下边播 | 🟡 半成品 | Range 流实现正确但无就绪探测，易转圈（Stage 5）|
| 按需下载 | 🟢 完整可用 | select→下载→每秒轮询进度，暂停/恢复/删除全通 |
| **保存到本地** | 🔴 基本断 | ①前端无保存按钮 ②`saveFile` srcPath 对多文件种子路径错位（Stage 4）|
| 解析历史 | 🟢 完整可用 | 增删查 + 保留条数 |
| 壁纸系统 | 🟢 完整可用 | 全项目最完整 |
| 存储管理 | 🟢 完整可用 | 算目录大小/清缓存/删文件/开文件夹 |
| 外部播放器降级 | 🟢 完整可用 | MKV/H.265 → VLC/PotPlayer |
| 设置/下载路径 | 🟡 半成品 | 拖拽上传壁纸是假的 |
| **取消解析** | 🔴 桌面端假按钮 | preload/main 无 CANCEL_PENDING（Stage 3）|
| 解析失败提示 | 🔴 有 bug | 空卡片（Stage 1 顺手修）|
| 生产打包 | 🟡 未走通 | dist 未构建（Stage 8）|

---

## 五、阶段划分（8 Stage，后端↔前端交错）

| Stage | 方向 | 目标 | 细化 |
|---|---|---|---|
| 1 | 后端 | 解析可靠性内核 + 抽共享配置模块 | `Plan_1_stage1_解析可靠性.md` |
| 2 | 前端 | 透明标题栏 + 侧边栏可读性 + 内容蒙版 + 流畅度 | `Plan_1_stage2_主题可读性.md` |
| 3 | 后端 | 并发解析 + 真·取消（pendingMagnets 移植）| `Plan_1_stage3_并发与取消.md` |
| 4 | 全栈 | 临时/永久保存打通 | `Plan_1_stage4_保存.md` |
| 5 | 后端 | 边下边播就绪探测 | `Plan_1_stage5_流媒体.md` |
| 6 | 前端 | 主题自适应开关 + 种子健康度 | `Plan_1_stage6_主题自适应.md` |
| 7 | 增强 | 历史一键重解析 + 收藏夹 + 下载队列 | `Plan_1_stage7_增强.md` |
| 8 | 收尾 | 字体本地化 + 打包 + push | `Plan_1_stage8_收尾.md` |

> 交错的用意：每完成一轮都有「看得见的成果」（解析能成了 → 界面顺眼了 → 能并发了 → 能存了 …），而非闷头堆后端。

---

## 六、项目结构（现有 + 计划新增）

```
electron/
  main.mjs              主进程（开窗 + IPC + 启服务）
  preload.cjs           contextBridge 白名单 API
  torrentManager.mjs    WebTorrent 引擎（Electron）
  streamServer.mjs      本地流媒体服务（:9999）
  torrentConfig.mjs     ★Stage1 新增：共享 tracker 列表 + WebTorrent 选项 + 超时策略
server/
  mockApi.mjs           调试后端（:3001，改为复用 torrentConfig）
src/
  api/index.js          前后端适配层
  components/  Background/Sidebar/FileList/ProgressBar/VideoPlayer
               + ★Stage2 新增 TitleBar.jsx（自绘标题栏）
  hooks/       useParse/useTorrent/useHistory/useWallpaper
  pages/       Parse/Download/History/Storage/Settings
plans/         本规划体系
```

---

## 七、技术选型

沿用现有栈，**不轻易引入重依赖**（自用工具，保持轻量）：React18 / Vite5 / TailwindCSS3 / framer-motion / plyr-react / electron-store / webtorrent ^2.x / electron 28。
新增按需：标题栏窗口控制走 Electron 原生 IPC（不引库）；主题取色可用轻量算法（canvas 采样壁纸主色，不引色彩库）。

---

## 八、决策记录

- **架构**：electron 为唯一标准；Stage 1 抽共享 `torrentConfig` 模块根除参数漂移；mock 留作调试但复用内核。
- **推进**：后端↔前端交错，8 Stage。
- **结构**：plans/ 新文件夹结构（本目录）。
- **去敏感**：两测试脚本的成人磁链（btih `9e667545…`）已换真 Sintel（`08ada5a7…`）；`test-download/`(成人)/`Sintel/`(124M)/`*.log`(含用户名)/`node_modules` 已 gitignore；`user.email=…@qq.com` 是 GitHub 绑定邮箱、用户认可不改；`user.name=JuryBu`。
- **git**：**统一单 `main` 分支**（2026-06-28 起；早期 baseline `62988a7`@`master` + 工作分支 `dev` 已删，内容全在 main、零丢失）；远端 `origin/main`（`github.com/JuryBu/AnimeStream-Magnet`）。之后只用 main。
- **调试**：web-fetcher 调 Electron。

## 九、全局设计原则（贯穿所有 Stage）

> **扩展性之上 · 为未来留设计 · 能优化体验的都做 · 解决根本而不是表面 · 不怕麻烦**

落到实处即：能抽模块就抽（如 torrentConfig）、能加配置项就给未来留口子、体验细节（loading/错误反馈/可读性）一并做掉、修 bug 修到根（如保存路径要实测 WebTorrent v2 真实落盘而非猜）、不图省事走捷径。
