# SENTOOL App Distribution Hub (`App Hub`)

An Android APK upload, inspection, management, sharing, and public download platform integrated with **SENTOOL** — and deployable on its own custom domain with HTTPS.

---

## Key Capabilities

- **Marketplace & Search**: Browse, search, filter by category, and sort published Android apps.
- **Public Download Pages (`/apps/:slug`)**: Every uploaded app receives a shareable web page showing its icon, package name, version, file size, upload date, description, screenshots, download button, SHA-256 checksum, security verification status, release history, and an abuse reporting form.
- **WhatsApp, Telegram & QR Sharing**: Share the **public download page link** on WhatsApp, Telegram, X, system share sheet, clipboard, or via a live scannable QR code. *(SENTOOL never claims to upload raw APK files directly into WhatsApp; it shares the verified public download page URL instead.)*
- **Resumable Chunked APK Uploads**: Drag-and-drop `.apk` uploads in chunks with live progress bar, configurable max size (`SENTOOL_APK_MAX_MB`), and per-user storage quota (`SENTOOL_APK_QUOTA_MB`).
- **Publisher Dashboard**: Register/sign in (salted password hashing, session token stored in JavaScript memory only), manage apps and versions, upload new releases, update icons and up to 8 screenshots, view download counts and upload history, update display name, and delete apps/releases (strictly owner-authorized).
- **APK Security Inspection**:
  - Binary ZIP/APK structure & Central Directory check (`PK\x03\x04`, EOCD bounds, entry limit).
  - Path traversal (`../`, leading `/`, `\`) and high compression ratio (zip-bomb) detection.
  - Presence checks for `AndroidManifest.xml`, `classes.dex`, `resources.arsc`.
  - v1 JAR (`META-INF/*.RSA|DSA|EC`, `.SF`, `MANIFEST.MF`) and v2/v3 (`APK Sig Block 42`) signature detection.
  - Streaming SHA-256 and SHA-512 checksum computation.
  - Optional local antivirus scan if `clamscan` (ClamAV) is installed on the host.
  - Honest status labeling: **never** claims an APK is "100% safe."

---

## Storage & Environment Configuration

APKs, icons, screenshots, and temporary upload chunks are stored **outside Git** (never committed to the repository).

| Variable | Default | Purpose |
| --- | --- | --- |
| `SENTOOL_APK_STORAGE_DIR` | `./data/apk-store` | External persistent directory for APKs and media |
| `SENTOOL_APK_MAX_MB` | `150` | Maximum single APK file size in MB |
| `SENTOOL_APK_QUOTA_MB` | `500` | Cumulative storage quota per publisher account in MB |
| `SENTOOL_APK_STORAGE_BACKEND` | `local-filesystem` | Storage backend label shown in the dashboard |

To keep APKs on object storage (e.g., S3, Cloudflare R2, Backblaze B2, or an attached persistent volume), mount the bucket or volume at `SENTOOL_APK_STORAGE_DIR` or configure your reverse proxy/storage mount on the server.

---

## Standalone Deployment & Custom Domain with HTTPS

Deployment templates are provided in `deploy/apk-hub/`:

- `deploy/apk-hub/render.yaml` — Ready for Render with a persistent disk mounted at `/var/data`.
- `deploy/apk-hub/Caddyfile` — Reverse proxy template for a custom domain (e.g., `apps.yourdomain.com`) with automatic Let's Encrypt HTTPS certificates and 200 MB upload support.
- `deploy/apk-hub/.env.apk-hub.example` — Production environment variable template.
- `.github/workflows/deploy-apk-hub.yml` — Independent CI verification workflow for App Hub changes.

### Quick VPS Steps

1. Clone the repository and run `npm ci && npm run build`.
2. Copy `deploy/apk-hub/.env.apk-hub.example` to `.env` and set `APP_URL=https://apps.yourdomain.com` and `SENTOOL_APK_STORAGE_DIR=/var/lib/sentool-apk-store`.
3. Create the storage directory with restricted permissions (`chmod 700 /var/lib/sentool-apk-store`).
4. Run `node server.ts --prod` under `systemd` or Docker.
5. Point your domain's DNS `A` record to the server and run Caddy with `deploy/apk-hub/Caddyfile` for automatic HTTPS.

---

## Optional ClamAV Malware Scanning

On Debian/Ubuntu servers:

```bash
sudo apt-get install -y clamav
sudo freshclam
```

When `clamscan` is present on `PATH`, SENTOOL App Hub automatically invokes it during APK inspection. When unavailable, uploads clearly note that only built-in structure and signature checks ran.

---

## Ownership & Distribution Policy

Only upload Android applications that you own or have explicit legal permission from the copyright holder to distribute. Suspicious or unauthorized apps can be reported directly from any public download page.
