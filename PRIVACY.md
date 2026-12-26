# SENTOOL Privacy & Responsible Use Policy

## Data Storage & Local-First Design
- SENTOOL stores investigations, lookup history, OCR outputs, forensic manifests, and Vault items **locally** in SQLite.
- Optional API provider keys are encrypted at rest with AES-256-GCM and never sent back to the browser in plaintext.
- Local uploaded images are **never** uploaded automatically to external reverse-image search services. External searches run only when you explicitly click a handoff link or enable external text search consent.

## Network & Scraping Boundaries
- SENTOOL queries only public infrastructure records and permitted zero-key APIs.
- SENTOOL **does not** bypass logins, CAPTCHAs, paywalls, rate limits, or anti-bot protections.
- SENTOOL **does not** access private social profiles, private messages, or protected endpoints.
- Outbound lookups automatically block loopback, link-local, and private network ranges.

## Identity Verification Notice
- A username match or HTTP `200` response from a public platform does **not** prove two accounts belong to the same individual. Always verify findings independently before drawing conclusions.
