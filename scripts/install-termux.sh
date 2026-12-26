#!/usr/bin/env bash
# SENTOOL — Standalone ARM64 Android Termux Installer
# Honest notice: Android enforces strict app sandboxing. Raw packet capture,
# kernel telemetry, and system-wide interface control are unavailable without root
# and are intentionally not required by SENTOOL.

set -euo pipefail

echo "=== SENTOOL Termux Installer (Android ARM64 / Non-Root) ==="

if ! command -v pkg >/dev/null 2>&1; then
  echo "Error: 'pkg' not found. Run this script inside Termux on Android." >&2
  exit 1
fi

echo "[1/4] Updating Termux packages..."
pkg update -y && pkg upgrade -y

echo "[2/4] Installing required packages (nodejs, git, ffmpeg, tesseract)..."
pkg install -y nodejs git ffmpeg tesseract

echo "[3/4] Checking installed tool versions..."
node -v
npm -v
git --version
ffmpeg -version | head -n 1 || echo "ffmpeg: check failed"
tesseract --version | head -n 1 || echo "tesseract: check failed"

if [ -f "package.json" ]; then
  echo "[4/4] Installing SENTOOL npm dependencies and building client..."
  npm install --no-audit --no-fund
  npm run build
  echo ""
  echo "Installation complete!"
  echo "Start SENTOOL locally with: HOST=127.0.0.1 PORT=3000 npm run start"
  echo "Open http://127.0.0.1:3000 in Chrome/Brave on Android and tap 'Install' to add the PWA."
else
  echo "[4/4] Run this script from inside the cloned SENTOOL repository root:"
  echo "  git clone <your-sentool-repo-url> && cd sentool && bash scripts/install-termux.sh"
fi

echo ""
echo "Note: Some native desktop utilities (Wireshark GUI, raw socket capture, full disk imaging)"
echo "are not available inside non-root Termux. Offline PCAP file import, OCR, OSINT recon,"
echo "forensic hashing, and the Developer Toolbox run locally."
