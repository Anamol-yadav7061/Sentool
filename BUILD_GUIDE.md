# SENTOOL Build & Release Guide

This document describes verified build targets, root causes of prior build failures, and honest external requirements for signed native installers.

## 1. Root-Cause Audit Summary
| Issue Found | Root Cause | Resolution |
|---|---|---|
| Missing `src/data/osintEcosystem.ts` | File was removed between sessions, breaking `ToolExplorerView.tsx` and `osint_master.test.ts` | Restored module; typecheck and build pass |
| Workbox precache error (`2.7 MB > 2 MiB`) | Unminified bundle exceeded Workbox's default 2 MiB asset limit | Increased `workbox.maximumFileSizeToCacheInBytes` to `5 MiB` in `vite.config.ts` |
| Vite loader warning & dev SW interference | `__dirname` used in ESM Vite config and `devOptions.enabled: true` cached dev assets | Switched to `import.meta.dirname` and set `devOptions.enabled: false` |
| Wrong host env var in Termux docs/script | Docs/script passed `HOST=127.0.0.1` while `server.ts` reads `SENTOOL_HOST` | Updated scripts & docs to `SENTOOL_HOST=127.0.0.1` |
| `npm run start` missing `--prod` | `server.ts` enters Vite dev middleware unless `NODE_ENV=production` or `--prod` is set | Updated `package.json` `"start": "node server.ts --prod"` |
| Docker missing bundled OCR packs | `Dockerfile` did not copy `data/tessdata/*.traineddata.gz` into runtime stage | Added `COPY data/tessdata` in `Dockerfile` |

## 2. Verified Local Build Commands
```bash
npm install --no-audit --no-fund
npm run lint     # tsc --noEmit
npm test         # 31 tests across 12 suites
npm run build    # Produces dist/ with PWA manifest, icons, and sw.js
npm run start    # Runs node server.ts --prod on SENTOOL_HOST:PORT (127.0.0.1:3000)
```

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
| `release-android-termux.yml` | `ubuntu-latest` | Validated Termux/NetHunter scripts + PWA bundle |
| `release-ios-pwa.yml` | `macos-latest` | Validated iOS Safari PWA meta tags & touch icons |
| `release-cross-platform.yml` | Linux / Windows / macOS | On `v*` tag push: publishes versioned GitHub Release with `SHA256SUMS.txt` |

## 4. External Requirements for Signed Native Installers
SENTOOL intentionally does **not** fabricate unsigned or placeholder binaries:
- **Android APK / AAB**: Requires initializing a Capacitor Android wrapper (`npx cap add android`), Android SDK/Gradle, and a release signing keystore.
- **Windows EXE / MSI**: Requires Tauri/Rust (`cargo-tauri`) or WiX Toolset on Windows plus an EV/Authenticode signing certificate.
- **macOS DMG / `.app` bundle**: Requires Tauri/Rust or Xcode on macOS plus Apple Developer ID signing and notarization.
- **Linux AppImage / RPM**: Requires `appimagetool` / `fpm` (or Tauri bundler) in Linux CI.
- **iOS / iPadOS IPA**: Requires Xcode on macOS, a Capacitor iOS project, and an Apple Developer signing profile.
