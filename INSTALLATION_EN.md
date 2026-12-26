# SENTOOL Installation Guide (English)

[हिन्दी में पढ़ें (`INSTALLATION_HI.md`)](./INSTALLATION_HI.md)

## Prerequisites
- **Node.js 22+** (required for built-in `node:sqlite`)
- **npm** or **bun**
- Optional local engines: `tesseract-ocr` (with `eng` and `hin` packs), `ffmpeg` / `ffprobe`, `tshark`

## 1. Run Locally (Linux / macOS / Windows)
```bash
git clone <your-sentool-repo-url>
cd sentool
npm install
npm run build
HOST=127.0.0.1 PORT=3000 npm run start
```
Open `http://127.0.0.1:3000` in your browser. By default, SENTOOL binds strictly to localhost.

## 2. Install as a Progressive Web App (PWA)
- **Desktop (Chrome / Edge / Brave)**: Click the **Install** button in the top header bar.
- **Android (Chrome)**: Open the URL or hosted HTTPS deployment, tap **Install** or browser menu → **Add to Home screen**.
- **iOS (Safari)**: Tap **Share** → **Add to Home Screen**.

## 3. Android Termux (ARM64, No Root)
```bash
pkg install -y git
git clone <your-sentool-repo-url>
cd sentool
bash scripts/install-termux.sh
HOST=127.0.0.1 PORT=3000 npm run start
```
> **Honest Platform Notice**: Signed native binaries (`.apk`, `.exe`, `.dmg`, `.ipa`) require their respective platform SDKs, toolchains, and signing certificates. They are not pre-built inside this Linux container.

## 4. Docker (Local-Only Default)
Use the included `Dockerfile` and `docker-compose.yml`, which default to binding port `3000` on `127.0.0.1`.
