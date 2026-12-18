# Transdict Development & Release Guide

本文档说明 Transdict 的本地开发环境、打包机制、应用内自动更新产物命名约束，以及零配额浪费的 GitHub Actions 发布流程。

---

## 1. Prerequisites / 环境要求

| Tool | Version | Notes |
| :--- | :--- | :--- |
| **Go** | `1.26+` | `go.mod` specifies `go 1.26.0` |
| **Node.js & npm** | `24+` | Builds the Vite + React frontend (`frontend/`) |
| **Wails v3 CLI** | `v3.0.0` | `go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0` |
| **macOS** | Xcode / Command Line Tools | Compiling `build/darwin/apple-translate.swift` requires the **macOS 26 SDK** (`TranslationSession(installedSource:target:)`) |
| **Windows** | NSIS (`makensis`) | Required for `wails3 task windows:package` |
| **Linux** | `libgtk-4-dev`, `libwebkitgtk-6.0-dev`, `pkg-config` | Required for GTK4 / WebKitGTK 6.0 CGO compilation & testing |

> **Important (`//go:embed`)**: `main.go` embeds `frontend/dist`. On a fresh clone, build the frontend (`cd frontend && npm ci && npm run build`) before running `go vet ./...` or `go test ./...`.

---

## 2. Common Commands / 常用命令

```bash
# Development mode (hot reload for frontend & Go backend)
wails3 dev

# Full local verification (frontend test + build, Go vet + race tests)
wails3 task verify

# Build current OS production binary into bin/
wails3 task build APP_VERSION=0.2.0

# Package current OS (macOS .app / Windows NSIS installer / Linux packages)
wails3 task package APP_VERSION=0.2.0

# macOS: build universal .app + .dmg (arm64 + x86_64, Go binary + Swift helper)
wails3 task darwin:package:dmg:universal APP_VERSION=0.2.0

# macOS: zero-Actions local release build helper (verifies lipo slices & prints SHA-256)
wails3 task release:local:darwin APP_VERSION=0.2.0

# Windows: build NSIS installer
wails3 task windows:package ARCH=amd64 APP_VERSION=0.2.0

# Linux: build .deb and .AppImage
GOARCH=amd64 wails3 task linux:create:deb APP_VERSION=0.2.0
GOARCH=amd64 wails3 task linux:create:appimage APP_VERSION=0.2.0
```

---

## 3. Version Stamping / 版本号写入机制

Transdict ships two Node ESM scripts under `build/` (zero external dependencies):

- **`build/stamp-version.mjs <x.y.z>`** — Idempotently stamps release metadata across all five tracked packaging manifests using field-targeted replacements:
  1. `build/config.yml` (`info.version`)
  2. `build/darwin/Info.plist` (`CFBundleVersion`, `CFBundleShortVersionString`)
  3. `build/linux/nfpm/nfpm.yaml` (`version`)
  4. `build/windows/info.json` (`fixed.file_version` numeric `X.Y.Z`, `ProductVersion` full semver)
  5. `build/windows/nsis/wails_tools.nsh` (`INFO_PRODUCTVERSION` numeric `X.Y.Z`)
  > **Note on prerelease tags (e.g. `0.2.0-beta.1`)**: Windows PE `file_version` and NSIS `VIProductVersion "${INFO_PRODUCTVERSION}.0"` require strict 4-part numeric versions. `stamp-version.mjs` automatically strips prerelease suffixes for those numeric fields while keeping the full semver string elsewhere.
- **`build/stamp-bundle-version.mjs <Info.plist> <x.y.z>`** — Invoked automatically by `build/darwin/Taskfile.yml` inside `create:app:bundle` to stamp the built `.app/Contents/Info.plist` copy during local builds without modifying tracked `build/darwin/Info.plist`.

---

## 4. In-App Auto-Updater Asset Contract (DO NOT BREAK)

The in-app updater (`internal/update/download.go:ChooseAsset`) selects release assets from `https://api.github.com/repos/madbananana/transdict/releases` strictly by filename:

| Platform | Required Filename | Why It Must Not Be Renamed |
| :--- | :--- | :--- |
| **macOS Universal** | `transdict.dmg` | `archFits()` checks `amd64`/`x86_64`/`x64` **before** `arm64`. Including `arm64-amd64` in the filename causes Apple Silicon (`darwin/arm64`) clients to reject the update. Universal DMG names must omit arch tokens. |
| **Windows AMD64** | `transdict-amd64-installer.exe` | `ChooseAsset()` requires `.exe`, substring `"installer"`, and arch token (`amd64`). Renaming to `*-setup.exe` breaks auto-update for existing Windows installs. |
| **Linux AMD64** | `transdict-x86_64.AppImage`, `transdict.deb` | Prefers `.appimage`, falls back to `.deb`. |
| **Checksums** | `SHA256SUMS.txt` | Ignored by `ChooseAsset()`; provides auditable SHA-256 hashes alongside GitHub's native asset `digest` field. |

The in-app **Update Window** displays the GitHub Release `body`. Always publish annotated tags (`git tag -a vX.Y.Z -m "..."`) so users see curated release notes rather than raw commit dumps.

---

## 5. GitHub Actions Workflows & Quota Hygiene

Modeled on the zero-waste CI/Release architecture:

1. **`.github/workflows/ci.yml`**
   - Triggers **only** on `pull_request` to `main` and `workflow_dispatch`.
   - Routine `git push origin main` consumes **0** GitHub Actions minutes.
   - Runs on `ubuntu-24.04` (`timeout-minutes: 15`, `cancel-in-progress: true`, zero artifacts).
2. **`.github/workflows/release.yml`**
   - Triggers **only** on `v*` tag pushes or manual `workflow_dispatch` (defaults to `publish_release: false` dry-run).
   - **Verify gate (`verify`)**: Runs frontend tests/build + `go vet` + `go test -race` on `ubuntu-24.04` before spawning `macos-26`, `windows-latest`, or Linux packaging jobs.
   - **Bounded execution**: Every job has an explicit `timeout-minutes` (`15–30m`) instead of GitHub's 6-hour default.
   - **Zero persistent Actions storage**:
     - Every `actions/upload-artifact@v4` step is capped at `retention-days: 1` (instead of 90 days).
     - After `gh release create/upload` succeeds, the `release` job immediately deletes all temporary workflow artifacts for `${GITHUB_RUN_ID}` and deletes non-reusable `refs/tags/<TAG>` Actions caches via `gh api -X DELETE`.

### Cutting a Release

```bash
# 1. Verify locally first
wails3 task verify

# 2. Update CHANGELOG.md and commit on main
# 3. Create an annotated tag (body appears in the in-app Update Window)
git tag -a v0.2.0 -m "版本摘要

- 变更 1
- 变更 2"

# 4. Push branch & tag
git push origin main
git push origin v0.2.0
```

### One-Time Cleanup of Legacy GitHub Actions Artifacts

Historical runs prior to the `retention-days: 1` and auto-cleanup refactor left temporary build artifacts retained for 90 days (all already published permanently as GitHub Release assets). To purge all existing workflow artifacts on `madbananana/transdict` once confirmed:

```bash
gh api --paginate "repos/madbananana/transdict/actions/artifacts?per_page=100" \
  | jq -r '.artifacts[].id' \
  | while IFS= read -r id; do
      [ -n "$id" ] || continue
      gh api -X DELETE "repos/madbananana/transdict/actions/artifacts/${id}" \
        && echo "Deleted artifact ${id}"
    done
```
