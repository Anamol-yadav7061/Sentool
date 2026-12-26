# SENTOOL REST API Reference

All routes under `/api/*` validate content sizes, sanitize file paths, check origin headers, and support optional Bearer token authentication for non-loopback requests.

## Health & Core Workspace
- `GET /api/health` — Backend runtime status, database connectivity, memory usage, and binary adapter availability.
- `GET /api/overview` — Dashboard KPI counts, recent tasks, tools, reports, plugins, and activity feed.
- `GET /api/tools`, `POST /api/tools/:id/execute`, `POST /api/tools/:id/favorite`
- `GET /api/tasks`, `POST /api/tasks/:id/cancel`, `GET /api/jobs/metrics`

## Network Diagnostics & PCAP (`/api/network/*`, `/api/pcap/*`)
- `GET /api/network/interfaces` — Host NICs, `/proc/net/dev` RX/TX counters, and `/proc/net/tcp|udp` sockets.
- `GET /api/network/history` — Recent probe history and latency measurements.
- `POST /api/network/ip-utility` — IPv4 CIDR / IPv6 inspector.
- `POST /api/network/dns`, `/latency`, `/tls`, `/http`, `/public-ip` — SSRF-safe public probes.
- `GET /api/pcap/captures`, `POST /api/pcap/upload`, `GET /api/pcap/captures/:id`, `GET /api/pcap/captures/:id/export?format=json|csv|html`, `DELETE /api/pcap/captures/:id`

## Digital Forensics (`/api/forensics/*`)
- `GET /api/forensics/records` — List analyzed read-only forensic artifacts.
- `POST /api/forensics/analyze` — Inspect base64 upload or Vault reference, store read-only (`0444`), and scan cross-store duplicates.
- `GET /api/forensics/records/:id/duplicates` — Find matching SHA-256 across Vault, Visual, PCAP, and Forensics.
- `PATCH /api/forensics/records/:id/note` — Update custody notes and append ledger event.
- `GET /api/forensics/records/:id/manifest` — Download verifiable JSON forensic manifest & custody trail.
- `POST /api/forensics/compare` — Binary & line diff between two forensic records or raw inputs.
- `DELETE /api/forensics/records/:id`

## Visual, Media & OSINT (`/api/visual/*`, `/api/media/*`, `/api/osint/*`, `/api/investigations/*`)
- Visual OCR, enhancement, region analysis, ELA diff, EXIF/GPS reveal & redaction.
- Media upload, FFmpeg frames, multi-frame OCR, audio waveforms, subtitles, Whisper config & transcription jobs.
- OSINT Domain/IP/Username/Email recon, encrypted API providers, hybrid search, CSV/JSON datasets, and Investigation Projects + exports.

## Developer, System, Reports, Vault, Plugins, Security & Backups
- `GET /api/system/info` — Host hardware, storage, processes, services/packages, and platform profiles.
- `POST /api/dev/xml`, `/yaml`, `/crypto-random`, `/http-inspect`, `GET /api/dev/github/repo?repo=owner/name`
- `GET /api/reports`, `POST /api/reports`, `GET /api/reports/:id/export?format=pdf|html|json|csv|txt|md`
- `GET /api/evidence/ledger`, `POST /api/evidence/:type/:id/verify` (`vault|visual|media|pcap|forensic`)
- `GET /api/security/auth-status`, `POST /api/security/configure-passcode`, `POST /api/security/login`, `GET/POST /api/security/tokens`, `POST /api/security/tokens/:id/rotate|revoke`
- `POST /api/backup/verify` — Runs `PRAGMA integrity_check` and `verifyCustodyChain()`.
- `GET /api/backup/export` — Atomically exports verified SQLite snapshot via `VACUUM INTO`.
- `POST /api/terminal/exec` — Allowlisted `sentool ...` CLI and built-in safe commands.
