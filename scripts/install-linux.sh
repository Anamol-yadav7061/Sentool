#!/usr/bin/env bash
# SENTOOL — Native Linux / Kali Linux / Debian / Ubuntu Installer (x86_64 & ARM64)
# Supports: install (default), --update, --uninstall
# Installs per-user launcher into ~/.local/bin/sentool (no unrestricted root needed).

set -euo pipefail

MODE="${1:-install}"
PREFIX="${SENTOOL_PREFIX:-$HOME/.local}"
BIN_DIR="$PREFIX/bin"
APP_DIR="${SENTOOL_HOME:-$PREFIX/share/sentool}"
DESKTOP_DIR="$HOME/.local/share/applications"

if [ "$MODE" = "--uninstall" ]; then
  rm -f "$BIN_DIR/sentool" "$DESKTOP_DIR/sentool.desktop"
  rm -rf "$APP_DIR/dist" "$APP_DIR/node_modules" "$APP_DIR/server" "$APP_DIR/scripts" "$APP_DIR/server.ts"
  echo "Uninstalled SENTOOL launcher and app binaries. Local data in $APP_DIR/data (if any) was preserved."
  exit 0
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 22+ is required. Install Node.js 22 and re-run." >&2
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Error: Node.js 22+ required (found v$(node -v))." >&2
  exit 1
fi

if [ ! -f "package.json" ]; then
  echo "Run this script from inside the SENTOOL repository root." >&2
  exit 1
fi

echo "=== Installing SENTOOL for $(uname -s)/$(uname -m) into $APP_DIR ==="
mkdir -p "$APP_DIR" "$BIN_DIR" "$DESKTOP_DIR"

echo "[1/3] Building production bundle..."
npm install --no-audit --no-fund
npm run build

echo "[2/3] Copying application files (preserving existing data/)..."
cp -r dist server scripts public package.json server.ts "$APP_DIR/"
if [ -d "data/tessdata" ]; then
  mkdir -p "$APP_DIR/data/tessdata"
  cp -rn data/tessdata/* "$APP_DIR/data/tessdata/" 2>/dev/null || true
fi
ln -sfn "$(pwd)/node_modules" "$APP_DIR/node_modules"

echo "[3/3] Creating 'sentool' CLI launcher and desktop entry..."
cat > "$BIN_DIR/sentool" <<EOF
#!/usr/bin/env bash
cd "$APP_DIR"
exec node "$APP_DIR/scripts/sentool-cli.mjs" "\$@"
EOF
chmod +x "$BIN_DIR/sentool"

cat > "$DESKTOP_DIR/sentool.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=SENTOOL
Comment=Universal Intelligence & Security Toolkit
Exec=$BIN_DIR/sentool start
Icon=$APP_DIR/public/pwa-192x192.png
Terminal=true
Categories=Utility;Security;Network;
EOF

echo ""
echo "Installed successfully!"
echo "CLI: $BIN_DIR/sentool doctor | start | health | hash <file>"
echo "Ensure '$BIN_DIR' is on your PATH (e.g. export PATH=\"\$HOME/.local/bin:\$PATH\")."
