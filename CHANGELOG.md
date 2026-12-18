# Changelog

All notable changes to **Transdict** are documented in this file.

## [Unreleased]

## [v0.2.0] - 2026-12-18

### 产品体验与前端重构
- 彻底拆分前端单体文件与 5048 行旧样式表，建立 WCAG AA（≥4.5:1）深浅主题设计系统、按窗口 `React.lazy` 懒加载与 Vitest + RTL 测试体系（150 项测试）。
- 重构主查询面板与结果卡片：紧凑顶栏 + 直达设置与关闭入口、自适应输入区 + 可折叠 AI 改写条、引导型空态与最近查询快选、去重词典首条释义、实心高对比模型切换菜单、统一音标/TTS 音频通道（消除叠音）。
- 重构设置中心与辅助窗口：左侧导航栏 + 全局设置实时搜索、语义化 Toast 状态提示、历史与收藏页接入实时搜索/按服务筛选/标星、服务自动选中与可访问快捷键录入、Anki 防抖保存；修复更新窗口下载速度恒为 0 的 Bug，新增日志工具栏与 OCR 一键翻译。
- 修复 Windows/Linux 应用内快捷键失效、Markdown 行内代码块破坏、正则 HTML 净化 XSS 风险（改用 `DOMParser` 白名单）及未捕获 Promise 拒绝。

### 后端架构、性能与安全
- 拆分 `internal/query`、`internal/cli`、`internal/gui` 巨型文件，引入泛型有序提供商注册表。
- 修复 Prompt 模式下 LLM 重复调用两次（双倍计费）、流式输出每秒 12.5 次抢占系统焦点、macOS 截屏 CGO 空指针风险、划词与窗口锁竞态。
- 补齐 Gemini / Claude / Ollama 流式翻译、修复 DeepL 鉴权头、代理自动放行回环地址（修复 Ollama）、历史淘汰保护收藏夹、日志运行时轮转与密钥脱敏。
- 独立拆出 `internal/localapi`，加固回环 `Host`/`Origin`/`Content-Type` 防 DNS 重绑定与 CSRF 校验，并实现真实 SSE `/streamTranslate`。

### 自动更新（Windows & macOS）
- **Windows**：修复更新后仍启动旧版/需手动重启才显示新版本的问题——静默与交互安装显式传入 `/D=<当前安装目录>`，修复 PowerShell 5.1 提权子进程 `$null -ne 0` 误判重复弹窗，NSIS 安装前先将可能被占用的旧 `transdict.exe` 重命名腾位（`.old` + `/REBOOTOK` 清理），并结合 PE 版本号 + SHA-256 哈希双校验确认新二进制真正落盘后再启动；修复 Windows 安装器与控制面板 `DisplayVersion` 卡在 `0.1.0` 的问题。
- **macOS**：`ditto` 后先清理扩展属性（`xattr -cr`）再重签以防权限丢失；替换完成后先删 `.old` 并刷新 LaunchServices（`lsregister -f`）再以 `open -n` 启动新版本。
- 更新下载增加 `SHA256SUMS.txt` 兜底校验与强制 HTTPS 检查。

### 构建、发布与 GitHub 额度优化
- 对齐 `daps-hub` 重写 `.github/workflows/release.yml`：新增 `ubuntu-24.04` `verify` 前置门禁、全作业 `timeout-minutes` 封顶、临时产物 `retention-days: 1`、生成 `SHA256SUMS.txt` 并严格兼容自动更新文件名，发布成功后自动清理临时产物与 Tag 缓存。
- 新增仅限 `pull_request` / `workflow_dispatch` 触发的 `.github/workflows/ci.yml`（日常推送 0 额度消耗），清理 49 个无用移动/服务端脚手架并重写完整中英文档。

## [v0.1.16] - 2026-11-19
- Windows 截图翻译改用实时框选：直接透出运行中的屏幕，松开后才按显示器 DPI 缩放截取选区，消除黑屏与卡顿。
- 修复 Windows 覆盖层在 `(0,0)` 位置与多屏 DPI 换算下的落位问题。
- 修复 macOS 覆盖层关闭后激活交接时序导致翻译面板落到原应用下方的问题。

## [v0.1.15] - 2026-11-19
- 划词查询图标改为 30pt 透明蓝色渐变圆形按钮（macOS 去掉磨砂底板，Windows 去掉系统窗框阴影）。
- 关于页改版为卡片布局，展示图标、标语、版本/平台徽标以及检查更新、GitHub、贡献者与致谢入口。
- 服务设置折叠高级选项（接口地址、模型列表、Prompt、思考程度），并清理重复/无用配置字段。

## [v0.1.14] - 2026-11-18
- macOS 截图翻译改用实时透明覆盖层框选，松手后再通过 `CGDisplayCreateImageForRect` 取像素，显著降低首帧延迟（约 40ms）。
- macOS 构建启用 `private_mac_apis` 构建标签以支持透明 WebView。

## [v0.1.13] - 2026-11-18
- 增强划词诊断日志：记录 Windows 自动划词失败环节、读取到的选区及查询图标显示位置。

## [v0.1.12] - 2026-11-18
- Windows 通过 UI Automation 读取焦点元素选区，补齐自动划词、划词查询图标与基于 `.exe` 进程名的应用禁止名单。
- Windows 托盘与设置页对齐 macOS 的划词开关与操作项。
- 加固 Windows CI 中 NSIS 安装重试与 `makensis` 校验逻辑。

## [v0.1.11] - 2026-11-18
- 引入 Windows UI Automation 自动划词支持并同步生成的绑定文件。

## [v0.1.10] - 2026-11-18
- Windows 自动更新在重启前轮询确认磁盘上的可执行文件版本号已更新，避免重复提示更新。
- 更新安装阶段若旧进程退出超时，12 秒后强制退出以防卡住安装。
- `install.log` 记录安装前后版本号以便排查失败。

## [v0.1.9] - 2026-11-18
- 划词查询图标优化尺寸与悬停防误消失窗口（800ms 宽限、140pt 离开半径）。
- 修复 Qoder 等 Electron 应用中划词读取失效问题（自动唤醒辅助功能树）。

## [v0.1.8] - 2026-11-17
- 权限页新增「请求权限」按钮，直接引导 macOS 屏幕录制与辅助功能授权，并提示清理失效条目。
- macOS 自动更新在覆盖安装前优先使用本机证书重签新包，尽量保留系统授权。

## [v0.1.7] - 2026-11-17
- 新增独立「软件更新」窗口，展示版本对比、更新说明、实时下载进度/速度与取消/重试。
- 发布流程读取 annotated tag 内容作为更新说明。

## [v0.1.6] - 2026-11-17
- 修复 Windows 托盘双击事件（`WM_LBUTTONDBLCLK`）。
- 加固 Windows 更新脚本握手、日志记录与交互式安装回退。

## [v0.1.5] - 2026-11-17
- 修复 Windows 托盘单击事件（`NOTIFYICON_VERSION_4` / `NIN_SELECT`）。
- 放大过小截图以修复 Windows OCR 对单行文字识别为空的问题。

## [v0.1.4] - 2026-11-17
- 补齐启动与每 6 小时自动检查更新、跳过指定版本以及 macOS / Windows 就地覆盖更新流程。

## [v0.1.3] - 2026-11-17
- 修复 Windows OCR 在隐藏 PowerShell 进程下输出序列化失败问题（改为文件传递结果）。

## [v0.1.2] - 2026-11-17
- 早期跨平台修复与构建迭代。

## [v0.1.1] - 2026-11-17
- 修复 Windows 窗框样式、托盘图标与系统 OCR。

## [v0.1.0] - 2026-11-16
- Transdict 首个跨平台桌面发布版本（macOS Universal、Windows AMD64、Linux AppImage & DEB）。
