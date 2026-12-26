#!/usr/bin/env bash
# SENTOOL — Kali NetHunter (ARM64) Compatible Installer
# Works in standard non-root NetHunter chroot / KeX environments.
# Never requires unrestricted root access for core SENTOOL functionality.

set -euo pipefail

MODE="${1:-install}"
INSTALL_DIR="${SENTOOL_DIR:-$HOME/sentool}"

echo "=== SENTOOL Kali NetHunter Setup ($MODE) ==="
ARCH="$(uname -m)"
echo "Detected architecture: $ARCH"

if [ "$MODE" = "--uninstall" ]; then
  rm -rf "$INSTALL_DIR/dist" "$INSTALL_DIR/node_modules"
  echo "Removed built artifacts from $INSTALL_DIR. User data preserved."
  exit 0
fi

# Check Node.js 22+
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js not found. Install Node.js 22+ via apt or nvm before continuing:"
  echo "  sudo apt update && sudo apt install -y curl ca-certificates && curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs"
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Warning: Node.js $NODE_MAJOR detected. SENTOOL requires Node.js 22+ for built-in node:sqlite." >&2
  exit 1
fi

echo "Checking optional Kali / NetHunter CLI utilities (read-only check):"
for tool in ffmpeg tesseract exiftool tshark python3; do
  if command -v "$tool" >/dev/null 2>&1; then
    echo "  [OK] $tool -> $(command -v "$tool")"
  else
    echo "  [OPTIONAL/MISSING] $tool (install via: sudo apt install -y $tool)"
  fi
done

if [ -f "package.json" ]; then
  TARGET_DIR="$(pwd)"
elif [ -d "$INSTALL_DIR" ]; then
  TARGET_DIR="$INSTALL_DIR"
else
  echo "Clone the SENTOOL repository first:"
  echo "  git clone <your-sentool-repo-url> \"$INSTALL_DIR\" && cd \"$INSTALL_DIR\" && bash scripts/install-nethunter.sh"
  exit 0
fi

cd "$TARGET_DIR"
if [ "$MODE" = "--update" ] && [ -d ".git" ]; then
  git pull --ff-only
fi

npm install --no-audit --no-fund
npm run build

echo ""
echo "SENTOOL ready for Kali NetHunter (localhost mode)!"
echo "Start: SENTOOL_HOST=127.0.0.1 PORT=3000 npm run start"
echo "Diagnostics: node scripts/sentool-cli.mjs doctor"
echo "Note: Active radio/monitor-mode capture is outside SENTOOL scope and requires separate authorization."
