# AnimeStream-Magnet · Plan 总索引

> 二次元风格磁链「解析 + 边下边播 + 保存」三合一自用桌面工具（Electron + React + WebTorrent）。
> 2026-02 用反重力 Claude 4.6 Opus 做的半成品（原始设计对话已被清除，不可考），2026-06-27 接手续做。
> 本目录是所有 Plan / Task 的总索引，进项目先看这里。

---

## 🎯 一句话目标

把这个「差临门一脚」的半成品救活，并按「可扩展、为未来留设计」的标准升级成**能日常用的成品**——核心是先根治「很多磁链解析失败」，再补齐保存/取消/边下边播体验，最后美化界面并打包。

## 📌 当前进度速览

- ✅ **现状摸底 + 根因诊断 + 设计意图复原**（详见 [Plan_1/Plan_1.md](Plan_1/Plan_1.md)）
- ✅ **去敏感审核**：成人测试磁链已换 Sintel；敏感物（node_modules / Sintel.mp4 / test-download / *.log）已 gitignore
- ✅ **已上线**：public 远端 `github.com/JuryBu/AnimeStream-Magnet`（**单 `main` 分支**，Stage 0-10 全部 push）
- ✅ **Stage 9**（2026-06-27 第二轮反馈）：解析双赛道竞速(P2P + .torrent 缓存兜底) + 输入框图标/配色修复 + 根目录整洁，真机验证通过（见 [Task_1.md](Plan_1/Task_1.md)）
- ✅ **Stage 10**（WSF 接力 CC 对话 `ce6a557f` 轮次30，API 400 中断）：启动脚本收尾 + tracker 换血(补 HTTPS 连源，真机连源 8 peers) + 死种播放诚实提示(NO_SOURCE 真机 8.4s) + 弱种快速失败（commit `17c78bc`+`1b2c15f`，**已 push main**，去敏感审查通过）

- 🌿 **分支策略**：统一为单 `main`（2026-06-28 删除 `dev`/`master`，三者内容已全在 main、删除零丢失；远端仅 `origin/main`）。**之后只用 main 一个分支**，不再开 dev/工作分支。

## 🗺️ Stage 速览（后端 ↔ 前端**交错推进**，每轮都有看得见的成果）

| Stage | 方向 | 一句话 | 细化文档 |
|---|---|---|---|
| 1 | 后端 | 磁链解析可靠性内核（抽共享 torrent 配置模块，根治参数漂移）| `Plan_1/Plan_1_stage1_解析可靠性.md` |
| 2 | 前端 | 透明主题标题栏 + 侧边栏可读性 + 内容蒙版 + 流畅度 | `Plan_1/Plan_1_stage2_主题可读性.md` |
| 3 | 后端 | 并发解析 + 真·可中止（pendingMagnets 移植进 Electron）| `Plan_1/Plan_1_stage3_并发与取消.md` |
| 4 | 全栈 | 临时下载 / 永久保存 二分打通 | `Plan_1/Plan_1_stage4_保存.md` |
| 5 | 后端 | 边下边播就绪探测（少转圈、缓冲 vs 失败可区分）| `Plan_1/Plan_1_stage5_流媒体.md` |
| 6 | 前端 | 主题跟壁纸自适应（设置开关）+ 种子健康度显示 | `Plan_1/Plan_1_stage6_主题自适应.md` |
| 7 | 增强 | 历史一键重解析 + 收藏夹 + 下载队列 | `Plan_1/Plan_1_stage7_增强.md` |
| 8 | 收尾 | 字体本地化 + 生产打包 + push | `Plan_1/Plan_1_stage8_收尾.md` |
| 9 | 全栈 | 解析双赛道竞速(P2P + .torrent 缓存兜底) + 输入框图标/配色修复 + 根目录整洁 | `Plan_1/Plan_1_stage9_解析增强与体验修复.md` |
| 10 | 全栈 | 启动脚本收尾 + tracker 换血(补 HTTPS 连源) + 死种播放诚实提示（接力 CC 轮次30）| `Plan_1/Plan_1_stage10_启动与连源体验.md` |

## 🧭 全局决策准则（用户定，自主决策时最高纲领）

> **扩展性之上 · 为未来留设计 · 能优化体验的都做 · 解决根本而不是表面 · 不怕麻烦**

## 🧠 记忆与协作

- 关键背景已写入 **memory-store**（workspace = 本项目路径），5 条：项目总览 / 解析失败根因 / 完成度与bug / 决策路线图 / 去敏感与git。跨窗口可恢复。
- 调试方式：**web-fetcher 截图调 Electron**（desktop_launch → connect_cdp → screenshot/inspect/interact），不脑补效果。
- 用户授权**自主推进**：能用子代理/workflow 自行拆解执行，仅在「必须由用户拍板」的岔路才打断。
