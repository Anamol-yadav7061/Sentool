import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import QRCode from 'qrcode';
import { db, logActivity } from '../db.ts';
import {
  resolveInsideDir,
  sanitizeFilename,
  setFileReadOnly,
  unlinkReadOnlyFile,
} from '../security.ts';
import { inspectApkFile, type ApkInspectionResult } from './apkInspector.ts';
import {
  APK_CHUNKS_DIR,
  APK_FILES_DIR,
  APK_ICONS_DIR,
  APK_MAX_UPLOAD_BYTES,
  APK_SCREENSHOTS_DIR,
  APK_STORE_ROOT,
  APK_USER_QUOTA_BYTES,
  initApkDistSchema,
} from './schema.ts';

interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  quotaBytes: number;
  createdAt: string;
}

interface AuthedRequest extends Request {
  apkUser?: AuthUser;
  apkTokenHash?: string;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CHUNK_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_CATEGORIES = [
  'Utilities',
  'Security',
  'OSINT',
  'Developer',
  'Productivity',
  'Education',
  'Communication',
  'Media',
  'Tools',
  'Other',
];

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sha256Text(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function slugify(raw: string): string {
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `app-${crypto.randomBytes(3).toString('hex')}`;
}

function uniqueSlug(name: string): string {
  const base = slugify(name);
  let candidate = base;
  let attempt = 0;
  while (db.prepare(`SELECT 1 FROM apk_apps WHERE slug = ?`).get(candidate)) {
    attempt++;
    candidate = `${base}-${crypto.randomBytes(2).toString('hex')}`;
    if (attempt > 10) break;
  }
  return candidate;
}

function getUserUsedBytes(userId: string): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(v.size_bytes), 0) AS used
       FROM apk_versions v
       INNER JOIN apk_apps a ON a.id = v.app_id
       WHERE a.owner_id = ?`
    )
    .get(userId) as { used: number } | undefined;
  return Number(row?.used || 0);
}

function detectImageMime(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length < 12) return null;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: 'image/png', ext: '.png' };
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  return null;
}

function mapVersionRow(row: Record<string, unknown>, appSlug: string) {
  let securityReport: ApkInspectionResult | Record<string, unknown> = {};
  try {
    securityReport = JSON.parse(String(row.security_report_json || '{}')) as ApkInspectionResult;
  } catch {
    securityReport = {};
  }
  return {
    id: String(row.id),
    appId: String(row.app_id),
    versionName: String(row.version_name),
    versionCode: Number(row.version_code || 1),
    changelog: String(row.changelog || ''),
    originalFileName: String(row.original_file_name),
    sizeBytes: Number(row.size_bytes || 0),
    sha256: String(row.sha256),
    sha512: String(row.sha512),
    securityStatus: String(row.security_status),
    securityReport,
    downloadCount: Number(row.download_count || 0),
    downloadUrl: `/api/apk-hub/download/${encodeURIComponent(appSlug)}/${encodeURIComponent(String(row.id))}`,
    createdAt: String(row.created_at),
  };
}

function mapAppSummary(row: Record<string, unknown>) {
  const slug = String(row.slug);
  const latestRow = db
    .prepare(`SELECT * FROM apk_versions WHERE app_id = ? ORDER BY created_at DESC LIMIT 1`)
    .get(String(row.id)) as Record<string, unknown> | undefined;
  const openReportsRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM apk_reports WHERE app_id = ? AND status = 'open'`)
    .get(String(row.id)) as { cnt: number } | undefined;

  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    ownerName: String(row.owner_name || 'Developer'),
    slug,
    name: String(row.name),
    packageName: String(row.package_name),
    summary: String(row.summary || ''),
    description: String(row.description || ''),
    category: String(row.category || 'Utilities'),
    iconUrl: row.icon_file ? `/api/apk-hub/assets/icons/${encodeURIComponent(String(row.icon_file))}` : null,
    isPublic: Boolean(row.is_public),
    totalDownloads: Number(row.total_downloads || 0),
    openReportsCount: Number(openReportsRow?.cnt || 0),
    latestVersion: latestRow ? mapVersionRow(latestRow, slug) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function cleanupExpiredChunks(): void {
  const nowIso = new Date().toISOString();
  const expired = db
    .prepare(`SELECT id, temp_file_name FROM apk_chunk_uploads WHERE expires_at <= ?`)
    .all(nowIso) as { id: string; temp_file_name: string }[];
  for (const row of expired) {
    try {
      const p = resolveInsideDir(APK_CHUNKS_DIR, row.temp_file_name);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore cleanup error
    }
    db.prepare(`DELETE FROM apk_chunk_uploads WHERE id = ?`).run(row.id);
  }
}

export function createApkHubRouter(): Router {
  initApkDistSchema();
  cleanupExpiredChunks();

  const router = Router();
  const buckets = new Map<string, { count: number; resetAt: number }>();

  const rateLimit = (bucket: string, maxReq: number, windowMs = 60_000) => {
    return (req: Request, res: Response, next: NextFunction) => {
      const ip = req.ip || req.socket.remoteAddress || 'local';
      const key = `${ip}:${bucket}`;
      const now = Date.now();
      const cur = buckets.get(key);
      if (!cur || cur.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
      } else {
        cur.count++;
        if (cur.count > maxReq) {
          res.status(429).json({ error: 'Too many requests. Please wait before trying again.' });
          return;
        }
      }
      if (buckets.size > 1000) {
        for (const [k, v] of buckets.entries()) {
          if (v.resetAt <= now) buckets.delete(k);
        }
      }
      next();
    };
  };

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const authHdr = String(req.headers.authorization || '');
    if (!authHdr.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Sign in required for this action.' });
      return;
    }
    const token = authHdr.slice(7).trim();
    if (!token || token.length < 16) {
      res.status(401).json({ error: 'Invalid session token.' });
      return;
    }
    const tokenHash = sha256Text(token);
    const row = db
      .prepare(
        `SELECT u.id, u.email, u.display_name, u.quota_bytes, u.created_at, s.expires_at
         FROM apk_sessions s
         INNER JOIN apk_users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) as
      | {
          id: string;
          email: string;
          display_name: string;
          quota_bytes: number;
          created_at: string;
          expires_at: string;
        }
      | undefined;

    if (!row || new Date(row.expires_at).getTime() <= Date.now()) {
      if (row) db.prepare(`DELETE FROM apk_sessions WHERE token_hash = ?`).run(tokenHash);
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }

    req.apkUser = {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      quotaBytes: Number(row.quota_bytes),
      createdAt: row.created_at,
    };
    req.apkTokenHash = tokenHash;
    next();
  };

  // --- AUTH ---
  router.post('/auth/register', rateLimit('apk-auth', 15), (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const displayName = String(req.body?.displayName || '').trim().slice(0, 60);
    const password = String(req.body?.password || '');

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (displayName.length < 2) {
      res.status(400).json({ error: 'Display name must be at least 2 characters.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }

    const exists = db.prepare(`SELECT 1 FROM apk_users WHERE email = ?`).get(email);
    if (exists) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const userId = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const now = new Date().toISOString();
    const passHash = hashPassword(password);
    db.prepare(
      `INSERT INTO apk_users (id, email, display_name, password_hash, quota_bytes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(userId, email, displayName, passHash, APK_USER_QUOTA_BYTES, now, now);

    const token = `sapk_${crypto.randomBytes(32).toString('hex')}`;
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    db.prepare(
      `INSERT INTO apk_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`
    ).run(sha256Text(token), userId, now, expiresAt);

    logActivity('info', 'apk-hub', 'Publisher registered', email);
    res.status(201).json({
      token,
      user: {
        id: userId,
        email,
        displayName,
        quotaBytes: APK_USER_QUOTA_BYTES,
        usedBytes: 0,
        createdAt: now,
      },
    });
  });

  router.post('/auth/login', rateLimit('apk-auth', 20), (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const row = db
      .prepare(`SELECT * FROM apk_users WHERE email = ?`)
      .get(email) as
      | {
          id: string;
          email: string;
          display_name: string;
          password_hash: string;
          quota_bytes: number;
          created_at: string;
        }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = `sapk_${crypto.randomBytes(32).toString('hex')}`;
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    db.prepare(
      `INSERT INTO apk_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`
    ).run(sha256Text(token), row.id, now, expiresAt);

    res.json({
      token,
      user: {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        quotaBytes: Number(row.quota_bytes),
        usedBytes: getUserUsedBytes(row.id),
        createdAt: row.created_at,
      },
    });
  });

  router.post('/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
    if (req.apkTokenHash) {
      db.prepare(`DELETE FROM apk_sessions WHERE token_hash = ?`).run(req.apkTokenHash);
    }
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const u = req.apkUser!;
    res.json({
      user: {
        ...u,
        usedBytes: getUserUsedBytes(u.id),
      },
    });
  });

  router.patch('/auth/profile', requireAuth, (req: AuthedRequest, res: Response) => {
    const displayName = String(req.body?.displayName || '').trim().slice(0, 60);
    if (displayName.length < 2) {
      res.status(400).json({ error: 'Display name must be at least 2 characters.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(`UPDATE apk_users SET display_name = ?, updated_at = ? WHERE id = ?`).run(
      displayName,
      now,
      req.apkUser!.id
    );
    res.json({
      user: {
        ...req.apkUser!,
        displayName,
        usedBytes: getUserUsedBytes(req.apkUser!.id),
      },
    });
  });

  // --- PUBLIC MARKETPLACE & DOWNLOADS ---
  router.get('/config', (_req: Request, res: Response) => {
    res.json({
      categories: ALLOWED_CATEGORIES,
      maxUploadBytes: APK_MAX_UPLOAD_BYTES,
      defaultQuotaBytes: APK_USER_QUOTA_BYTES,
      storageBackend: process.env.SENTOOL_APK_STORAGE_BACKEND || 'local-filesystem',
      storageIsolatedOutsideRepo: !APK_STORE_ROOT.startsWith(path.resolve(process.cwd(), 'src')),
    });
  });

  router.get('/apps', (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim();
    const sort = String(req.query.sort || 'recent');

    const clauses = ['a.is_public = 1'];
    const params: (string | number)[] = [];
    if (category && category !== 'All') {
      clauses.push('a.category = ?');
      params.push(category);
    }
    if (q) {
      clauses.push('(LOWER(a.name) LIKE ? OR LOWER(a.package_name) LIKE ? OR LOWER(a.summary) LIKE ?)');
      const pat = `%${q}%`;
      params.push(pat, pat, pat);
    }

    const orderBy =
      sort === 'downloads'
        ? 'a.total_downloads DESC, a.updated_at DESC'
        : sort === 'name'
          ? 'LOWER(a.name) ASC'
          : 'a.updated_at DESC';

    const rows = db
      .prepare(
        `SELECT a.*, u.display_name AS owner_name
         FROM apk_apps a
         INNER JOIN apk_users u ON u.id = a.owner_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY ${orderBy}
         LIMIT 60`
      )
      .all(...params) as unknown as Record<string, unknown>[];

    res.json({
      apps: rows.map(mapAppSummary),
      categories: ALLOWED_CATEGORIES,
    });
  });

  router.get('/apps/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const row = db
      .prepare(
        `SELECT a.*, u.display_name AS owner_name
         FROM apk_apps a
         INNER JOIN apk_users u ON u.id = a.owner_id
         WHERE a.slug = ? AND a.is_public = 1`
      )
      .get(slug) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Application not found or not public.' });
      return;
    }

    const versionRows = db
      .prepare(`SELECT * FROM apk_versions WHERE app_id = ? ORDER BY created_at DESC`)
      .all(String(row.id)) as unknown as Record<string, unknown>[];

    const screenshotRows = db
      .prepare(`SELECT * FROM apk_screenshots WHERE app_id = ? ORDER BY sort_order ASC, created_at ASC`)
      .all(String(row.id)) as unknown as Record<string, unknown>[];

    res.json({
      app: {
        ...mapAppSummary(row),
        versions: versionRows.map((v) => mapVersionRow(v, slug)),
        screenshots: screenshotRows.map((s) => ({
          id: String(s.id),
          url: `/api/apk-hub/assets/screenshots/${encodeURIComponent(String(s.stored_file_name))}`,
          sortOrder: Number(s.sort_order || 0),
        })),
      },
    });
  });

  router.get('/assets/:kind/:fileName', (req: Request, res: Response) => {
    const kind = String(req.params.kind || '');
    const safeName = sanitizeFilename(String(req.params.fileName || ''));
    const baseDir = kind === 'icons' ? APK_ICONS_DIR : kind === 'screenshots' ? APK_SCREENSHOTS_DIR : null;
    if (!baseDir || !safeName) {
      res.status(404).end();
      return;
    }
    let fullPath = '';
    try {
      fullPath = resolveInsideDir(baseDir, safeName);
    } catch {
      res.status(400).end();
      return;
    }
    if (!fs.existsSync(fullPath)) {
      res.status(404).end();
      return;
    }
    const ext = path.extname(safeName).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    fs.createReadStream(fullPath).pipe(res);
  });

  const handleDownload = (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const versionId = req.params.versionId ? String(req.params.versionId) : null;

    const appRow = db
      .prepare(`SELECT id, slug, name FROM apk_apps WHERE slug = ? AND is_public = 1`)
      .get(slug) as { id: string; slug: string; name: string } | undefined;

    if (!appRow) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    const verRow = versionId
      ? (db
          .prepare(`SELECT * FROM apk_versions WHERE id = ? AND app_id = ?`)
          .get(versionId, appRow.id) as Record<string, unknown> | undefined)
      : (db
          .prepare(`SELECT * FROM apk_versions WHERE app_id = ? ORDER BY created_at DESC LIMIT 1`)
          .get(appRow.id) as Record<string, unknown> | undefined);

    if (!verRow) {
      res.status(404).json({ error: 'APK version not found.' });
      return;
    }

    let filePath = '';
    try {
      filePath = resolveInsideDir(APK_FILES_DIR, String(verRow.stored_file_name));
    } catch {
      res.status(400).json({ error: 'Invalid stored file reference.' });
      return;
    }
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'APK file is missing from storage backend.' });
      return;
    }

    const now = new Date().toISOString();
    const ua = String(req.headers['user-agent'] || '').slice(0, 200);
    db.prepare(`UPDATE apk_versions SET download_count = download_count + 1 WHERE id = ?`).run(
      String(verRow.id)
    );
    db.prepare(`UPDATE apk_apps SET total_downloads = total_downloads + 1 WHERE id = ?`).run(appRow.id);
    db.prepare(
      `INSERT INTO apk_downloads (app_id, version_id, downloaded_at, user_agent) VALUES (?, ?, ?, ?)`
    ).run(appRow.id, String(verRow.id), now, ua);

    const downloadName = sanitizeFilename(
      `${appRow.slug}-${String(verRow.version_name).replace(/[^a-zA-Z0-9._-]/g, '_')}.apk`
    );
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Checksum-SHA256', String(verRow.sha256));
    res.setHeader('Content-Length', String(verRow.size_bytes));
    fs.createReadStream(filePath).pipe(res);
  };

  router.get('/download/:slug', rateLimit('apk-dl', 60), handleDownload);
  router.get('/download/:slug/:versionId', rateLimit('apk-dl', 60), handleDownload);

  router.post('/apps/:slug/report', rateLimit('apk-report', 10), (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const reason = String(req.body?.reason || '').trim().slice(0, 80);
    const details = String(req.body?.details || '').trim().slice(0, 1000);
    if (!reason) {
      res.status(400).json({ error: 'Select a reason for your report.' });
      return;
    }

    const appRow = db
      .prepare(`SELECT id, name FROM apk_apps WHERE slug = ?`)
      .get(slug) as { id: string; name: string } | undefined;
    if (!appRow) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    const id = `rpt_${crypto.randomBytes(6).toString('hex')}`;
    const ipHash = sha256Text(String(req.ip || req.socket.remoteAddress || 'unknown')).slice(0, 24);
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO apk_reports (id, app_id, reason, details, reporter_ip_hash, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?)`
    ).run(id, appRow.id, reason, details, ipHash, now);

    logActivity('warning', 'apk-hub', 'Suspicious APK reported', `${appRow.name}: ${reason}`);
    res.status(201).json({ ok: true, reportId: id });
  });

  router.get('/qr', rateLimit('apk-qr', 60), async (req: Request, res: Response) => {
    const targetUrl = String(req.query.url || '').trim();
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'Only http/https URLs are allowed for QR codes.' });
        return;
      }
      const dataUrl = await QRCode.toDataURL(parsed.toString(), {
        width: 280,
        margin: 2,
        color: {
          dark: '#F5F5F5',
          light: '#0D0D0D',
        },
      });
      res.json({ dataUrl, url: parsed.toString() });
    } catch {
      res.status(400).json({ error: 'Invalid URL supplied for QR generation.' });
    }
  });

  // --- AUTHENTICATED PUBLISHER DASHBOARD ---
  router.get('/me/overview', requireAuth, (req: AuthedRequest, res: Response) => {
    const u = req.apkUser!;
    const apps = db
      .prepare(
        `SELECT a.*, u.display_name AS owner_name
         FROM apk_apps a
         INNER JOIN apk_users u ON u.id = a.owner_id
         WHERE a.owner_id = ?
         ORDER BY a.updated_at DESC`
      )
      .all(u.id) as unknown as Record<string, unknown>[];

    const versionCountRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM apk_versions v
         INNER JOIN apk_apps a ON a.id = v.app_id
         WHERE a.owner_id = ?`
      )
      .get(u.id) as { cnt: number };

    const openReportsRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM apk_reports r
         INNER JOIN apk_apps a ON a.id = r.app_id
         WHERE a.owner_id = ? AND r.status = 'open'`
      )
      .get(u.id) as { cnt: number };

    const recentUploads = db
      .prepare(
        `SELECT v.id, a.slug AS app_slug, a.name AS app_name, v.version_name, v.size_bytes,
                v.security_status, v.download_count, v.created_at
         FROM apk_versions v
         INNER JOIN apk_apps a ON a.id = v.app_id
         WHERE a.owner_id = ?
         ORDER BY v.created_at DESC
         LIMIT 25`
      )
      .all(u.id) as unknown as Record<string, unknown>[];

    const usedBytes = getUserUsedBytes(u.id);
    const totalDownloads = apps.reduce((sum, a) => sum + Number(a.total_downloads || 0), 0);

    res.json({
      user: { ...u, usedBytes },
      limits: {
        maxUploadBytes: APK_MAX_UPLOAD_BYTES,
        quotaBytes: u.quotaBytes,
        storageBackend: process.env.SENTOOL_APK_STORAGE_BACKEND || 'local-filesystem',
      },
      stats: {
        appCount: apps.length,
        versionCount: Number(versionCountRow?.cnt || 0),
        totalDownloads,
        openReports: Number(openReportsRow?.cnt || 0),
        usedBytes,
      },
      apps: apps.map(mapAppSummary),
      recentUploads: recentUploads.map((r) => ({
        id: String(r.id),
        appSlug: String(r.app_slug),
        appName: String(r.app_name),
        versionName: String(r.version_name),
        sizeBytes: Number(r.size_bytes),
        securityStatus: String(r.security_status),
        downloadCount: Number(r.download_count),
        createdAt: String(r.created_at),
      })),
    });
  });

  // --- CHUNKED / RESUMABLE APK UPLOAD ---
  router.post('/uploads/init', requireAuth, rateLimit('apk-upload', 20), (req: AuthedRequest, res: Response) => {
    const u = req.apkUser!;
    const fileName = sanitizeFilename(String(req.body?.fileName || 'app.apk'));
    const totalSizeBytes = Number(req.body?.totalSizeBytes || 0);
    const targetAppId = req.body?.targetAppId ? String(req.body.targetAppId) : null;

    if (!fileName.toLowerCase().endsWith('.apk')) {
      res.status(400).json({ error: 'Only .apk files are accepted.' });
      return;
    }
    if (!Number.isFinite(totalSizeBytes) || totalSizeBytes < 22) {
      res.status(400).json({ error: 'Invalid APK file size.' });
      return;
    }
    if (totalSizeBytes > APK_MAX_UPLOAD_BYTES) {
      res.status(413).json({
        error: `APK exceeds server upload limit (${Math.round(APK_MAX_UPLOAD_BYTES / (1024 * 1024))} MB).`,
      });
      return;
    }

    const usedBytes = getUserUsedBytes(u.id);
    if (usedBytes + totalSizeBytes > u.quotaBytes) {
      res.status(413).json({ error: 'Storage quota exceeded. Remove old versions before uploading.' });
      return;
    }

    if (targetAppId) {
      const appRow = db
        .prepare(`SELECT owner_id FROM apk_apps WHERE id = ?`)
        .get(targetAppId) as { owner_id: string } | undefined;
      if (!appRow || appRow.owner_id !== u.id) {
        res.status(403).json({ error: 'You do not own the target application.' });
        return;
      }
    }

    const uploadId = `upl_${crypto.randomBytes(10).toString('hex')}`;
    const tempFileName = `${uploadId}.part`;
    const tempPath = resolveInsideDir(APK_CHUNKS_DIR, tempFileName);
    fs.writeFileSync(tempPath, Buffer.alloc(0));

    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + CHUNK_TTL_MS).toISOString();
    db.prepare(
      `INSERT INTO apk_chunk_uploads (id, user_id, target_app_id, original_file_name, total_size_bytes, received_bytes, temp_file_name, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
    ).run(uploadId, u.id, targetAppId, fileName, totalSizeBytes, tempFileName, now, expiresAt);

    res.status(201).json({
      uploadId,
      receivedBytes: 0,
      totalSizeBytes,
      recommendedChunkBytes: 2 * 1024 * 1024,
    });
  });

  router.patch(
    '/uploads/:uploadId',
    requireAuth,
    express.raw({ type: 'application/octet-stream', limit: '8mb' }),
    (req: AuthedRequest, res: Response) => {
      const uploadId = String(req.params.uploadId || '');
      const row = db
        .prepare(`SELECT * FROM apk_chunk_uploads WHERE id = ? AND user_id = ?`)
        .get(uploadId, req.apkUser!.id) as Record<string, unknown> | undefined;

      if (!row) {
        res.status(404).json({ error: 'Upload session not found.' });
        return;
      }

      const offsetHeader = req.headers['x-upload-offset'];
      const offset = offsetHeader !== undefined ? Number(offsetHeader) : Number(row.received_bytes);
      const chunkBuf = Buffer.isBuffer(req.body)
        ? req.body
        : req.body?.chunkBase64
          ? Buffer.from(String(req.body.chunkBase64), 'base64')
          : null;

      if (!chunkBuf || chunkBuf.length === 0) {
        res.status(400).json({ error: 'Empty upload chunk.' });
        return;
      }
      const received = Number(row.received_bytes);
      const total = Number(row.total_size_bytes);
      if (offset !== received) {
        res.status(409).json({ error: 'Chunk offset mismatch.', expectedOffset: received });
        return;
      }
      if (received + chunkBuf.length > total) {
        res.status(400).json({ error: 'Uploaded data exceeds declared APK size.' });
        return;
      }

      const tempPath = resolveInsideDir(APK_CHUNKS_DIR, String(row.temp_file_name));
      fs.appendFileSync(tempPath, chunkBuf);
      const newReceived = received + chunkBuf.length;
      db.prepare(`UPDATE apk_chunk_uploads SET received_bytes = ? WHERE id = ?`).run(
        newReceived,
        uploadId
      );
      res.json({ uploadId, receivedBytes: newReceived, totalSizeBytes: total });
    }
  );

  router.post('/uploads/:uploadId/complete', requireAuth, async (req: AuthedRequest, res: Response) => {
    const u = req.apkUser!;
    const uploadId = String(req.params.uploadId || '');
    const row = db
      .prepare(`SELECT * FROM apk_chunk_uploads WHERE id = ? AND user_id = ?`)
      .get(uploadId, u.id) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Upload session not found.' });
      return;
    }

    const tempPath = resolveInsideDir(APK_CHUNKS_DIR, String(row.temp_file_name));
    const received = Number(row.received_bytes);
    const total = Number(row.total_size_bytes);
    if (received !== total || !fs.existsSync(tempPath)) {
      res.status(400).json({ error: `Incomplete upload (${received}/${total} bytes received).` });
      return;
    }

    const cleanupTemp = () => {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // ignore
      }
      db.prepare(`DELETE FROM apk_chunk_uploads WHERE id = ?`).run(uploadId);
    };

    const inspection = await inspectApkFile(tempPath);
    if (!inspection.validStructure) {
      cleanupTemp();
      res.status(400).json({
        error: inspection.errors[0] || 'Uploaded file failed APK structure validation.',
        inspection,
      });
      return;
    }

    const ownedConfirmed = Boolean(req.body?.authorizedDistribution);
    if (!ownedConfirmed) {
      cleanupTemp();
      res.status(400).json({
        error: 'Confirm you own or are authorized to distribute this APK.',
      });
      return;
    }

    const targetAppId = row.target_app_id ? String(row.target_app_id) : null;
    const versionName = String(req.body?.versionName || '1.0.0').trim().slice(0, 40) || '1.0.0';
    const versionCode = Math.max(1, Math.floor(Number(req.body?.versionCode || 1)));
    const changelog = String(req.body?.changelog || '').trim().slice(0, 4000);
    const now = new Date().toISOString();

    const storedApkName = `${crypto.randomUUID()}.apk`;
    const destPath = resolveInsideDir(APK_FILES_DIR, storedApkName);
    fs.renameSync(tempPath, destPath);
    setFileReadOnly(destPath);
    db.prepare(`DELETE FROM apk_chunk_uploads WHERE id = ?`).run(uploadId);

    let appId = targetAppId;
    let appSlug = '';

    if (appId) {
      const existing = db
        .prepare(`SELECT id, slug, owner_id FROM apk_apps WHERE id = ?`)
        .get(appId) as { id: string; slug: string; owner_id: string } | undefined;
      if (!existing || existing.owner_id !== u.id) {
        unlinkReadOnlyFile(destPath);
        res.status(403).json({ error: 'Not authorized to update this application.' });
        return;
      }
      appSlug = existing.slug;
      db.prepare(`UPDATE apk_apps SET updated_at = ? WHERE id = ?`).run(now, appId);
    } else {
      const appName = String(req.body?.name || '').trim().slice(0, 80);
      if (appName.length < 2) {
        unlinkReadOnlyFile(destPath);
        res.status(400).json({ error: 'Application name must be at least 2 characters.' });
        return;
      }
      const pkgName =
        String(req.body?.packageName || inspection.packageNameHint || '').trim().slice(0, 120) ||
        `app.${slugify(appName).replace(/-/g, '')}`;
      const summary = String(req.body?.summary || '').trim().slice(0, 180);
      const description = String(req.body?.description || '').trim().slice(0, 8000);
      const category = ALLOWED_CATEGORIES.includes(String(req.body?.category || ''))
        ? String(req.body.category)
        : 'Utilities';
      const isPublic = req.body?.isPublic === false ? 0 : 1;

      appId = `app_${crypto.randomBytes(6).toString('hex')}`;
      appSlug = uniqueSlug(appName);
      db.prepare(
        `INSERT INTO apk_apps (id, owner_id, slug, name, package_name, summary, description, category, is_public, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(appId, u.id, appSlug, appName, pkgName, summary, description, category, isPublic, now, now);
    }

    const versionId = `ver_${crypto.randomBytes(6).toString('hex')}`;
    db.prepare(
      `INSERT INTO apk_versions (id, app_id, version_name, version_code, changelog, original_file_name, stored_file_name, size_bytes, sha256, sha512, security_status, security_report_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      versionId,
      appId,
      versionName,
      versionCode,
      changelog,
      String(row.original_file_name),
      storedApkName,
      inspection.sizeBytes,
      inspection.sha256,
      inspection.sha512,
      inspection.securityStatus,
      JSON.stringify(inspection),
      now
    );

    const appRow = db
      .prepare(`SELECT a.*, u.display_name AS owner_name FROM apk_apps a INNER JOIN apk_users u ON u.id = a.owner_id WHERE a.id = ?`)
      .get(appId) as Record<string, unknown>;

    logActivity('info', 'apk-hub', 'APK version published', `${appSlug} v${versionName}`);
    res.status(201).json({
      app: mapAppSummary(appRow),
      inspection,
      publicUrl: `/apps/${appSlug}`,
    });
  });

  // --- APP MEDIA (ICON & SCREENSHOTS) ---
  router.post('/apps/:appId/media', requireAuth, (req: AuthedRequest, res: Response) => {
    const appId = String(req.params.appId || '');
    const appRow = db
      .prepare(`SELECT * FROM apk_apps WHERE id = ?`)
      .get(appId) as Record<string, unknown> | undefined;

    if (!appRow || String(appRow.owner_id) !== req.apkUser!.id) {
      res.status(403).json({ error: 'Not authorized to modify this application.' });
      return;
    }

    const kind = String(req.body?.kind || 'icon');
    const b64 = String(req.body?.contentBase64 || '');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) {
      res.status(400).json({ error: 'Image must be non-empty and under 5 MB.' });
      return;
    }
    const mimeInfo = detectImageMime(buf);
    if (!mimeInfo) {
      res.status(400).json({ error: 'Only PNG, JPEG, and WEBP images are supported.' });
      return;
    }

    const storedName = `${crypto.randomUUID()}${mimeInfo.ext}`;
    if (kind === 'icon') {
      const dest = resolveInsideDir(APK_ICONS_DIR, storedName);
      fs.writeFileSync(dest, buf);
      if (appRow.icon_file) {
        try {
          const old = resolveInsideDir(APK_ICONS_DIR, String(appRow.icon_file));
          if (fs.existsSync(old)) fs.unlinkSync(old);
        } catch {
          // ignore
        }
      }
      db.prepare(`UPDATE apk_apps SET icon_file = ?, updated_at = ? WHERE id = ?`).run(
        storedName,
        new Date().toISOString(),
        appId
      );
      res.json({ url: `/api/apk-hub/assets/icons/${encodeURIComponent(storedName)}` });
      return;
    }

    if (kind === 'screenshot') {
      const cntRow = db
        .prepare(`SELECT COUNT(*) AS cnt FROM apk_screenshots WHERE app_id = ?`)
        .get(appId) as { cnt: number };
      if (Number(cntRow?.cnt || 0) >= 8) {
        res.status(400).json({ error: 'Maximum 8 screenshots allowed per application.' });
        return;
      }
      const dest = resolveInsideDir(APK_SCREENSHOTS_DIR, storedName);
      fs.writeFileSync(dest, buf);
      const id = `scr_${crypto.randomBytes(6).toString('hex')}`;
      db.prepare(
        `INSERT INTO apk_screenshots (id, app_id, stored_file_name, mime_type, size_bytes, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(id, appId, storedName, mimeInfo.mime, buf.length, Number(cntRow?.cnt || 0), new Date().toISOString());
      res.status(201).json({
        screenshot: {
          id,
          url: `/api/apk-hub/assets/screenshots/${encodeURIComponent(storedName)}`,
          sortOrder: Number(cntRow?.cnt || 0),
        },
      });
      return;
    }

    res.status(400).json({ error: 'Unknown media kind.' });
  });

  // --- UPDATE / DELETE (STRICT OWNER CHECK) ---
  router.patch('/apps/:appId', requireAuth, (req: AuthedRequest, res: Response) => {
    const appId = String(req.params.appId || '');
    const appRow = db
      .prepare(`SELECT * FROM apk_apps WHERE id = ?`)
      .get(appId) as Record<string, unknown> | undefined;
    if (!appRow || String(appRow.owner_id) !== req.apkUser!.id) {
      res.status(403).json({ error: 'Not authorized to modify this application.' });
      return;
    }
    const name = req.body?.name !== undefined ? String(req.body.name).trim().slice(0, 80) : String(appRow.name);
    const summary = req.body?.summary !== undefined ? String(req.body.summary).trim().slice(0, 180) : String(appRow.summary);
    const description =
      req.body?.description !== undefined ? String(req.body.description).trim().slice(0, 8000) : String(appRow.description);
    const category =
      req.body?.category && ALLOWED_CATEGORIES.includes(String(req.body.category))
        ? String(req.body.category)
        : String(appRow.category);
    const isPublic = req.body?.isPublic !== undefined ? (req.body.isPublic ? 1 : 0) : Number(appRow.is_public);
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE apk_apps SET name = ?, summary = ?, description = ?, category = ?, is_public = ?, updated_at = ? WHERE id = ?`
    ).run(name || String(appRow.name), summary, description, category, isPublic, now, appId);

    const updated = db
      .prepare(`SELECT a.*, u.display_name AS owner_name FROM apk_apps a INNER JOIN apk_users u ON u.id = a.owner_id WHERE a.id = ?`)
      .get(appId) as Record<string, unknown>;
    res.json({ app: mapAppSummary(updated) });
  });

  router.delete('/apps/:appId', requireAuth, (req: AuthedRequest, res: Response) => {
    const appId = String(req.params.appId || '');
    const appRow = db
      .prepare(`SELECT * FROM apk_apps WHERE id = ?`)
      .get(appId) as Record<string, unknown> | undefined;
    if (!appRow || String(appRow.owner_id) !== req.apkUser!.id) {
      res.status(403).json({ error: 'Not authorized to delete this application.' });
      return;
    }

    const versions = db
      .prepare(`SELECT stored_file_name FROM apk_versions WHERE app_id = ?`)
      .all(appId) as { stored_file_name: string }[];
    for (const v of versions) {
      try {
        unlinkReadOnlyFile(resolveInsideDir(APK_FILES_DIR, v.stored_file_name));
      } catch {
        // ignore
      }
    }

    const shots = db
      .prepare(`SELECT stored_file_name FROM apk_screenshots WHERE app_id = ?`)
      .all(appId) as { stored_file_name: string }[];
    for (const s of shots) {
      try {
        const p = resolveInsideDir(APK_SCREENSHOTS_DIR, s.stored_file_name);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
    if (appRow.icon_file) {
      try {
        const p = resolveInsideDir(APK_ICONS_DIR, String(appRow.icon_file));
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }

    db.prepare(`DELETE FROM apk_apps WHERE id = ?`).run(appId);
    res.json({ ok: true });
  });

  router.delete('/apps/:appId/versions/:versionId', requireAuth, (req: AuthedRequest, res: Response) => {
    const appId = String(req.params.appId || '');
    const versionId = String(req.params.versionId || '');
    const appRow = db
      .prepare(`SELECT owner_id FROM apk_apps WHERE id = ?`)
      .get(appId) as { owner_id: string } | undefined;
    if (!appRow || appRow.owner_id !== req.apkUser!.id) {
      res.status(403).json({ error: 'Not authorized to delete this version.' });
      return;
    }
    const verRow = db
      .prepare(`SELECT stored_file_name FROM apk_versions WHERE id = ? AND app_id = ?`)
      .get(versionId, appId) as { stored_file_name: string } | undefined;
    if (!verRow) {
      res.status(404).json({ error: 'Version not found.' });
      return;
    }
    try {
      unlinkReadOnlyFile(resolveInsideDir(APK_FILES_DIR, verRow.stored_file_name));
    } catch {
      // ignore
    }
    db.prepare(`DELETE FROM apk_versions WHERE id = ?`).run(versionId);
    res.json({ ok: true });
  });

  return router;
}
