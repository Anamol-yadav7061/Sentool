# SENTOOL — Universal Intelligence & Security Toolkit (English)

**Tagline:** One Platform. Unlimited Intelligence.  
[हिन्दी में पढ़ें (`README_HI.md`)](./README_HI.md) · [Back to `README.md`](./README.md)

## What SENTOOL Does

SENTOOL combines public open-source intelligence (OSINT), offline OCR and image forensics, media inspection, network diagnostics, PCAP/PCAPNG analysis, digital forensics, and developer utilities inside one unified workspace.

### Core Modules
- **OSINT Recon**:
  - **Domain Intel**: DNS (A/AAAA/MX/NS/TXT/SOA/CAA), SPF/DMARC/DKIM selectors, TLS certificate metadata, `crt.sh` Certificate Transparency subdomains, plus zero-key `abuse.ch URLhaus` check and ThreatFox / AlienVault OTX / CISA KEV handoffs.
  - **IP & ASN Intel**: Reverse PTR, RDAP registry info, passive `Shodan InternetDB` open ports/CPEs/tags/CVEs, and `RIPEstat` BGP prefix/origin ASN lookup.
  - **Username & Profiles**: Public handle checks plus `WhatsMyName`, `Sherlock`, `Maigret`, and GitHub Users search handoffs. (An HTTP 200 match never proves identity ownership.)
  - **Email & Org**: Syntax validation, MX/SPF/DMARC/DKIM selectors, TLS/RDAP org surface, optional HIBP hook, and official `Have I Been Pwned` / `h8mail` links.
  - **Social Public**: Permitted zero-key JSON checks for GitHub and Reddit plus direct official browser handoffs for YouTube, X, Instagram, Facebook, LinkedIn, TikTok, and Telegram (no logins, no anti-bot bypass).
- **Visual Intelligence**: Drag-and-drop, file upload, and clipboard paste (`Ctrl+V`). Local English/Hindi Tesseract OCR, QR/barcode/symbol scanning, EXIF metadata, perceptual hashing, and reverse-search handoffs (Google Lens, Bing Visual Search, TinEye, Yandex Images, Wikimedia Commons, Openverse).
- **Media Intelligence**: Local keyframe extraction, audio waveform inspection, subtitle cues, and metadata analysis via FFmpeg/ffprobe when available.
- **Network & PCAP**: Interfaces, DNS, HTTP/TLS diagnostics, IPv4/IPv6 helpers, and offline streaming PCAP/PCAPNG packet analysis.
- **Digital Forensics**: File signatures, SHA-256/SHA-512 hashing, duplicate checks, archive/log/JSON/CSV analysis, read-only Vault custody records, and hash-chained integrity verification.
- **Tool Explorer + Open-Source Ecosystem**: Browse built-in modules alongside a curated read-only catalog of Sherlock, Maigret, SpiderFoot, Recon-ng, theHarvester, h8mail, ExifTool, Tesseract, FFmpeg, and Wireshark/tshark.
- **Installable PWA**: Full Web App Manifest, service worker caching, PNG/maskable/iOS icons, and in-app install button.

## Responsible Use

Use SENTOOL strictly for authorized research, defensive security, digital forensics, and learning. Never probe systems without permission or bypass authentication/anti-bot controls.
