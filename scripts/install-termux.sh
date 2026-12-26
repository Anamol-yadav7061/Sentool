#!/usr/bin/env bash
# SENTOOL — Standalone ARM64 Android Termux Installer (Non-Root)
# Supports: install (default), --update, --uninstall

set -euo pipefail

MODE="${1:-install}"
INSTALL_DIR="${SENTOOL_DIR:-$HOME/sentool}"

if [ "$MODE" = "--uninstall" ]; then
  echo "Removing SENTOOL from $INSTALL_DIR (user data preserved in $INSTALL_DIR/data if moved)..."
  if [ -d "$INSTALL_DIR" ]; then
    rm -rf "$INSTALL_DIR/dist" "$INSTALL_DIR/node_modules"
    echo "Build artifacts removed. To delete everything including local data, run: rm -rf \"$INSTALL_DIR\""
  fi
  exit 0
fi

if ! command -v pkg >/dev/null 2>&1; then
  echo "Error: 'pkg' not found. Run this script inside Termux on Android." >&2
  exit 1
fi

echo "=== SENTOOL Termux Setup ($MODE) — Android ARM64 / Non-Root ==="

echo "[1/4] Updating Termux packages..."
pkg update -y && pkg upgrade -y

echo "[2/4] Installing dependencies (nodejs, git, ffmpeg, tesseract)..."
pkg install -y nodejs git ffmpeg tesseract

echo "[3/4] Verifying installed tool versions..."
node -v
npm -v
git --version
ffmpeg -version | head -n 1 || echo "ffmpeg: check failed"
tesseract --version | head -n 1 || echo "tesseract: check failed"

if [ -f "package.json" ]; then
  TARGET_DIR="$(pwd)"
elif [ -d "$INSTALL_DIR" ]; then
  TARGET_DIR="$INSTALL_DIR"
else
  echo "[4/4] Run this script from inside your cloned SENTOOL repository root:"
  echo "  git clone <your-sentool-repo-url> \"$INSTALL_DIR\" && cd \"$INSTALL_DIR\" && bash scripts/install-termux.sh"
  exit 0
fi

cd "$TARGET_DIR"
if [ "$MODE" = "--update" ] && [ -d ".git" ]; then
  echo "Pulling latest updates..."
  git pull --ff-only
fi

echo "[4/4] Installing npm dependencies and building SENTOOL PWA bundle..."
npm install --no-audit --no-fund
npm run build

echo ""
echo "Installation complete!"
echo "Start SENTOOL locally (localhost only):"
echo "  SENTOOL_HOST=127.0.0.1 PORT=3000 npm run start"
echo "Or use the CLI helper:"
echo "  node scripts/sentool-cli.mjs doctor"
echo "Open http://127.0.0.1:3000 in Chrome/Brave on Android and tap 'Install' to add the PWA."
echo ""
echo "Honest Android sandbox notice: raw packet capture, kernel telemetry, and system-wide"
echo "interface changes require root and are intentionally NOT required by SENTOOL."
