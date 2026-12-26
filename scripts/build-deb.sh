#!/usr/bin/env bash
# SENTOOL — Real Debian / Ubuntu / Kali Linux .deb Package Builder
# Uses dpkg-deb on Linux to build an installable package: sudo apt install ./sentool_*.deb

set -euo pipefail

if ! command -v dpkg-deb >/dev/null 2>&1; then
  echo "Error: 'dpkg-deb' not found. Run this script on Debian, Ubuntu, or Kali Linux." >&2
  exit 1
fi

VERSION="$(node -p "JSON.parse(require('fs').readFileSync('package.json','utf8')).version")"
ARCH_RAW="$(dpkg --print-architecture)"
OUT_DIR="release"
PKG_ROOT="$(mktemp -d)"
trap 'rm -rf "$PKG_ROOT"' EXIT

PKG_NAME="sentool_${VERSION}_${ARCH_RAW}"
APP_DEST="$PKG_ROOT/opt/sentool"

echo "Building real Debian package: $OUT_DIR/${PKG_NAME}.deb"
mkdir -p "$OUT_DIR" "$PKG_ROOT/DEBIAN" "$PKG_ROOT/usr/bin" "$APP_DEST/data/tessdata" "$PKG_ROOT/usr/share/applications"

if [ ! -d "dist" ]; then
  npm run build
fi

cp -r dist server scripts public package.json server.ts node_modules "$APP_DEST/"
if [ -d "data/tessdata" ]; then
  cp -r data/tessdata/* "$APP_DEST/data/tessdata/" 2>/dev/null || true
fi

cat > "$PKG_ROOT/usr/bin/sentool" <<'EOF'
#!/usr/bin/env bash
cd /opt/sentool
exec node /opt/sentool/scripts/sentool-cli.mjs "$@"
EOF
chmod 0755 "$PKG_ROOT/usr/bin/sentool"

cat > "$PKG_ROOT/usr/share/applications/sentool.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=SENTOOL
Comment=Universal Intelligence & Security Toolkit
Exec=/usr/bin/sentool start
Icon=/opt/sentool/public/pwa-192x192.png
Terminal=true
Categories=Utility;Security;Network;
EOF

cat > "$PKG_ROOT/DEBIAN/control" <<EOF
Package: sentool
Version: ${VERSION}
Section: utils
Priority: optional
Architecture: ${ARCH_RAW}
Maintainer: SENTOOL Contributors <noreply@example.com>
Depends: nodejs (>= 22.0.0)
Description: SENTOOL — Universal Intelligence & Security Toolkit
 Local-first, zero-API-key OSINT, visual intelligence, network diagnostics,
 offline PCAP inspection, digital forensics, and developer utilities.
EOF

dpkg-deb --build "$PKG_ROOT" "$OUT_DIR/${PKG_NAME}.deb"
echo "Created $OUT_DIR/${PKG_NAME}.deb"
echo "Install with: sudo apt install ./$OUT_DIR/${PKG_NAME}.deb"
