# SENTOOL Plugin SDK & Isolation Specification

SENTOOL executes plugins strictly without `eval()`, `new Function()`, or arbitrary shell access.

## Supported Plugin Kinds

1. `builtin` — Native server-side adapter plugins (`plugin.local-crypto`, `plugin.offline-cidr`, etc.).
2. `local-transform` — Sandboxed declarative pipelines processed synchronously on input strings:
   - `extract-iocs`: Extracts IPv4, domains, URLs, emails, and SHA-256/SHA-1/MD5 digests
   - `hash-bundle`: Returns MD5, SHA-1, SHA-256, and SHA-512
   - `base64-encode` / `base64-decode`: UTF-8 Base64 codecs
   - `cidr-summary`: IPv4 CIDR network/broadcast/usable host calculation
   - `regex-filter`: ReDoS-bounded line/pattern matcher
3. `local-http-worker` — Delegates JSON payload (`{ pluginId, permissions, input }`) via `safeFetch()` (`allowLoopback: true`, SSRF private cloud metadata guards enforced).

## Compatibility & Lifecycle Endpoints

- `GET /api/plugins/sdk` — Machine-readable SDK specification, allowed permissions, and manifest example.
- `POST /api/plugins` — Validates `name`, `version`, `minVersion`, `dependencies`, `kind`, and `permissions`, verifying declared dependency IDs exist before installation.
- `POST /api/plugins/:id/update` — Updates plugin `version`, `description`, and `changelog` while auditing compatibility against platform version `1.0.0`.
- `PATCH /api/plugins/:id` — Enables or disables runtime execution; disabled plugins return `HTTP 409`.
- `POST /api/plugins/:id/execute` — Executes enabled compatible plugins with runtime permission checks.
