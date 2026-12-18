# Transdict

跨平台桌面词典、多引擎翻译与截图 OCR 工具，基于 **Wails v3 + Go + React/TypeScript** 构建，支持 **macOS / Windows / Linux**。

*A fast, native-feel cross-platform desktop dictionary, multi-engine translator, and live-selection screenshot OCR tool built with Wails v3, Go, and React.*

---

## 核心特性 / Features

- **多引擎并行查词与流式翻译**：同时聚合本地词典、传统机器翻译与大语言模型（SSE 流式输出、Markdown 渲染、自定义润色/总结指令）。
- **划词翻译与悬浮查询图标**：macOS 通过辅助功能（Accessibility）、Windows 通过 UI Automation 读取选中文本，支持应用禁止名单与自动弹出。
- **实时框选截图翻译 & 独立 OCR 窗口**：macOS 与 Windows 均采用透明实时覆盖层直接框选屏幕，低延迟取图并支持多引擎 OCR 识别与翻译。
- **离线词典与发音**：支持 macOS 系统词典、本地 MDX/MDD 词典文件，以及多平台 TTS 朗读与音标发音。
- **生词本、历史记录与 Anki 联动**：内置历史查询与收藏管理，支持一键同步至 AnkiConnect 制卡。
- **应用内自动更新**：自动检查 GitHub Releases，校验 SHA-256 摘要并在 macOS / Windows 上完成无感覆盖升级。
- **轻量常驻与系统集成**：全局快捷键、菜单栏/系统托盘驻留、系统代理兼容、开机自启与 `transdict://` URL Scheme。

---

## 支持的服务 / Supported Providers

| 类别 | 内置服务 |
| :--- | :--- |
| **词典 (Dictionary)** | Apple 系统词典（macOS）、本地 MDX 词典、有道词典、金山词霸（iCIBA） |
| **机器翻译 (Translate)** | Google、Bing、有道、百度、腾讯交互翻译、阿里翻译、火山翻译、彩云小译、小牛翻译（NiuTrans）、DeepL、豆包、Apple 离线翻译（macOS 26+） |
| **AI / 大模型 (LLM)** | OpenAI（及兼容接口）、Claude、Gemini、Ollama（本地模型）、本地 CLI 工具 |
| **文字识别 (OCR)** | Apple Vision（macOS）、Windows 系统 OCR（Windows）、有道 OCR / 网页 OCR、百度 OCR、腾讯 OCR、火山 OCR、Vision LLM |
| **语音朗读 (TTS)** | Apple 系统语音（macOS）、Google、Bing、有道、百度 |

---

## 安装 / Installation

前往 [GitHub Releases](https://github.com/madbananana/transdict/releases) 下载对应平台的安装包，所有发布均附带 `SHA256SUMS.txt` 校验文件：

| 平台 | 架构 | 安装包 | 说明 |
| :--- | :--- | :--- | :--- |
| **macOS** | Universal (ARM64 + x86_64) | `transdict.dmg` | 需 macOS 12+；打开镜像将 `Transdict.app` 拖入 Applications。`苹果翻译` 需 macOS 26+。 |
| **Windows** | AMD64 (x64) | `transdict-amd64-installer.exe` | 需 Windows 10+；NSIS 安装程序，缺失 WebView2 时自动引导安装。 |
| **Linux** | AMD64 (x64) | `transdict-x86_64.AppImage` / `transdict.deb` | 需 GTK4 + WebKitGTK 6.0（Ubuntu 24.04+ / Debian 13+）。 |

> **macOS 首次启动与权限提示**：未携带 Apple Developer ID 签名的构建在首次打开时，需在「系统设置 → 隐私与安全性」中点击允许运行；使用截图翻译与划词查询时，按应用内「权限」页引导授予「屏幕录制」与「辅助功能」权限。

---

## 本地开发 / Development

环境要求：**Go 1.26+**、**Node.js 24+**、**Wails v3 CLI (`v3.0.0`)**。

```bash
# 安装 Wails v3 CLI
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0

# 启动热重载开发模式
wails3 dev

# 运行全量本地校验（前端测试 + 构建 + Go vet + race 测试）
wails3 task verify

# 构建并打包当前平台
wails3 task package APP_VERSION=0.1.16

# 仅在 macOS 本机生成通用安装包（不消耗任何 GitHub Actions 额度）
wails3 task release:local:darwin APP_VERSION=0.1.16
```

详细的构建配置、自动更新产物命名约束与发布流程见 [docs/development.md](docs/development.md)。

---

## 零浪费 GitHub Actions 发布机制

为避免占用 GitHub Actions 构建分钟与存储配额：

1. **日常 `git push` 到 `main` 不触发任何 GitHub Actions**（`ci.yml` 仅在 `pull_request` 和手动 `workflow_dispatch` 时运行）。
2. **仅推送 `v*` 标签才触发多平台发布**（`.github/workflows/release.yml`），且所有昂贵的 macOS / Windows 构建均由廉价 Linux `verify` 任务前置门禁，测试失败不会启动构建机。
3. **所有临时构建产物仅保留 1 天（`retention-days: 1`）**，并在 GitHub Release 发布成功后**立即自动删除本次运行的全部临时 Artifact 及一次性 Tag Cache**，保持仓库 Actions 存储占用为 `0 B`。

发布新版本（推荐使用 annotated tag，tag 注释会直接作为应用内更新窗口显示的更新日志）：

```bash
git tag -a v0.2.0 -m "版本更新说明..."
git push origin v0.2.0
```

---

## 目录结构 / Project Structure

```text
transdict/
├── main.go                     # 入口与静态资源嵌入
├── internal/                   # Go 后端核心包（dict/translate/ocr/tts/query/gui/capture/selection/update/...）
├── frontend/                   # React + TypeScript + Vite 前端与 Wails v3 生成绑定
├── build/                      # 跨平台图标、plist/NSIS/nfpm 打包配置与版本写入脚本
├── .github/workflows/          # 零浪费 CI（PR/手动）与多平台 Release 工作流
├── docs/development.md         # 开发、打包与发布指南
├── CHANGELOG.md                # 版本变更记录
└── Taskfile.yml                # Wails3 Taskfile 顶层入口
```

---

## 更新日志 / Changelog

完整版本历史请查阅 [CHANGELOG.md](CHANGELOG.md)。
