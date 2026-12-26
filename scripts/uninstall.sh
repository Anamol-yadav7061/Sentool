#!/usr/bin/env bash
# SENTOOL Uninstaller — preserves local data/ unless --purge-data is passed.
set -euo pipefail

PURGE=0
if [ "${1:-}" = "--purge-data" ]; then
  PURGE=1
fi

rm -f "$HOME/.local/bin/sentool" "$HOME/.local/share/applications/sentool.desktop"
if [ -d "dist" ] || [ -d "dev-dist" ]; then
  rm -rf dist dev-dist release
  echo "Removed build/release directories."
fi

if [ "$PURGE" -eq 1 ]; then
  echo "Purging local data directory (data/sentool.db, vaults, logs)..."
  rm -f data/sentool.db data/sentool.db-wal data/sentool.db-shm data/.provider.key
  rm -rf data/tmp/* data/visual/* data/media/* data/pcap/* data/forensics/*
else
  echo "User data in data/ was preserved. Pass --purge-data to erase local records."
fi

echo "Uninstall cleanup complete."
