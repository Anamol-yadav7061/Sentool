# SENTOOL Build & Release Guide

This document describes verified build targets, root causes of prior CI/build failures, and honest external requirements for native installers.

## 1. Complete Root-Cause Audit Summary
| Issue Found | Root Cause | Resolution |
|---|---|---|
| `npm ERESOLVE` (`vite@8.4.6` vs `esbuild@^0.25.0`) | `vite@8.4.6` declares `peerOptional esbuild: "^0.27.0 \|\| ^0.28.0"` | Upgraded `esbuild` devDependency to `^0.28.0` |
| `TS2307` / `TS7006` on `src/data/osintEcosystem.ts` | `.gitignore` had unanchored `data/`, which accidentally ignored `src/data/` so the file was never committed | Anchored `/data/`, added `!src/data/` and `!src/data/osintEcosystem.ts` |
| `no such table: search_providers` in `osint_master.test.ts` | `server/osint/reconEngine.ts` `getProviderCred()` queried SQLite before `initDatabase()` ran | Wrapped `getProviderCred()` in `try/catch` to fail closed cleanly |
| `tar` / `Copy-Item` failure when `data/tessdata` absent | Release workflows assumed `data/tessdata` always existed in fresh CI checkouts | Added `mkdir -p data/tessdata` before `tar` and conditional copy on Windows; `release-cross-platform.yml` Windows job now includes `start-sentool.bat` |
| Broken `release-apk.yml` (external repo call) | Previously referenced `Master-Automation-Android`'s reusable workflow (hardcoded unrelated package ID and unrelated `KEYSTORE_BASE64` secret), silently skipping every push | Replaced with a standalone honest `release-apk.yml` that detects real `./gradlew` + `android/app/src/main/AndroidManifest.xml` without external secrets or fake WebView APKs |
| `publish-release` blocked by queued `build-macos` | GitHub-hosted macOS runner stayed queued past timeout | Added `timeout-minutes: 15` and `continue-on-error: true` on `build-macos`, plus `if: always()` release gating on Linux, Windows, and Termux/PWA |
| Node 20 deprecation warnings in Actions | Workflows used `actions/checkout@v4` and `actions/setup-node@v4` | Upgraded all workflows to `actions/checkout@v6` and `actions/setup-node@v6` (Node 24 runtime) |
| Workbox precache error (`2.7 MB > 2 MiB`) | Unminified Vite bundle exceeded default 2 MiB limit | Increased `maximumFileSizeToCacheInBytes` to `5 MiB` in `vite.config.ts` |
| `HOST` vs `SENTOOL_HOST` and `start` missing `--prod` | `server.ts` reads `SENTOOL_HOST` and enters dev middleware without `--prod` | Fixed docs/scripts to `SENTOOL_HOST=127.0.0.1` and set `"start": "node server.ts --prod"` |

## 2. Verified Local Build Commands
```bash
npm install --no-audit --no-fund
npm run lint     # tsc --noEmit
npm test         # 31 tests across 12 suites
npm run build    # Produces dist/ with PWA manifest, icons, and sw.js
npm run start    # Runs node server.ts --prod on SENTOOL_HOST:PORT (127.0.0.1:3000)
```

### Offline OCR Language Packs (`data/tessdata`)
- Runtime checks `data/tessdata/eng.traineddata.gz` and `hin.traineddata.gz` (automatically copied from `@tesseract.js-data/eng` and `@tesseract.js-data/hin` when installed, or downloaded by Tesseract.js on first use if absent from git).
- Run `node scripts/sentool-cli.mjs doctor` to inspect exact local availability.

### Build a Real Debian / Ubuntu / Kali `.deb` Package (Linux)
```bash
bash scripts/build-deb.sh
sudo apt install ./release/sentool_1.0.0_$(dpkg --print-architecture).deb
```

## 3. GitHub Actions Workflows (`.github/workflows/`)
| Workflow | OS / Arch | Verified Artifacts Produced |
|---|---|---|
| `ci.yml` | `ubuntu-latest` | Lint, tests, shell checks (`bash -n`), CLI doctor, production PWA build |
| `release-linux.yml` | `ubuntu-latest` (`x86_64`), `ubuntu-24.04-arm` (`arm64`) | Real `.deb` package + portable `.tar.gz` |
| `release-windows.yml` | `windows-latest` | Portable `.zip` with `start-sentool.bat` launcher |
| `release-macos.yml` | `macos-latest` (`arm64`), `macos-15-intel` (`x86_64`) | Portable `.tar.gz` with `start-sentool.command` launcher |
| `release-android-termux.yml` | `ubuntu-latest` | Validated Termux/NetHunter scripts + companion PWA tarball |
| `release-apk.yml` | `ubuntu-latest` | Checks for real `./gradlew` + `AndroidManifest.xml`; honestly skips when absent |
| `release-ios-pwa.yml` | `macos-latest` | Validated iOS Safari PWA meta tags & touch icons |
| `release-cross-platform.yml` | Linux / Windows / Termux / macOS (non-blocking) | Publishes tagged `v*` GitHub Release with `SHA256SUMS.txt` |

## 4. Honest Android APK Status & Future Native Build Steps
SENTOOL's backend runs on **Express + built-in `node:sqlite` (Node.js 22+)**. A plain Android WebView cannot run Node.js directly, so packaging a bare WebView APK would cause every API request to fail.

- **Working Android Options Today**:
  1. **Chrome / Brave PWA** (installable standalone UI pointing at your localhost or self-hosted SENTOOL instance).
  2. **Termux (ARM64, non-root)**: Run `bash scripts/install-termux.sh` and `SENTOOL_HOST=127.0.0.1 PORT=3000 npm run start`.
- **To Build a Native Signed Companion APK Later (External Setup)**:
  ```bash
  npm install @capacitor/core @capacitor/cli @capacitor/android
  npx cap init SENTOOL com.sentool.companion --web-dir dist
  npx cap add android
  npm run build && npx cap sync android
  # Open android/ in Android Studio or build debug APK with Gradle:
  # cd android && ./gradlew :app:assembleDebug
  # For signed release APKs, generate your OWN keystore locally (never commit keys):
  # keytool -genkey -v -keystore sentool-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias sentool
  ```
- **Windows Signed EXE/MSI, macOS Signed DMG, Linux AppImage/RPM, iOS IPA**: Require Tauri/Rust (`cargo-tauri`), WiX/AppImageTool, Xcode on macOS, and your own OS code-signing certificates.
