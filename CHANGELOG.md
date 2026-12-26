# Changelog

## 1.0.0 — Final Release (Parts 1–4 Complete)

### Part 4 — Network Diagnostics, Digital Forensics, Developer Toolbox, System Intel & Hardening
- **Network Diagnostics & Streaming PCAP**: Added host NIC RX/TX telemetry (`/proc/net/dev` + `os.networkInterfaces()`), passive TCP/UDP socket tables (`/proc/net/tcp|udp`), IPv4 CIDR / IPv6 analyzer, SSRF-safe DNS/TCP Latency/TLS/HTTP diagnostics, on-demand egress IP lookup, diagnostic probe history, streaming descriptor-based PCAP parsing, capture traffic timeline buckets, and authenticated HTML/CSV/JSON exports.
- **Digital Forensics Lab**: Added non-destructive artifact triage (`data/forensics/`, `0o444` read-only mode), magic-byte signatures, Shannon entropy, SHA-256/512/MD5/SHA-1 digests, cross-store duplicate hash scanning, EXIF/PDF/ZIP/OOXML inspection, log severity & IP summaries, timeline reconstruction, binary/line diffing, custody notes, and JSON evidence manifest export.
- **Developer Toolbox**: Added text stats/diff/regex & safe React Markdown renderer, JSON/XML/YAML/CSV validation endpoints & UI, Base64/URL/Unicode/JWT decoding, WebCrypto file integrity checksums, CSPRNG token/UUID generator, offline SVG QR generator (`@zxing/library`) + QR decoder (`jsqr`), and public GitHub repository/release/commit explorer.
- **System Intelligence**: Added live Linux/POSIX host telemetry (CPU cores/load, RAM, mounted storage, processes, services/packages) paired with honest target capability profiles across Linux, macOS, Windows, and Android/Termux.
- **Investigations & Report Center**: Added interactive SVG Entity Relationship Graph (`cards | timeline | graph`) and full PDF (`jsPDF`), HTML, JSON, CSV, TXT, and Markdown report exports with search, project linking, source references, technical notes, and privacy warnings.
- **Plugins, CLI & Security Hardening**: Added plugin version updates, dependency/minVersion checks, SDK endpoint, `sentool ...` allowlisted CLI subcommands, strict origin checks, rate limiting, revocable/rotatable remote `st_` Bearer tokens, atomic `VACUUM INTO` SQLite backups, `Dockerfile`, `docker-compose.yml`, and GitHub Actions CI/Release workflows.

### Parts 1–3 — Foundation, Visual Intelligence, Media & OSINT Intelligence
- Established Express + `node:sqlite` WAL core, SSRF-safe `safeFetch`, bounded background task queue, hash-chained `evidence_custody` ledger, Visual Intelligence OCR (`eng`/`hin`) + ELA/symbols/EXIF redaction, FFmpeg video/audio + subtitle extraction + local Whisper client, public OSINT lookups, encrypted provider keys, hybrid search, CSV/JSON datasets, and offline PCAP/PCAPNG dissector.
