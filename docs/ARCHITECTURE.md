# SENTOOL Architecture (Universal Intelligence & Security Toolkit)

*One Platform. Unlimited Intelligence.*

## 1. Overview & Runtime Architecture

SENTOOL combines a React 19 + TypeScript + Vite 8 + Tailwind CSS v4 frontend with a localhost Node.js 22+ / Express backend backed by SQLite (`node:sqlite` in WAL mode). Native capabilities and external workers (FFmpeg, local Whisper HTTP servers, Docker hardening) are probed dynamically at runtime so SENTOOL never fabricates unavailable binaries or unverified OS telemetry.

## 2. Backend Module Layout (`server/`)

- `server.ts` — Express server entry point, startup temp cleanup (`data/tmp/`), strict `/api` origin enforcement, configurable `PORT` (`3000`) and `SENTOOL_HOST`, Vite dev middleware, and static SPA distribution serving.
- `server/db.ts` — SQLite WAL schema initialization, safe column migrations, prepared statements, stale-task recovery, remote Bearer token storage (`remote_tokens`), seeded registries, and tamper-evident `evidence_custody` hash-chain ledger.
- `server/security.ts` — Confined filesystem paths (`data/vault/`, `data/visual/`, `data/media/`, `data/pcap/`, `data/forensics/`, `data/tmp/`), filename sanitization, POSIX read-only preservation (`chmod 0o444`), `scrypt` passcode hashing, DNS-rebinding-safe SSRF protection (`isPrivateOrReservedIp`, `assertSafeOutboundUrl`, `safeFetch`), and AES-256-GCM provider secret storage.
- `server/taskQueue.ts` — Bounded asynchronous background job manager (`MAX_CONCURRENT_TASKS = 4`, `MAX_QUEUED_TASKS = 50`, `TASK_TIMEOUT_MS = 30000`) with `AbortController` cancellation.
- `server/network/` — Host interface & `/proc/net/dev` RX/TX counters, passive `/proc/net/tcp|udp` sockets, IPv4 CIDR / IPv6 utilities, SSRF-safe DNS/TCP Latency/TLS/HTTP probes, egress IP check, and diagnostic history.
- `server/pcap/` — Pure-Node binary streaming PCAP/PCAPNG dissector (`parsePcapFileStream`) with timeline buckets, flows, DNS/TLS SNI/HTTP extraction, anomaly alerts, and JSON/CSV/HTML exports.
- `server/forensics/` — Non-destructive magic-byte identification, Shannon entropy, multi-hash digests, EXIF (`exifr`), PDF dictionary inspection, ZIP-bomb-safe archive & OOXML parsing, log triage, timeline builder, and binary/line diff comparison.
- `server/system/` — Live non-privileged host OS/CPU/RAM/storage/process/service telemetry plus honest target profiles (`linux`, `macos`, `windows`, `android`).
- `server/dev/` — XML/YAML structural validation, CSPRNG secret generation, SSRF-guarded HTTP inspection, and public GitHub repository inspection.
- `server/visual/`, `server/media/`, `server/osint/` — Visual OCR/ELA/forensics, FFmpeg video/audio/Whisper pipeline, zero-key OSINT lookups, hybrid search, datasets, and investigation projects.
- `server/api.ts` — Consolidated API router with rate limiting, optional Bearer token enforcement & RBAC (`operator` vs `readonly`), plugin SDK & version updates, PDF/HTML/JSON/CSV/TXT/Markdown report rendering, SQLite `VACUUM INTO` backups, and allowlisted `sentool ...` CLI execution.

## 3. Security & Integrity Guarantees

1. **SSRF & DNS-Rebinding Guard**: Outbound fetches and TLS/TCP probes resolve DNS and reject RFC1918, loopback, link-local, CGNAT, cloud metadata (`169.254.169.254`), ULA IPv6, and unsafe redirects.
2. **Read-Only Evidence Preservation & Confinement**: Files uploaded to Vault, Forensics, and PCAP are path-confined inside `data/` and locked read-only (`0o444` on POSIX) so inspection cannot mutate evidence bytes.
3. **Tamper-Evident Evidence Custody Chain**: Every ingest, analysis, verification, export, and deletion event chains via `SHA-256` inside `evidence_custody`.
4. **Remote Access Security**: Open on `127.0.0.1` by default; setting a passcode or `SENTOOL_ACCESS_TOKEN` locks non-loopback requests behind revocable, rotatable, expiring `st_` Bearer tokens kept purely in JS memory on the client.
5. **Verified Backups**: `/api/backup/export` runs `VACUUM INTO` inside `data/tmp/` and streams an atomic snapshot; `/api/backup/verify` validates `PRAGMA integrity_check` and the custody chain.

## 4. Platform Compatibility Matrix (Honest Verification Scope)

| Platform Target | Mode | Test Status | Verified Capabilities & Limitations |
|---|---|---|---|
| **Linux x64/ARM64** | Native Node 22 + SQLite WAL + React SPA | **Verified Tested on Host** | Full `/proc/net/dev` RX/TX, `/proc/net/tcp\|udp`, Forensics, PCAP streaming, OCR, OSINT, FFmpeg (if installed), SQLite backups. |
| **Docker (Alpine Linux)** | Containerized Node 22 + FFmpeg | **Packaged (`Dockerfile`, `docker-compose.yml`)** | Configured for `127.0.0.1:3000`, non-root user `node`, `read_only: true`, `cap_drop: ALL`. |
| **macOS (Intel / Apple Silicon)** | Node 22 Localhost + CI Workflow | **CI Matrix Defined (Not Host-Tested)** | Node/SQLite/OCR/PCAP/Forensics/OSINT/Dev tools run natively; Linux `/proc/net` tables cleanly report unsupported and fall back to `os.networkInterfaces()`. |
| **Windows 10/11 & WSL2** | Node 22 Localhost + CI Workflow | **CI Matrix Defined (Not Host-Tested)** | Node/SQLite/PCAP/Forensics run natively; native `chmod 0444` is best-effort on NTFS and Linux `/proc/net` / `systemctl` require WSL2. |
| **Android (Termux) & Mobile Web** | Responsive Browser / Local Termux | **Viewport Responsive (Native Not Tested)** | WebCrypto & API client work over HTTPS/loopback; raw kernel telemetry & host packet drivers are unavailable inside mobile browsers. |
