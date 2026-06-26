# AnimeStream-Magnet

✨ 二次元风格磁力链接流媒体播放器

一个基于 Electron + React + WebTorrent 的桌面应用，支持磁力链接边下边播。

## ✨ 特性

- 🔗 **磁力链接解析** - 输入 magnet 链接即可解析文件列表
- 🎬 **边下边播** - 视频文件支持流式播放，无需等待下载完成
- 🎨 **二次元 UI** - 清新的毛玻璃界面设计，自定义壁纸
- 🖼️ **多壁纸轮播** - 支持顺序/随机轮播模式
- 📥 **下载管理** - 实时显示进度、速度和做种数
- 📜 **历史记录** - 自动保存解析历史，支持内存管理
- 🎮 **系统播放器** - H.265 等特殊编码支持外部播放器打开

## 🚀 快速开始

### 方式一：一键启动（推荐）

双击运行 `StartApp.bat`，脚本会自动：
1. 检查 Node.js 环境
2. 安装项目依赖
3. 启动应用

### 方式二：手动启动

```bash
# 安装依赖
npm install

# 开发模式启动
npm run dev

# 构建生产版本
npm run dist
```

## 📋 系统要求

- Windows 10/11
- Node.js 18+ (推荐 LTS 版本)
- npm 9+

## 🛠️ 技术栈

- **Electron** - 桌面应用框架
- **React 18** - UI 框架
- **WebTorrent** - P2P 下载引擎
- **Plyr** - 视频播放器
- **TailwindCSS** - 样式框架
- **Framer Motion** - 动画库
- **electron-store** - 数据持久化

## 📁 项目结构

```
AnimeStream-Magnet/
├── electron/           # Electron 主进程
│   ├── main.js        # 主进程入口
│   ├── preload.js     # 预加载脚本
│   ├── torrentManager.js  # WebTorrent 管理器
│   └── streamServer.js    # 流媒体服务器
├── src/               # React 渲染进程
│   ├── components/    # UI 组件
│   ├── pages/         # 页面组件
│   ├── hooks/         # React Hooks
│   └── index.css      # 全局样式
├── package.json
├── vite.config.js
└── StartApp.bat       # 启动脚本
```

## 🎨 界面预览

- 左侧：导航侧边栏（解析/下载/历史/设置）
- 右侧：主内容区
- 背景：支持自定义二次元壁纸

## ⚠️ 注意事项

1. **视频编码兼容性**：MKV (H.265) 等格式可能无法在浏览器中直接播放，请使用"在系统播放器中打开"功能
2. **网络要求**：首次启动需要联网下载依赖
3. **安全设置**：应用已配置 `webSecurity: false` 以支持本地流媒体

## 📄 许可证

MIT License
