# SENTOOL Installation Guide (English)

[हिन्दी में पढ़ें (`INSTALLATION_HI.md`)](./INSTALLATION_HI.md) · [Back to `README.md`](./README.md)

## Requirements
- **Node.js 22+** (required for built-in `node:sqlite`)
- **npm** or **bun**
- Optional local CLI engines: `ffmpeg`, `tesseract`, `exiftool`, `tshark`

## 1. Linux / Kali Linux (Non-Root User Install)
```bash
git clone <your-sentool-repo-url>
cd sentool
bash scripts/install-linux.sh
sentool doctor
sentool start
```

### Debian / Ubuntu / Kali `.deb` Package
Build and install locally on Linux (or download from a tagged GitHub Release):
```bash
bash scripts/build-deb.sh
sudo apt install ./release/sentool_1.0.0_$(dpkg --print-architecture).deb
sentool start
```

## 2. Android Termux (ARM64, Non-Root)
```bash
pkg install -y git
git clone <your-sentool-repo-url>
cd sentool
bash scripts/install-termux.sh
SENTOOL_HOST=127.0.0.1 PORT=3000 npm run start
```
Open `http://127.0.0.1:3000` in Chrome or Brave and tap **Install** to add the PWA.

## 3. Kali NetHunter (ARM64)
```bash
git clone <your-sentool-repo-url>
cd sentool
bash scripts/install-nethunter.sh
SENTOOL_HOST=127.0.0.1 PORT=3000 npm run start
```

## 4. Windows 10 / 11 (Source or Portable ZIP)
- **From portable release ZIP**: Extract the ZIP and run `start-sentool.bat` (requires Node.js 22+).
- **From source**:
```powershell
git clone <your-sentool-repo-url>
cd sentool
npm install
npm run build
$env:SENTOOL_HOST="127.0.0.1"; $env:PORT="3000"; npm run start
```

## 5. macOS (Intel x86_64 & Apple Silicon ARM64)
- **From portable release tarball**: Extract and run `./start-sentool.command` (requires Node.js 22+).
- **From source**:
```bash
git clone <your-sentool-repo-url>
cd sentool
npm install && npm run build
SENTOOL_HOST=127.0.0.1 PORT=3000 npm run start
```

## 6. Web, PWA & iOS / iPadOS
- **Desktop Chrome / Edge / Brave**: Click **Install** in the SENTOOL header.
- **iPhone / iPad (Safari)**: Tap **Share** → **Add to Home Screen**.

## 7. Docker (Local-Only Default)
```bash
docker compose up --build -d
```
Opens strictly on `http://127.0.0.1:3000`.

## 8. CLI Usage, Updates & Uninstallation
```bash
node scripts/sentool-cli.mjs version
node scripts/sentool-cli.mjs doctor
node scripts/sentool-cli.mjs health
node scripts/sentool-cli.mjs hash path/to/file
node scripts/sentool-cli.mjs start
```
- **Update**: `bash scripts/install-termux.sh --update`, `bash scripts/install-nethunter.sh --update`, or `git pull && npm install && npm run build`.
- **Uninstall (keeps local data)**: `bash scripts/uninstall.sh` (pass `--purge-data` only if you want to erase local SQLite databases and files).

## 9. Troubleshooting
- **`node:sqlite` error**: Upgrade to Node.js 22+.
- **Port 3000 already in use**: Set `PORT=3001` before starting.
- **Browser shows stale app**: Clear site data or hard-refresh (`Ctrl+Shift+R`).
- **Signed APK / EXE / MSI / DMG / IPA**: See [`BUILD_GUIDE.md`](./BUILD_GUIDE.md) for platform SDK and signing requirements.
