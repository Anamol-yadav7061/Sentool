# SENTOOL Architecture

See also the detailed existing document in [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

## High-Level Layers
1. **Frontend (React 19 + TypeScript + Vite 8 + Tailwind v4 + PWA)**
   - Single-page workspace organized into Core (`OSINT Recon`, `Visual Intel`, `Media Intel`, `Network & PCAP`, `Digital Forensics`, `Dev Toolbox`, `System Intel`, `Tool Explorer`, `Terminal`, `Favorites`) and Workspace (`Investigations`, `Activity Logs`, `Report Center`, `Secure Vault`, `Plugins`, `Notifications`).
   - Installable Progressive Web App via `vite-plugin-pwa`, Web App Manifest, PNG/maskable/iOS icons, and service worker caching (excluding `/api/*` from navigation fallback).
2. **Backend (Express + `node:sqlite` WAL)**
   - Local-first Express server (`server.ts`) mounting modular route groups for OSINT, Visual Intelligence, Media, Network/PCAP, Forensics, DevTools, System, Security, Vault, and Plugins.
   - All outbound HTTP calls route through `safeFetch`, enforcing private-IP/loopback blocking, redirect validation, strict timeouts, and byte limits.
3. **Persistence & Evidence Integrity**
   - SQLite database stored locally in WAL mode with parameterized queries.
   - Encrypted optional API provider credentials at rest using AES-256-GCM.
   - Read-only Vault evidence files with SHA-256/SHA-512 verification and hash-chained custody records.
4. **Zero-API-Key Online Strategy**
   - Directly queries official public zero-key APIs (`crt.sh`, RDAP, `Shodan InternetDB`, `RIPEstat`, `abuse.ch URLhaus`, GitHub, Reddit).
   - Provides honest official browser handoffs for services restricting automated access (`YouTube`, `X`, `Instagram`, `Facebook`, `LinkedIn`, `TikTok`, `Telegram`, `Have I Been Pwned`, `Google Lens`, `Bing Visual Search`, `TinEye`, `Yandex`, `Wikimedia Commons`, `Openverse`).
