# SENTOOL Installation & Deployment Guide

## 1. Prerequisites

- **Node.js**: 22.x (uses built-in `node:sqlite` and native TypeScript type-stripping)
- **Optional Local Binaries**:
  - `ffmpeg` and `ffprobe` for Media Intelligence video/frame/waveform/subtitle extraction
  - External Whisper-compatible HTTP service (e.g., `faster-whisper-server` on `http://127.0.0.1:8000`) for speech-to-text

## 2. Local Host Setup (Linux / macOS / WSL2 / Windows)

```bash
git clone <your-repo-url> sentool
cd sentool
npm install
cp .env.example .env
npm run build
npm start
```

The server binds to `http://127.0.0.1:3000` by default and leaves localhost access open unless `SENTOOL_ENFORCE_LOCAL_AUTH=true` is enabled.

## 3. Docker Container Setup (Localhost-Bound)

```bash
docker compose up --build -d
```

Security posture of `docker-compose.yml`:
- Publishes `127.0.0.1:3000:3000` only (not exposed to LAN interfaces by default)
- Runs as unprivileged user `node`
- Uses `read_only: true` root filesystem with `/app/data` bind mount and `noexec,nosuid` `/tmp` tmpfs
- Drops all Linux capabilities (`cap_drop: ALL`) and sets `no-new-privileges: true`

## 4. Enabling Remote Operator Authentication

If serving SENTOOL across a trusted reverse proxy or SSH tunnel:
1. Open **Settings → Remote Access Security** and configure an operator passcode (min 8 chars), **or** set `SENTOOL_ACCESS_TOKEN` in `.env`.
2. Mint a scoped `operator` or `readonly` Bearer token (`st_...`) with explicit TTL expiration.
3. Rotate or revoke tokens anytime from Settings or `/api/security/tokens`.
