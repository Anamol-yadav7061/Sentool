![SENTOOL — Animated Banner](./assets/sentool-banner.svg)

# SENTOOL — Universal Intelligence & Security Toolkit

**One Platform. Unlimited Intelligence.**

[![CI](https://img.shields.io/github/actions/workflow/status/Anamol-yadav7061/Sentool/ci.yml?branch=main&label=CI&logo=github&style=for-the-badge)](https://github.com/Anamol-yadav7061/Sentool/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Anamol-yadav7061/Sentool?label=release&style=for-the-badge)](https://github.com/Anamol-yadav7061/Sentool/releases/latest)
[![License](https://img.shields.io/github/license/Anamol-yadav7061/Sentool?style=for-the-badge)](./LICENSE)
[![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-339933?style=for-the-badge&logo=node.js)](https://nodejs.org/)

> 🌐 **Live Website (GitHub Pages):** [anamol-yadav7061.github.io/Sentool](https://anamol-yadav7061.github.io/Sentool/) · 📦 **[Download v1.0.0](https://github.com/Anamol-yadav7061/Sentool/releases/tag/v1.0.0)**
>
> **Language / भाषा:** 🇬🇧 **English (default)** · [🇮🇳 हिन्दी में पढ़ें / Read in Hindi](#हिन्दी-में-पढ़ें--read-in-hindi) · [Full English Guide](./README_EN.md) · [पूर्ण हिन्दी गाइड](./README_HI.md)

![SENTOOL — Verified Build Status](./assets/sentool-status.svg)

## Overview

SENTOOL is a **local-first, online-capable** Universal OSINT, Visual Intelligence, Media Analysis, Network Diagnostics, Digital Forensics, and Developer Toolbox built with **React 19 + TypeScript + Tailwind CSS + Vite PWA** on the frontend and **Express + built-in SQLite (`node:sqlite` WAL)** on the backend.

It is designed to run on your own machine with **zero mandatory API keys**: almost everything works offline, and online lookups use free public sources plus official browser handoffs. All outbound requests pass strict SSRF / private-IP guards, and your investigations, logs and vault stay in a local SQLite database.

## Core Features

| Module | What it does |
|---|---|
| 🕵️ **OSINT Recon** | Domain (DNS, SPF/DMARC/DKIM, TLS, `crt.sh`, `abuse.ch URLhaus`), IP & ASN (PTR, RDAP, Shodan InternetDB, RIPEstat), username/profile checks, email & org selectors, permitted public JSON checks (GitHub, Reddit) + official handoffs for 7 social platforms. |
| 🖼️ **Visual Intelligence** | Drag-drop / upload / `Ctrl+V` paste, offline English & Hindi Tesseract OCR, QR/barcode/symbol detection, EXIF forensics, hashing, and consent-gated reverse-search handoffs (Google Lens, Bing, TinEye, Yandex, Wikimedia Commons, Openverse). |
| 🌐 **Network & PCAP** | Interfaces, DNS/HTTP/TLS diagnostics, IPv4/IPv6 helpers, and offline streaming `.pcap` / `.pcapng` analysis. |
| 🔬 **Digital Forensics** | File signatures, SHA-256/SHA-512 hashing, duplicate detection, archive/log/JSON/CSV analysis, read-only Secure Vault, Investigations, Activity Logs and PDF Report Center. |
| 🛠️ **Developer Toolbox** | Hash/encoding, JSON/Base64, regex/text utilities, terminal, command palette, favorites and plugin workspace. |
| 🔑 **Optional Provider Manager** | No API key required. Add your own free keys in Settings → Providers only if you want extra sources. |
| ⌘ **CLI Helper** | `node scripts/sentool-cli.mjs` → `version`, `doctor`, `health`, `hash`, `start`. |

## Offline vs Online

- **100% Offline**: Local OCR (`eng` / `hin`), image metadata & hashing, QR/barcodes, offline PCAP parsing, forensic hashing/comparison, Developer Toolbox, SQLite workspace and Vault.
- **Online, zero mandatory keys**: Public DNS, RDAP, `crt.sh`, `Shodan InternetDB`, `RIPEstat`, `abuse.ch URLhaus`, GitHub, Reddit, and official browser handoffs.

## Quick Start (English)

Download a ready-to-run package from **[GitHub Releases → v1.0.0](https://github.com/Anamol-yadav7061/Sentool/releases/tag/v1.0.0)**, or run from source (Node.js 22+):

```bash
git clone https://github.com/Anamol-yadav7061/Sentool.git
cd Sentool
npm install --no-audit --no-fund
npm run build
SENTOOL_HOST=127.0.0.1 PORT=3000 npm run start
# Open http://127.0.0.1:3000
```

Platform-specific start:

```bash
# Linux / Kali (.deb)
sudo apt install ./sentool_1.0.0_amd64.deb

# Windows (portable ZIP): unzip → run start-sentool.bat
# Android Termux / Kali NetHunter (ARM64)
bash scripts/install-termux.sh      # or scripts/install-nethunter.sh
# macOS (Apple Silicon): extract .tar.gz → ./start-sentool.command

# Verify any downloaded release asset
sha256sum -c SHA256SUMS.txt
```

## Platform Support Matrix

| Platform | Verified Packaging | Notes |
|---|---|---|
| **Web / PWA** | Installable PWA + self-hosted localhost | Production `dist/` verified |
| **Linux / Kali (x86_64 & ARM64)** | `sentool_1.0.0_amd64.deb`, `sentool_1.0.0_arm64.deb`, `.tar.gz` | `scripts/install-linux.sh`, `scripts/build-deb.sh` |
| **Windows 10/11** | `sentool-1.0.0-windows-portable.zip` | Includes `start-sentool.bat`; signed `.exe`/`.msi` need Tauri/WiX + Authenticode |
| **Android Termux / Kali NetHunter** | `sentool-1.0.0-android-termux-pwa.tar.gz` | Non-root ARM64 localhost server + Chrome/Brave PWA |
| **macOS (Apple Silicon)** | `sentool-1.0.0-macos-arm64.tar.gz` | Includes `start-sentool.command`; signed `.dmg` needs Apple Developer ID |
| **Docker** | `Dockerfile` + `docker-compose.yml` | Bound to `127.0.0.1:3000` by default |
| **Android APK / iOS IPA** | PWA ready; `release-apk.yml` checks for a real Gradle project | No fake bare WebView APK (backend needs Node.js 22+ / Termux); signed native apps require Capacitor + SDKs + your own signing keys |

> **Honest note:** Signed APK/AAB, EXE/MSI and DMG/IPA are **not** fabricated or bundled. Every file in the release is a real, checksum-verified build. See [`BUILD_GUIDE.md`](./BUILD_GUIDE.md) for native signing steps.
>
> **OCR Language Data**: Local `eng` and `hin` packs live in `data/tessdata/*.traineddata.gz` (copied from `@tesseract.js-data/*` when available; otherwise downloaded by Tesseract.js on first use). Check status with `node scripts/sentool-cli.mjs doctor`.

## Documentation Index

- **Installation**: [English](./INSTALLATION_EN.md) | [हिन्दी](./INSTALLATION_HI.md) | [Index](./INSTALLATION.md)
- **User Guide**: [English](./USER_GUIDE_EN.md) | [हिन्दी](./USER_GUIDE_HI.md) | [Index](./USER_GUIDE.md)
- **Build & CI/CD Guide**: [`BUILD_GUIDE.md`](./BUILD_GUIDE.md)
- **Architecture**: [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- **API Guide**: [`API_GUIDE.md`](./API_GUIDE.md)
- **Privacy & Responsible Use**: [`PRIVACY.md`](./PRIVACY.md)
- **Security Policy**: [`SECURITY.md`](./SECURITY.md)
- **Contributing**: [`CONTRIBUTING.md`](./CONTRIBUTING.md)
- **Changelog**: [`CHANGELOG.md`](./CHANGELOG.md)
- **License**: [`LICENSE`](./LICENSE)

## Limitations & Responsible Use

- Never bypass logins, CAPTCHAs, paywalls, or anti-bot protections.
- Active packet injection, credential interception, and unauthorized scanning are excluded.
- Use strictly for authorized research, defensive security, forensics, and education.

---

<details>
<summary>🇮🇳 हिन्दी में पढ़ें / Read in Hindi (click to expand)</summary>

# SENTOOL — यूनिवर्सल इंटेलिजेंस और सिक्योरिटी टूलकिट (हिन्दी)

**टैगलाइन:** One Platform. Unlimited Intelligence.  
[English version](./README_EN.md) · [मुख्य `README.md`](./README.md)

## परिचय

SENTOOL एक **लोकल-फर्स्ट** OSINT, विज़ुअल इंटेलिजेंस, मीडिया विश्लेषण, नेटवर्क डायग्नोस्टिक्स, डिजिटल फॉरेंसिक्स और डेवलपर टूलकिट है। यह React, TypeScript, Tailwind CSS, Express और बिल्ट-इन SQLite (`node:sqlite`) पर बना है। **कोई API key अनिवार्य नहीं** — ज़्यादातर काम ऑफलाइन चलता है, और डेटा आपके डिवाइस पर ही रहता है।

## मुख्य विशेषताएँ
- **OSINT Recon (बिना API Key के)**: Domain (DNS, SPF/DMARC/DKIM, TLS, `crt.sh`, URLhaus), IP & ASN (PTR, RDAP, Shodan InternetDB, RIPEstat), यूज़रनेम/प्रोफ़ाइल, ईमेल जाँच, GitHub/Reddit पब्लिक API और 7 सोशल प्लेटफ़ॉर्म के आधिकारिक लिंक।
- **Visual Intelligence**: अपलोड / ड्रैग-एंड-ड्रॉप / `Ctrl+V`, ऑफलाइन English व हिंदी OCR, QR/बारकोड, EXIF फ़ोरेंसिक, हैशिंग और रिवर्स-सर्च लिंक (Google Lens, Bing, TinEye, Yandex, Wikimedia Commons, Openverse)।
- **Network & PCAP**: इंटरफेस, DNS/HTTP/TLS जाँच और ऑफलाइन `.pcap` / `.pcapng` पैकेट विश्लेषण।
- **Digital Forensics**: फ़ाइल सिग्नेचर, SHA-256/SHA-512 हैश, डुप्लीकेट जाँच, लॉग/JSON/CSV विश्लेषण, रीड-ओनली Secure Vault, Investigations, Activity Logs और PDF रिपोर्ट।
- **Dev Toolbox व CLI**: हैश/एन्कोडिंग, JSON/Base64, Regex, Terminal, Command Palette और `node scripts/sentool-cli.mjs` (`version`, `doctor`, `health`, `hash`, `start`)।

## ऑफलाइन बनाम ऑनलाइन
- **100% ऑफलाइन**: लोकल OCR (`eng`/`hin`), इमेज मेटाडेटा/हैश, QR स्कैन, ऑफलाइन PCAP, फ़ोरेंसिक हैशिंग, डेवलपर टूल्स और SQLite वॉल्ट।
- **ऑनलाइन (बिना अनिवार्य API Key)**: DNS, RDAP, `crt.sh`, `Shodan InternetDB`, `RIPEstat`, `URLhaus`, GitHub, Reddit और आधिकारिक ब्राउज़र लिंक।

## तुरंत कैसे चलाएँ (हिन्दी)

**[GitHub Releases → v1.0.0](https://github.com/Anamol-yadav7061/Sentool/releases/tag/v1.0.0)** से तैयार फ़ाइल डाउनलोड करें, या सोर्स से (Node.js 22+):

```bash
git clone https://github.com/Anamol-yadav7061/Sentool.git
cd Sentool
npm install --no-audit --no-fund
npm run build
SENTOOL_HOST=127.0.0.1 PORT=3000 npm run start
# ब्राउज़र में http://127.0.0.1:3000 खोलें
```

- **Linux / Kali**: `sudo apt install ./sentool_1.0.0_amd64.deb`
- **Windows**: ZIP unzip करें → `start-sentool.bat` चलाएँ
- **Android Termux / NetHunter**: `bash scripts/install-termux.sh`, फिर Chrome/Brave में PWA जोड़ें
- **macOS**: `.tar.gz` निकालें → `./start-sentool.command`
- **verify**: `sha256sum -c SHA256SUMS.txt`

## प्लेटफॉर्म सपोर्ट मैट्रिक्स
| प्लेटफ़ॉर्म | तैयार फ़ाइल | नोट |
|---|---|---|
| **Web / PWA** | PWA + localhost | प्रोडक्शन बिल्ड सत्यापित |
| **Linux / Kali (x86_64, ARM64)** | `.deb` + `.tar.gz` | `scripts/install-linux.sh` |
| **Windows 10/11** | `sentool-1.0.0-windows-portable.zip` | साइन्ड `.exe` के लिए Tauri/WiX + सर्टिफिकेट |
| **Android Termux / NetHunter** | `sentool-1.0.0-android-termux-pwa.tar.gz` | बिना Root, ARM64 localhost + PWA |
| **macOS (Apple Silicon)** | `sentool-1.0.0-macos-arm64.tar.gz` | साइन्ड `.dmg` के लिए Apple Developer ID |
| **Android APK / iOS IPA** | PWA तैयार; `release-apk.yml` रियल Gradle प्रोजेक्ट जाँचता है | नकली WebView APK नहीं; Capacitor + SDK + साइनिंग की चाहिए |

> **ईमानदारी**: साइन्ड APK/EXE/DMG के फर्ज़ी बिन कभी नहीं बनाए गए। रिलीज़ की हर फ़ाइल असली है और `SHA256SUMS.txt` से जाँची जा सकती है।
>
> **OCR डेटा**: `data/tessdata/*.traineddata.gz` में `eng`/`hin` पैक; स्थिति देखें `node scripts/sentool-cli.mjs doctor`।

## दस्तावेज़ / Docs
- **Installation**: [English](./INSTALLATION_EN.md) | [हिन्दी](./INSTALLATION_HI.md)
- **User Guide**: [English](./USER_GUIDE_EN.md) | [हिन्दी](./USER_GUIDE_HI.md)
- **Build & CI/CD**: [`BUILD_GUIDE.md`](./BUILD_GUIDE.md) · **Architecture**: [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- **API Guide**: [`API_GUIDE.md`](./API_GUIDE.md) · **Privacy**: [`PRIVACY.md`](./PRIVACY.md) · **Security**: [`SECURITY.md`](./SECURITY.md)

## सीमाएँ और ज़िम्मेदार उपयोग
- लॉगिन, CAPTCHA या एंटी-बॉट सुरक्षा बायपास नहीं की जाती।
- केवल वैध रिसर्च, डिफेंसिव सिक्योरिटी, फ़ोरेंसिक और शिक्षा के लिए उपयोग करें।

</details>

![SENTOOL — Verified Build Status](./assets/sentool-status.svg)
