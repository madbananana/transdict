# Changelog

All notable changes to **Transdict** are documented in this file.

## [Unreleased]

### Build, Release & Documentation
- Refactored `.github/workflows/release.yml` for zero GitHub Actions storage/quota waste:
  - Added Linux `verify` gate job (`npm ci && npm test && npm run build`, `go vet`, `go test -race`) before launching macOS / Windows / Linux build runners.
  - Added explicit `timeout-minutes` on every job and capped `upload-artifact` to `retention-days: 1`.
  - Switched release publishing to idempotent `gh release` CLI with generated `SHA256SUMS.txt` while preserving annotated tag release notes and auto-updater asset filenames.
  - Added automatic post-publish cleanup of temporary workflow artifacts and non-reusable tag-scoped caches.
- Added `.github/workflows/ci.yml` scoped strictly to `pull_request` and `workflow_dispatch` (zero Actions runs on routine pushes to `main`).
- Fixed Windows NSIS `INFO_PRODUCTVERSION` stamping in `build/stamp-version.mjs` and refactored version stamping to idempotent field-targeted updates.
- Preserved and hardened `build/stamp-bundle-version.mjs` and unified universal `apple-translate` Swift helper compilation in `build/darwin/Taskfile.yml`.
- Fixed Linux packaging metadata (`homepage` in `nfpm.yaml`, `CATEGORIES=Utility;` in `build/linux/Taskfile.yml`), removed dead Wails3 mobile/docker/server scaffold, and tightened `.gitignore`.
- Added local `wails3 task verify` and `wails3 task release:local:darwin` tasks, rewritten `README.md`, `CHANGELOG.md`, and `docs/development.md`.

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
