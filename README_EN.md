# SENTOOL — Universal Intelligence & Security Toolkit (English)

**Tagline:** One Platform. Unlimited Intelligence.  
[हिन्दी में पढ़ें (`README_HI.md`)](./README_HI.md) · [Back to `README.md`](./README.md)

## Overview

SENTOOL is a local-first, online-capable Universal OSINT, Visual Intelligence, Media Analysis, Network Diagnostics, Digital Forensics, and Developer Toolbox built on React, TypeScript, Tailwind CSS, Express, and built-in SQLite (`node:sqlite` WAL).

## Core Features
- **OSINT Recon (Zero-API-Key First)**:
  - **Domain Intel**: DNS, SPF/DMARC/DKIM selectors, TLS certificate inspection, `crt.sh` CT subdomains, `abuse.ch URLhaus` check, plus ThreatFox, AlienVault OTX, and CISA KEV links.
  - **IP & ASN Intel**: Reverse PTR, RDAP registry, passive `Shodan InternetDB` ports/CPEs/CVEs, and `RIPEstat` BGP prefix/origin ASNs.
  - **Username & Profiles**: Public handle checks + `WhatsMyName`, `Sherlock`, `Maigret`, and GitHub Users links. (HTTP `200` alone never proves identity ownership.)
  - **Email & Org**: Syntax validation, MX/SPF/DMARC/DKIM selectors, optional HIBP hook, and official `Have I Been Pwned` / `h8mail` links.
  - **Social Public**: Permitted public JSON checks for GitHub and Reddit, plus direct official browser handoffs for YouTube, X, Instagram, Facebook, LinkedIn, TikTok, and Telegram.
- **Visual Intelligence**: Upload, drag-and-drop, and clipboard paste (`Ctrl+V`). Offline English/Hindi Tesseract OCR, QR/barcode/symbol recognition, EXIF forensics, hashing, and reverse-search handoffs (Google Lens, Bing Visual Search, TinEye, Yandex Images, Wikimedia Commons, Openverse).
- **Network & PCAP**: Interfaces, DNS/HTTP/TLS diagnostics, IPv4/IPv6 helpers, and offline `.pcap` / `.pcapng` streaming analysis.
- **Digital Forensics**: File signatures, SHA-256/SHA-512 hashing, duplicate checks, archive/log/JSON/CSV analysis, and read-only Secure Vault custody records.
- **Tool Explorer & Open-Source Ecosystem**: Built-in modules plus read-only guides for Sherlock, Maigret, SpiderFoot, Recon-ng, theHarvester, h8mail, ExifTool, Tesseract, FFmpeg, and Wireshark/tshark.
- **CLI Helper**: `node scripts/sentool-cli.mjs` (`version`, `doctor`, `health`, `hash`, `start`).

## Offline vs Online Capabilities
- **100% Offline**: Local OCR (`eng`/`hin`), image metadata/hashing, QR/barcode scan, offline PCAP/PCAPNG parsing, forensic hashing/comparison, Developer Toolbox, SQLite workspace, and Vault.
- **Online (Zero Mandatory API Keys)**: Public DNS, RDAP, `crt.sh`, `Shodan InternetDB`, `RIPEstat`, `abuse.ch URLhaus`, GitHub, Reddit, and official browser handoffs.

## Platform Support Matrix
| Platform | Supported Packaging | Notes |
|---|---|---|
| **Web / PWA** | Installable PWA + self-hosted localhost | Verified production build (`dist/`) |
| **Linux / Kali Linux** | `scripts/install-linux.sh`, `.deb` (`scripts/build-deb.sh`), `.tar.gz` | x86_64 & ARM64 via GitHub Actions; AppImage/RPM require extra bundler |
| **Android Termux** | `scripts/install-termux.sh` | Non-root ARM64 localhost server + PWA |
| **Kali NetHunter** | `scripts/install-nethunter.sh` | Non-root ARM64 CLI & localhost mode |
| **Windows 10/11** | Portable `.zip` (`release-windows.yml`) | Signed `.exe`/`.msi` require Tauri/WiX & signing cert |
| **macOS (Intel / Apple Silicon)** | Portable `.tar.gz` (`release-macos.yml`) | Signed `.dmg` requires Apple Developer ID |
| **Android APK / iOS IPA** | PWA ready; `release-apk.yml` checks for native Gradle project | No bare WebView APK (backend needs Node.js 22+ / Termux); signed native apps require Capacitor + SDKs + your own signing keys |
| **Docker** | `Dockerfile` + `docker-compose.yml` | Bound to `127.0.0.1:3000` by default |

> **OCR Language Data**: Local `eng` and `hin` packs live in `data/tessdata/*.traineddata.gz` (copied automatically from `@tesseract.js-data/*` when available; otherwise downloaded by Tesseract.js on first use). Run `node scripts/sentool-cli.mjs doctor` to check local status.

## Limitations & Responsible Use
- Never bypass logins, CAPTCHAs, paywalls, or anti-bot protections.
- Active packet injection, credential interception, and unauthorized scanning are excluded.
- Use strictly for authorized research, defensive security, forensics, and education.
- For installation, updates, uninstall, and troubleshooting, see [`INSTALLATION_EN.md`](./INSTALLATION_EN.md). For build/release steps, see [`BUILD_GUIDE.md`](./BUILD_GUIDE.md).
