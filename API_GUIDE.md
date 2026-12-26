# SENTOOL API Guide

All API routes are served by Express on port `3000` (default localhost-only). Optional remote access tokens use `Authorization: Bearer <token>`.

See also the detailed existing specification in [`docs/API.md`](./docs/API.md).

## Key Zero-Key OSINT Endpoints
- `POST /api/osint/domain` — Body: `{ "domain": "example.org" }`. Returns DNS records, SPF/DMARC/DKIM selectors, TLS metadata, `crt.sh` subdomains, `publicThreatIntel` (URLhaus + ThreatFox / AlienVault OTX / CISA KEV handoffs).
- `POST /api/osint/ip` — Body: `{ "ip": "1.1.1.1" }`. Returns PTR, RDAP, `shodanInternetDb` passive ports/CPEs/vulns, `ripeStat` BGP origin ASNs/prefix, and approximate geo notice.
- `POST /api/osint/username` — Body: `{ "username": "octocat" }`. Returns public handle checks plus `externalToolHandoffs` (`WhatsMyName`, `Sherlock`, `Maigret`, GitHub Users).
- `POST /api/osint/email` — Body: `{ "email": "security@github.com" }`. Returns syntax, MX/SPF/DMARC, `dkimSelectorsFound`, org metadata, optional breach API status, and `officialHandoffs` (`Have I Been Pwned`, `h8mail`).
- `POST /api/osint/social` — Body: `{ "query": "octocat" }`. Checks permitted zero-key public JSON endpoints (`GitHub`, `Reddit`) and prepares official browser handoffs for `YouTube`, `X`, `Instagram`, `Facebook`, `LinkedIn`, `TikTok`, and `Telegram`.
- `GET /api/osint/history` — Returns saved local SQLite lookup history.

## Core Workspace Endpoints
- `GET /api/health` — Backend liveness and SQLite readiness.
- `GET /api/system/info` — Platform, runtime, and installed optional binaries.
- `GET /api/network/interfaces` — Host network interface inventory.
- `GET /api/plugins/sdk` — Plugin SDK metadata and permission boundaries.
- `GET /api/security/auth-status` — Localhost vs optional remote access token mode.
- `POST /api/backup/verify` — Verifies SQLite backup integrity.
