# Security Policy & Responsible Use

## Ethical & Authorized Use Notice

SENTOOL is designed exclusively for defensive security operations, authorized OSINT research, passive/offline network capture inspection, digital forensics triage, and local developer workflows. Users must only analyze systems, domains, captures, media, and evidence files they own or have explicit written authorization to inspect.

Forbidden functionality by architecture:
- Arbitrary OS shell injection endpoints
- Unauthorized active exploitation or denial-of-service floods
- Packet injection, MITM credential harvesting, or covert wiretapping
- Dynamic code evaluation (`eval` / `new Function`) in plugin execution
- Unconsented cloud uploads of audio, video, forensic artifacts, or vault secrets

## Built-In Hardening Controls

- **DNS-Rebinding & SSRF Defense** (`server/security.ts`): `assertSafeOutboundUrl()` and `safeFetch()` validate resolved DNS answers against private, loopback, link-local, CGNAT, and metadata IP ranges before opening outbound HTTP/TLS/TCP connections and across every redirect hop.
- **Filesystem Confinement & Read-Only Evidence Preservation**: Uploaded Vault, Visual, Media, PCAP, and Forensic files are sanitized, confined inside `./data/*`, and locked read-only (`chmod 0444` on POSIX).
- **Tamper-Evident Chain of Custody**: `evidence_custody` links every event with cumulative `SHA-256` digests verifiable via `/api/evidence/ledger` and `/api/evidence/:type/:id/verify`.
- **Optional Remote Operator Auth**: Open on `127.0.0.1` loopback by default; revocable `st_` Bearer tokens (`scrypt`-hashed passcodes, SHA-256 hashed DB tokens, expiration, rotation, and revocation) protect non-loopback requests when configured.

## Reporting a Vulnerability

Please open a private security advisory on the repository or contact the maintainers with reproducible steps, affected files/routes, and impact assessment. Do not publish unpatched SSRF, path-traversal, or privilege-escalation PoCs publicly prior to remediation.
