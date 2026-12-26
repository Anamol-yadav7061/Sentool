import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { jsPDF } from 'jspdf';
import {
  DB_PATH,
  appendCustodyEvent,
  db,
  getSetting,
  getSqliteFileSize,
  getTableCount,
  listRemoteTokens,
  logActivity,
  mintRemoteToken,
  revokeRemoteToken,
  rotateRemoteToken,
  setSetting,
  upsertLocalIndex,
  verifyCustodyChain,
  verifyRemoteToken,
} from './db.ts';
import {
  FORENSICS_DIR,
  MEDIA_DIR,
  PCAP_DIR,
  TMP_DIR,
  VAULT_DIR,
  computeDigests,
  decodeJwtUnverified,
  extractIocs,
  hashPasscode,
  isLoopbackAddress,
  isLoopbackHttpUrl,
  isValidOutboundHttpUrl,
  parseIpv4Cidr,
  resolveInsideDir,
  safeFetch,
  sanitizeFilename,
  setFileReadOnly,
  sha256Buffer,
  unlinkReadOnlyFile,
  verifyPasscode,
} from './security.ts';
import {
  cancelTask,
  enqueueToolTask,
  getJobQueueMetrics,
  mapTaskRow,
  mapToolRow,
  type TaskRow,
  type ToolRow,
} from './taskQueue.ts';
import { createVisualRouter } from './visual/routes.ts';
import { getInstalledLanguages } from './visual/ocrEngine.ts';
import { resolveVisualFile } from './visual/imageUtils.ts';
import { createMediaRouter } from './media/routes.ts';
import { getWhisperJobMetrics } from './media/whisperClient.ts';
import { createOsintRouter } from './osint/routes.ts';
import { createPcapRouter } from './pcap/routes.ts';
import { getHostNetworkInterfaces } from './network/diagnostics.ts';
import { createNetworkDiagnosticsRouter as createNetworkRouter } from './network/routes.ts';
import { createForensicsRouter } from './forensics/routes.ts';
import { collectSystemSnapshot, createSystemRouter } from './system/routes.ts';
import { createDevRouter } from './dev/routes.ts';
import { createApkHubRouter } from './apkdist/routes.ts';

function detectBinary(cmd: string): boolean {
  try {
    execFileSync(cmd, ['-version'], { stdio: 'ignore', timeout: 800 });
    return true;
  } catch {
    try {
      execFileSync(cmd, ['--version'], { stdio: 'ignore', timeout: 800 });
      return true;
    } catch {
      return false;
    }
  }
}

function getAdapters() {
  const hasFfmpeg = detectBinary('ffmpeg');
  const hasTesseract = detectBinary('tesseract');
  const hasPython = detectBinary('python3');
  const hasTshark = detectBinary('tshark');
  return [
    {
      id: 'local-node',
      name: 'Node.js Local Engine',
      available: true,
      mode: process.version,
      note: 'Active localhost API, PCAP binary dissector, and SQLite engine.',
    },
    {
      id: 'sqlite',
      name: 'SQLite Database',
      available: true,
      mode: 'node:sqlite (WAL)',
      note: `Persistent storage at data/${DB_PATH.split(/[\\/]/).pop()}.`,
    },
    {
      id: 'tshark',
      name: 'Wireshark tshark CLI',
      available: hasTshark,
      mode: hasTshark ? 'binary available' : 'not installed (built-in parser active)',
      note: hasTshark
        ? 'External tshark dissector binary available alongside native parser.'
        : 'tshark binary absent; SENTOOL built-in binary .pcap/.pcapng dissector handles offline analysis.',
    },
    {
      id: 'python-fastapi',
      name: 'Python FastAPI Worker',
      available: false,
      mode: hasPython ? 'python3 detected · bridge inactive' : 'not installed',
      note: 'Optional local Python worker bridge.',
    },
    {
      id: 'ffmpeg',
      name: 'FFmpeg Media Adapter',
      available: hasFfmpeg,
      mode: hasFfmpeg ? 'binary available' : 'not installed',
      note: hasFfmpeg
        ? 'Video metadata, frame/scene extraction, audio waveform & subtitle extraction active.'
        : 'Install FFmpeg to enable Video & Audio Intelligence modules.',
    },
    {
      id: 'local-ocr',
      name: 'Local OCR Engine',
      available: hasTesseract || getInstalledLanguages().length > 0,
      mode:
        getInstalledLanguages().length > 0
          ? `tesseract.js (${getInstalledLanguages().join('+')})`
          : hasTesseract
            ? 'tesseract available'
            : 'not installed',
      note:
        getInstalledLanguages().length > 0
          ? 'Offline English & Hindi OCR active via bundled traineddata.'
          : 'Install Tesseract to enable local OCR indexing.',
    },
    {
      id: 'tauri-rust',
      name: 'Tauri / Rust Native Shell',
      available: false,
      mode: 'browser / localhost mode',
      note: 'Desktop native permissions are inactive in web runtime.',
    },
  ];
}

export function buildHealthPayload(boundHost: string, boundPort: number) {
  let dbOk = true;
  let tableCount = 0;
  try {
    tableCount = getTableCount();
  } catch {
    dbOk = false;
  }
  const mem = process.memoryUsage();
  return {
    status: dbOk ? 'ok' : 'degraded',
    app: 'SENTOOL',
    version: '1.0.0-foundation',
    uptimeSeconds: Math.round(process.uptime()),
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    boundHost,
    boundPort,
    database: {
      engine: 'SQLite (node:sqlite WAL)',
      file: DB_PATH.split(/[\\/]/).pop() || 'sentool.db',
      ok: dbOk,
      tableCount,
    },
    memory: {
      rssBytes: mem.rss,
      heapUsedBytes: mem.heapUsed,
      heapTotalBytes: mem.heapTotal,
    },
    adapters: getAdapters(),
    timestamp: new Date().toISOString(),
  };
}

function getVaultStats() {
  let totalBytes = 0;
  let count = 0;
  try {
    const rows = db.prepare(`SELECT size_bytes FROM vault_files`).all() as { size_bytes: number }[];
    count = rows.length;
    totalBytes = rows.reduce((sum, r) => sum + r.size_bytes, 0);
  } catch {
    // ignore
  }
  return { totalBytes, count };
}

function mapReportRow(row: {
  id: string;
  title: string;
  summary: string;
  category: string;
  tool_id: string | null;
  task_id: string | null;
  project_id?: string | null;
  source_refs_json?: string;
  technical_notes?: string;
  privacy_warning?: string;
  content_json: string;
  format: string;
  created_at: string;
}) {
  let sourceRefs: string[] = [];
  if (row.source_refs_json) {
    try {
      sourceRefs = JSON.parse(row.source_refs_json) as string[];
    } catch {
      sourceRefs = [];
    }
  }
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    category: row.category,
    toolId: row.tool_id,
    taskId: row.task_id,
    projectId: row.project_id ?? null,
    sourceRefs,
    technicalNotes: row.technical_notes ?? '',
    privacyWarning: row.privacy_warning || 'Internal local workspace report. Review before external distribution.',
    content: JSON.parse(row.content_json) as Record<string, unknown>,
    format: row.format as 'json' | 'markdown' | 'html' | 'csv' | 'txt' | 'pdf',
    createdAt: row.created_at,
  };
}

interface PluginManifest {
  kind: 'builtin' | 'local-transform' | 'local-http-worker';
  transform?: 'extract-iocs' | 'hash-bundle' | 'base64-encode' | 'base64-decode' | 'cidr-summary' | 'regex-filter';
  workerUrl?: string;
  inputHint?: string;
}

const ALLOWED_PLUGIN_PERMS = new Set([
  'filesystem:read',
  'filesystem:write',
  'network:outbound',
  'network:passive',
  'process:exec',
  'media:decode',
  'ocr:local',
  'system:info',
]);

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

const SENTOOL_PLATFORM_VERSION = '1.0.0';

function mapPluginRow(row: {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  enabled: number;
  permissions_json: string;
  runtime: string;
  manifest_json?: string;
  min_version?: string;
  dependencies_json?: string;
  changelog?: string;
  installed_at: string;
}) {
  let manifest: PluginManifest = { kind: 'builtin' };
  if (row.manifest_json && row.manifest_json !== '{}') {
    try {
      manifest = JSON.parse(row.manifest_json) as PluginManifest;
    } catch {
      manifest = { kind: 'builtin' };
    }
  }
  let dependencies: string[] = [];
  if (row.dependencies_json) {
    try {
      dependencies = JSON.parse(row.dependencies_json) as string[];
    } catch {
      dependencies = [];
    }
  }
  const minVersion = row.min_version || '1.0.0';
  const compatible = compareSemver(SENTOOL_PLATFORM_VERSION, minVersion) >= 0;
  return {
    id: row.id,
    name: row.name,
    version: row.version,
    author: row.author,
    description: row.description,
    enabled: Boolean(row.enabled),
    permissions: JSON.parse(row.permissions_json) as string[],
    runtime: row.runtime,
    manifest,
    minVersion,
    dependencies,
    changelog: row.changelog || '',
    compatible,
    installedAt: row.installed_at,
  };
}

function mapProviderRow(row: {
  id: string;
  name: string;
  modality: string;
  scope: string;
  enabled: number;
  endpoint_url: string;
  requires_api_key: number;
  status: string;
  note: string;
}) {
  return {
    id: row.id,
    name: row.name,
    modality: row.modality,
    scope: row.scope,
    enabled: Boolean(row.enabled),
    endpointUrl: row.endpoint_url,
    requiresApiKey: Boolean(row.requires_api_key),
    status: row.status,
    note: row.note,
  };
}

export function createApiRouter(boundHost: string, boundPort: number): Router {
  const router = Router();

  // Fixed-window API rate limiter per IP + route bucket
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  router.use((req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'local';
    const isAuthRoute = req.path === '/security/login' || req.path === '/security/configure-passcode';
    const maxReq = isAuthRoute ? 20 : 240;
    const windowMs = 60_000;
    const key = `${ip}:${isAuthRoute ? 'auth' : 'api'}`;
    const now = Date.now();
    const cur = rateBuckets.get(key);
    if (!cur || cur.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    } else {
      cur.count++;
      if (cur.count > maxReq) {
        res.status(429).json({ error: 'Rate limit exceeded. Wait before retrying.' });
        return;
      }
    }
    if (rateBuckets.size > 500) {
      for (const [k, v] of rateBuckets.entries()) {
        if (v.resetAt <= now) rateBuckets.delete(k);
      }
    }
    next();
  });

  // Optional Remote Access Token & Passcode Gate
  const isRemoteAuthConfigured = () => {
    const envToken = (process.env.SENTOOL_ACCESS_TOKEN || '').trim();
    const passHash = getSetting('accessPasscodeHash', '').trim();
    const activeDbTokens = listRemoteTokens().filter((t) => t.active).length;
    return {
      envTokenConfigured: Boolean(envToken),
      passcodeConfigured: Boolean(passHash),
      activeDbTokens,
      protected: Boolean(envToken || passHash),
    };
  };

  router.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.path === '/health' ||
      req.path === '/security/auth-status' ||
      req.path === '/security/login' ||
      req.path.startsWith('/apk-hub')
    ) {
      next();
      return;
    }

    const status = isRemoteAuthConfigured();
    if (!status.protected) {
      next();
      return;
    }

    const remoteAddr = req.ip || req.socket.remoteAddress;
    const enforceLocal = process.env.SENTOOL_ENFORCE_LOCAL_AUTH === 'true';
    const forwardedFor = req.headers['x-forwarded-for'];
    const isDirectLoopback = isLoopbackAddress(remoteAddr) && !forwardedFor;
    if (isDirectLoopback && !enforceLocal) {
      next();
      return;
    }

    const authHdr = String(req.headers.authorization || '');
    const bearer = authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : '';
    if (!bearer) {
      res.status(401).json({
        error: 'Remote access token required.',
        authRequired: true,
      });
      return;
    }

    const envToken = (process.env.SENTOOL_ACCESS_TOKEN || '').trim();
    if (envToken && bearer.length === envToken.length && crypto.timingSafeEqual(Buffer.from(bearer), Buffer.from(envToken))) {
      next();
      return;
    }

    const check = verifyRemoteToken(bearer);
    if (!check.valid) {
      res.status(401).json({
        error: check.reason || 'Invalid or expired access token.',
        authRequired: true,
      });
      return;
    }

    if (check.scope === 'readonly' && req.method !== 'GET') {
      res.status(403).json({ error: 'Token scope "readonly" does not permit mutations.' });
      return;
    }

    next();
  });

  // Security Auth Status, Passcode Setup, Token Issue / Rotation / Revocation
  router.get('/security/auth-status', (req: Request, res: Response) => {
    const status = isRemoteAuthConfigured();
    const remoteAddr = req.ip || req.socket.remoteAddress;
    const isLoopback = isLoopbackAddress(remoteAddr) && !req.headers['x-forwarded-for'];
    const authHdr = String(req.headers.authorization || '');
    const bearer = authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : '';
    let authenticated = !status.protected || (isLoopback && process.env.SENTOOL_ENFORCE_LOCAL_AUTH !== 'true');
    if (!authenticated && bearer) {
      const envToken = (process.env.SENTOOL_ACCESS_TOKEN || '').trim();
      if (envToken && bearer.length === envToken.length && crypto.timingSafeEqual(Buffer.from(bearer), Buffer.from(envToken))) {
        authenticated = true;
      } else {
        authenticated = verifyRemoteToken(bearer).valid;
      }
    }
    res.json({
      ...status,
      isLoopback,
      authenticated,
      enforceLocalAuth: process.env.SENTOOL_ENFORCE_LOCAL_AUTH === 'true',
      tempFilesCleanedOnBoot: true,
    });
  });

  router.post('/security/configure-passcode', (req: Request, res: Response) => {
    const passcode = String(req.body?.passcode || '').trim();
    const disable = Boolean(req.body?.disable);
    if (disable) {
      setSetting('accessPasscodeHash', '');
      logActivity('warning', 'security', 'Remote passcode disabled', 'Operator disabled passcode protection.');
      res.json({ configured: false });
      return;
    }
    if (passcode.length < 8) {
      res.status(400).json({ error: 'Operator passcode must be at least 8 characters.' });
      return;
    }
    setSetting('accessPasscodeHash', hashPasscode(passcode));
    const minted = mintRemoteToken('Initial Operator Session', 24, 'operator');
    logActivity('info', 'security', 'Remote passcode configured', 'Scrypt passcode hash saved and initial Bearer token minted.');
    res.json({ configured: true, token: minted.token, plainTextToken: minted.plainTextToken });
  });

  router.post('/security/login', (req: Request, res: Response) => {
    const passcode = String(req.body?.passcode || '').trim();
    const envToken = (process.env.SENTOOL_ACCESS_TOKEN || '').trim();
    const passHash = getSetting('accessPasscodeHash', '').trim();
    const ttlHours = Math.min(168, Math.max(1, Number(req.body?.ttlHours || 24)));

    if (!passHash && !envToken) {
      res.status(400).json({ error: 'No passcode or SENTOOL_ACCESS_TOKEN is configured.' });
      return;
    }

    const okPass = passHash ? verifyPasscode(passcode, passHash) : false;
    const okEnv =
      envToken && passcode.length === envToken.length
        ? crypto.timingSafeEqual(Buffer.from(passcode), Buffer.from(envToken))
        : false;
    if (!okPass && !okEnv) {
      logActivity('warning', 'security', 'Failed login attempt', 'Invalid operator passcode or access token supplied.');
      res.status(401).json({ error: 'Invalid passcode or access token.' });
      return;
    }

    const minted = mintRemoteToken('Browser Session', ttlHours, 'operator');
    logActivity('info', 'security', 'Operator authenticated', `Issued expiring session token (${ttlHours}h TTL).`);
    res.json({ token: minted.token, plainTextToken: minted.plainTextToken });
  });

  router.get('/security/tokens', (_req: Request, res: Response) => {
    res.json({ tokens: listRemoteTokens() });
  });

  router.post('/security/tokens', (req: Request, res: Response) => {
    const label = String(req.body?.label || 'Scoped API Token').trim();
    const ttlHours = Math.min(24 * 90, Math.max(1 / 60, Number(req.body?.ttlHours || 24)));
    const scope = req.body?.scope === 'readonly' ? 'readonly' : 'operator';
    const minted = mintRemoteToken(label, ttlHours, scope);
    logActivity('info', 'security', `Minted remote token: ${minted.token.label}`, `Scope=${scope}, TTL=${ttlHours}h`);
    res.status(201).json(minted);
  });

  router.post('/security/tokens/:id/rotate', (req: Request, res: Response) => {
    const ttlHours = Math.min(24 * 90, Math.max(1 / 60, Number(req.body?.ttlHours || 24)));
    const rotated = rotateRemoteToken(req.params.id, ttlHours);
    if (!rotated) {
      res.status(404).json({ error: 'Token not found.' });
      return;
    }
    logActivity('info', 'security', `Rotated token ${req.params.id}`, `Previous token revoked; new token ${rotated.token.tokenPrefix}... active.`);
    res.json(rotated);
  });

  router.post('/security/tokens/:id/revoke', (req: Request, res: Response) => {
    const ok = revokeRemoteToken(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Token not found.' });
      return;
    }
    logActivity('warning', 'security', `Revoked token ${req.params.id}`, 'Token immediately invalidated.');
    res.json({ revoked: true, id: req.params.id });
  });

  // Database Backup & Recovery Verification
  router.post('/backup/verify', (_req: Request, res: Response) => {
    const integrity = db.prepare(`PRAGMA integrity_check`).get() as { integrity_check: string };
    const custody = verifyCustodyChain();
    res.json({
      sqliteIntegrity: integrity.integrity_check,
      sqliteHealthy: integrity.integrity_check === 'ok',
      custody,
      dbFile: path.basename(DB_PATH),
      dbBytes: getSqliteFileSize(),
      checkedAt: new Date().toISOString(),
    });
  });

  router.post('/backup/export', (_req: Request, res: Response) => {
    const stamp = Date.now();
    const tmpName = `sentool-backup-${stamp}.db`;
    const tmpPath = resolveInsideDir(TMP_DIR, tmpName);
    try {
      const escaped = tmpPath.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${escaped}';`);
      // Verify the freshly exported backup SQLite integrity before returning it
      const verifyDb = new DatabaseSync(tmpPath, { readOnly: true });
      let check = 'unknown';
      try {
        check = (verifyDb.prepare(`PRAGMA integrity_check`).get() as { integrity_check: string }).integrity_check;
      } finally {
        verifyDb.close();
      }
      if (check !== 'ok') {
        throw new Error(`Backup integrity check failed: ${check}`);
      }
      const bytes = fs.readFileSync(tmpPath);
      logActivity('info', 'backup', 'Verified SQLite backup snapshot created', `Size: ${bytes.byteLength} bytes`);
      res.setHeader('Content-Type', 'application/x-sqlite3');
      res.setHeader('Content-Disposition', `attachment; filename="sentool-backup-${stamp}.db"`);
      res.send(bytes);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Backup export failed.' });
    } finally {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
    }
  });

  router.use('/visual', createVisualRouter());
  router.use('/media', createMediaRouter());
  router.use('/pcap', createPcapRouter());
  router.use('/network', createNetworkRouter());
  router.use('/forensics', createForensicsRouter());
  router.use('/system', createSystemRouter());
  router.use('/dev', createDevRouter());
  router.use('/apk-hub', createApkHubRouter());
  router.use('/', createOsintRouter());

  router.get('/health', (_req: Request, res: Response) => {
    res.json(buildHealthPayload(boundHost, boundPort));
  });

  router.get('/overview', (_req: Request, res: Response) => {
    const tools = (db.prepare(`SELECT * FROM tools ORDER BY is_favorite DESC, name ASC`).all() as unknown as ToolRow[]).map(
      mapToolRow
    );
    const recentTools = (
      db
        .prepare(`SELECT * FROM tools WHERE last_used_at IS NOT NULL ORDER BY last_used_at DESC LIMIT 5`)
        .all() as unknown as ToolRow[]
    ).map(mapToolRow);
    const favoriteTools = tools.filter((t) => t.isFavorite);

    const activeTasks = (
      db
        .prepare(`SELECT * FROM tasks WHERE status IN ('queued', 'running') ORDER BY created_at DESC LIMIT 10`)
        .all() as unknown as TaskRow[]
    ).map(mapTaskRow);
    const recentTasks = (
      db.prepare(`SELECT * FROM tasks ORDER BY created_at DESC LIMIT 8`).all() as unknown as TaskRow[]
    ).map(mapTaskRow);

    const totalTasks = (db.prepare(`SELECT COUNT(*) AS cnt FROM tasks`).get() as { cnt: number }).cnt;
    const reports = (
      db.prepare(`SELECT * FROM reports ORDER BY created_at DESC LIMIT 5`).all() as Array<
        Parameters<typeof mapReportRow>[0]
      >
    ).map(mapReportRow);
    const totalReports = (db.prepare(`SELECT COUNT(*) AS cnt FROM reports`).get() as { cnt: number }).cnt;
    const plugins = (
      db.prepare(`SELECT * FROM plugins ORDER BY enabled DESC, name ASC`).all() as Array<
        Parameters<typeof mapPluginRow>[0]
      >
    ).map(mapPluginRow);
    const unreadNotifications = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM notifications WHERE is_read = 0`).get() as { cnt: number }
    ).cnt;
    const recentActivity = db
      .prepare(`SELECT * FROM activity_logs ORDER BY id DESC LIMIT 10`)
      .all() as Array<{
        id: number;
        level: string;
        category: string;
        event: string;
        detail: string;
        tool_id: string | null;
        created_at: string;
      }>;
    const vaultFiles = (db.prepare(`SELECT COUNT(*) AS cnt FROM vault_files`).get() as { cnt: number }).cnt;

    res.json({
      health: buildHealthPayload(boundHost, boundPort),
      counts: {
        toolsTotal: tools.length,
        toolsReady: tools.filter((t) => t.status === 'ready').length,
        toolsPlanned: tools.filter((t) => t.status !== 'ready').length,
        favorites: favoriteTools.length,
        activeTasks: activeTasks.length,
        totalTasks,
        reports: totalReports,
        pluginsEnabled: plugins.filter((p) => p.enabled).length,
        pluginsTotal: plugins.length,
        unreadNotifications,
        vaultFiles,
      },
      recentTools,
      favoriteTools,
      activeTasks,
      recentTasks,
      recentReports: reports,
      plugins,
      recentActivity: recentActivity.map((a) => ({
        id: a.id,
        level: a.level,
        category: a.category,
        event: a.event,
        detail: a.detail,
        toolId: a.tool_id,
        createdAt: a.created_at,
      })),
    });
  });

  // Tools
  router.get('/tools', (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim();
    const status = String(req.query.status || '').trim();
    const favoritesOnly = req.query.favorites === 'true';

    let rows = (db.prepare(`SELECT * FROM tools ORDER BY is_favorite DESC, name ASC`).all() as unknown as ToolRow[]).map(
      mapToolRow
    );
    if (category && category !== 'All') {
      rows = rows.filter((t) => t.category === category);
    }
    if (status && status !== 'all') {
      rows = rows.filter((t) => t.status === status);
    }
    if (favoritesOnly) {
      rows = rows.filter((t) => t.isFavorite);
    }
    if (q) {
      rows = rows.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          t.id.toLowerCase().includes(q) ||
          t.runtime.toLowerCase().includes(q)
      );
    }
    res.json({ tools: rows });
  });

  router.get('/tools/:id', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM tools WHERE id = ?`).get(req.params.id) as unknown as ToolRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Tool not found.' });
      return;
    }
    const recentTasks = (
      db
        .prepare(`SELECT * FROM tasks WHERE tool_id = ? ORDER BY created_at DESC LIMIT 8`)
        .all(row.id) as unknown as TaskRow[]
    ).map(mapTaskRow);
    res.json({ tool: mapToolRow(row), recentTasks });
  });

  router.post('/tools/:id/favorite', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM tools WHERE id = ?`).get(req.params.id) as unknown as ToolRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Tool not found.' });
      return;
    }
    const nextVal = row.is_favorite ? 0 : 1;
    db.prepare(`UPDATE tools SET is_favorite = ? WHERE id = ?`).run(nextVal, row.id);
    logActivity(
      'info',
      'tools',
      nextVal ? `Pinned tool: ${row.name}` : `Unpinned tool: ${row.name}`,
      `Favorite state updated in SQLite.`,
      row.id
    );
    const updated = db.prepare(`SELECT * FROM tools WHERE id = ?`).get(row.id) as unknown as ToolRow;
    res.json({ tool: mapToolRow(updated) });
  });

  router.post('/tools/:id/execute', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM tools WHERE id = ?`).get(req.params.id) as unknown as ToolRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Tool not found.' });
      return;
    }
    const rawInput =
      req.body && typeof req.body.input === 'object' && req.body.input !== null
        ? (req.body.input as Record<string, string>)
        : {};
    try {
      const task = enqueueToolTask(row, rawInput);
      res.status(202).json({ task });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to execute tool.';
      res.status(400).json({ error: message });
    }
  });

  // Tasks
  router.get('/tasks', (_req: Request, res: Response) => {
    const rows = (db.prepare(`SELECT * FROM tasks ORDER BY created_at DESC LIMIT 60`).all() as unknown as TaskRow[]).map(
      mapTaskRow
    );
    res.json({ tasks: rows });
  });

  router.get('/tasks/:id', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(req.params.id) as unknown as TaskRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ task: mapTaskRow(row) });
  });

  router.post('/tasks/:id/cancel', (req: Request, res: Response) => {
    const task = cancelTask(req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ task });
  });

  router.get('/jobs/metrics', (_req: Request, res: Response) => {
    res.json({
      ...getJobQueueMetrics(),
      whisper: getWhisperJobMetrics(),
    });
  });

  // Unified Search — strictly honest: NEVER fabricates online results
  router.get('/search', (req: Request, res: Response) => {
    const query = String(req.query.q || '').trim();
    const scope = (['local', 'online', 'hybrid'].includes(String(req.query.scope))
      ? String(req.query.scope)
      : 'hybrid') as 'local' | 'online' | 'hybrid';
    const modality = String(req.query.modality || 'all');

    const localResults: Array<{
      id: string;
      sourceType: string;
      sourceId: string;
      title: string;
      snippet: string;
      category: string;
      updatedAt: string;
    }> = [];

    if (scope === 'local' || scope === 'hybrid') {
      const pattern = `%${query}%`;
      const rows = (
        query
          ? db
              .prepare(
                `SELECT * FROM local_index
                 WHERE title LIKE ? OR content LIKE ? OR tags LIKE ?
                 ORDER BY updated_at DESC LIMIT 40`
              )
              .all(pattern, pattern, pattern)
          : db.prepare(`SELECT * FROM local_index ORDER BY updated_at DESC LIMIT 20`).all()
      ) as Array<{
        id: string;
        source_type: string;
        source_id: string;
        title: string;
        content: string;
        tags: string;
        updated_at: string;
      }>;

      for (const row of rows) {
        if (modality !== 'all' && ['tool', 'report', 'activity', 'file'].includes(modality) && row.source_type !== modality) {
          continue;
        }
        localResults.push({
          id: row.id,
          sourceType: row.source_type,
          sourceId: row.source_id,
          title: row.title,
          snippet: row.content.slice(0, 180),
          category: row.tags.split(',')[0] || row.source_type,
          updatedAt: row.updated_at,
        });
      }
    }

    const providers = (
      db.prepare(`SELECT * FROM search_providers ORDER BY name ASC`).all() as Array<
        Parameters<typeof mapProviderRow>[0]
      >
    ).map(mapProviderRow);

    const matchingProviders =
      modality !== 'all' && !['tool', 'report', 'activity', 'file'].includes(modality)
        ? providers.filter((p) => p.modality === modality)
        : providers;

    const configuredProviders = matchingProviders.filter((p) => p.enabled && p.status === 'ready');
    const unconfiguredProviders = matchingProviders.filter((p) => !(p.enabled && p.status === 'ready'));

    const onlineMessage =
      scope === 'local'
        ? 'Online search skipped (Local scope selected).'
        : configuredProviders.length === 0
          ? 'No online search providers are configured yet. SENTOOL never fabricates external search results.'
          : 'Configured provider interfaces are ready for Part 2 live connectors.';

    res.json({
      query,
      scope,
      modality,
      localResults,
      onlineStatus: {
        executed: false,
        message: onlineMessage,
        configuredProviders,
        unconfiguredProviders,
      },
    });
  });

  // Search Providers
  router.get('/providers', (_req: Request, res: Response) => {
    const rows = (
      db.prepare(`SELECT * FROM search_providers ORDER BY name ASC`).all() as Array<
        Parameters<typeof mapProviderRow>[0]
      >
    ).map(mapProviderRow);
    res.json({ providers: rows });
  });

  router.patch('/providers/:id', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM search_providers WHERE id = ?`).get(req.params.id) as
      | Parameters<typeof mapProviderRow>[0]
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    const nextUrl =
      typeof req.body?.endpointUrl === 'string' ? req.body.endpointUrl.trim() : row.endpoint_url;
    if (nextUrl) {
      const check = isValidOutboundHttpUrl(nextUrl);
      if (!check.valid) {
        res.status(400).json({ error: check.reason || 'Invalid provider URL.' });
        return;
      }
    }
    const nextEnabled =
      typeof req.body?.enabled === 'boolean' ? (req.body.enabled ? 1 : 0) : row.enabled;
    const nextStatus = nextEnabled ? (nextUrl ? 'ready' : 'unconfigured') : 'disabled';

    db.prepare(`UPDATE search_providers SET enabled = ?, endpoint_url = ?, status = ? WHERE id = ?`).run(
      nextEnabled,
      nextUrl,
      nextStatus,
      row.id
    );
    logActivity(
      'info',
      'providers',
      `Updated provider: ${row.name}`,
      `Status set to ${nextStatus}.`
    );
    const updated = db
      .prepare(`SELECT * FROM search_providers WHERE id = ?`)
      .get(row.id) as Parameters<typeof mapProviderRow>[0];
    res.json({ provider: mapProviderRow(updated) });
  });

  // Plugins (Manifest Validation, Sandboxed Local Transforms & HTTP Workers)
  router.get('/plugins', (_req: Request, res: Response) => {
    const rows = (
      db.prepare(`SELECT * FROM plugins ORDER BY enabled DESC, name ASC`).all() as Array<
        Parameters<typeof mapPluginRow>[0]
      >
    ).map(mapPluginRow);
    res.json({ plugins: rows });
  });

  router.get('/plugins/sdk', (_req: Request, res: Response) => {
    res.json({
      sdkVersion: '1.0.0',
      platformVersion: SENTOOL_PLATFORM_VERSION,
      supportedKinds: ['local-transform', 'local-http-worker'],
      declarativeTransforms: [
        'extract-iocs',
        'hash-bundle',
        'base64-encode',
        'base64-decode',
        'cidr-summary',
        'regex-filter',
      ],
      allowedPermissions: Array.from(ALLOWED_PLUGIN_PERMS),
      isolationModel: [
        'No eval(), new Function(), or dynamic VM code execution on user-installed manifests.',
        'Disabled plugins return 403 Forbidden from /api/plugins/:id/execute.',
        'HTTP workers require explicit network:outbound permission and pass SSRF/DNS-rebinding checks.',
      ],
      manifestExample: {
        name: 'Custom Hash & IOC Extractor',
        version: '1.0.0',
        minVersion: '1.0.0',
        author: 'Security Team',
        description: 'Extracts normalized network indicators from incident logs.',
        kind: 'local-transform',
        transform: 'extract-iocs',
        dependencies: [],
        permissions: ['filesystem:read'],
      },
    });
  });

  router.post('/plugins', (req: Request, res: Response) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    const version = String(req.body?.version || '1.0.0').trim().slice(0, 24);
    const minVersion = String(req.body?.minVersion || '1.0.0').trim().slice(0, 24);
    const author = String(req.body?.author || 'Custom Operator').trim().slice(0, 60);
    const description = String(req.body?.description || '').trim().slice(0, 240);
    const changelog = String(req.body?.changelog || 'Initial release').trim().slice(0, 240);
    const dependencies = Array.isArray(req.body?.dependencies)
      ? (req.body.dependencies as unknown[]).map((d) => String(d).trim()).filter(Boolean).slice(0, 12)
      : [];
    const kind = String(req.body?.kind || 'local-transform');
    const transform = String(req.body?.transform || 'extract-iocs');
    const workerUrl = String(req.body?.workerUrl || '').trim();
    const inputHint = String(req.body?.inputHint || '').trim().slice(0, 140);

    if (!name || !description) {
      res.status(400).json({ error: 'Plugin name and description are required.' });
      return;
    }
    if (kind !== 'local-transform' && kind !== 'local-http-worker') {
      res.status(400).json({ error: 'Plugin kind must be local-transform or local-http-worker.' });
      return;
    }
    if (compareSemver(SENTOOL_PLATFORM_VERSION, minVersion) < 0) {
      res.status(400).json({
        error: `Incompatible plugin minVersion ${minVersion} (platform is ${SENTOOL_PLATFORM_VERSION}).`,
      });
      return;
    }

    const rawPerms = Array.isArray(req.body?.permissions) ? (req.body.permissions as string[]) : [];
    const permissions = Array.from(new Set(rawPerms.filter((p) => ALLOWED_PLUGIN_PERMS.has(p))));

    const validTransforms = ['extract-iocs', 'hash-bundle', 'base64-encode', 'base64-decode', 'cidr-summary', 'regex-filter'];
    if (kind === 'local-transform' && !validTransforms.includes(transform)) {
      res.status(400).json({ error: 'Unsupported declarative transform operation.' });
      return;
    }
    if (kind === 'local-http-worker') {
      if (!workerUrl || (!isLoopbackHttpUrl(workerUrl) && !isValidOutboundHttpUrl(workerUrl).valid)) {
        res.status(400).json({ error: 'Valid localhost or safe HTTP worker URL is required.' });
        return;
      }
      if (!permissions.includes('network:outbound')) {
        permissions.push('network:outbound');
      }
    }

    const manifest: PluginManifest =
      kind === 'local-transform'
        ? { kind: 'local-transform', transform: transform as PluginManifest['transform'], inputHint }
        : { kind: 'local-http-worker', workerUrl, inputHint };
    const runtime = kind === 'local-http-worker' ? 'python-fastapi' : 'local-node';
    const id = `plugin.custom-${crypto.randomUUID().slice(0, 6)}`;
    const installedAt = new Date().toISOString();

    db.prepare(
      `INSERT INTO plugins
       (id, name, version, author, description, enabled, permissions_json, runtime, manifest_json, min_version, dependencies_json, changelog, installed_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      name,
      version,
      author,
      description,
      JSON.stringify(permissions),
      runtime,
      JSON.stringify(manifest),
      minVersion,
      JSON.stringify(dependencies),
      changelog,
      installedAt
    );

    logActivity('info', 'plugins', `Installed plugin: ${name}`, `Kind: ${kind} v${version} (${id})`);
    const created = db.prepare(`SELECT * FROM plugins WHERE id = ?`).get(id) as Parameters<typeof mapPluginRow>[0];
    res.status(201).json({ plugin: mapPluginRow(created) });
  });

  router.post('/plugins/:id/update', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM plugins WHERE id = ?`).get(req.params.id) as
      | Parameters<typeof mapPluginRow>[0]
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Plugin not found.' });
      return;
    }
    const nextVersion = String(req.body?.version || '').trim().slice(0, 24);
    if (!nextVersion || compareSemver(nextVersion, row.version) <= 0) {
      res.status(400).json({ error: `New version must be greater than current v${row.version}.` });
      return;
    }
    const nextDesc = typeof req.body?.description === 'string' && req.body.description.trim()
      ? req.body.description.trim().slice(0, 240)
      : row.description;
    const changelog = String(req.body?.changelog || `Updated to v${nextVersion}`).trim().slice(0, 240);

    db.prepare(`UPDATE plugins SET version = ?, description = ?, changelog = ? WHERE id = ?`).run(
      nextVersion,
      nextDesc,
      changelog,
      row.id
    );
    logActivity('info', 'plugins', `Updated plugin: ${row.name}`, `v${row.version} -> v${nextVersion}: ${changelog}`);
    const updated = db.prepare(`SELECT * FROM plugins WHERE id = ?`).get(row.id) as Parameters<typeof mapPluginRow>[0];
    res.json({ plugin: mapPluginRow(updated) });
  });

  router.patch('/plugins/:id', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM plugins WHERE id = ?`).get(req.params.id) as
      | Parameters<typeof mapPluginRow>[0]
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Plugin not found.' });
      return;
    }
    const nextEnabled =
      typeof req.body?.enabled === 'boolean' ? (req.body.enabled ? 1 : 0) : row.enabled ? 0 : 1;
    db.prepare(`UPDATE plugins SET enabled = ? WHERE id = ?`).run(nextEnabled, row.id);
    logActivity(
      'info',
      'plugins',
      `${nextEnabled ? 'Enabled' : 'Disabled'} plugin: ${row.name}`,
      `Runtime: ${row.runtime}.`
    );
    const updated = db.prepare(`SELECT * FROM plugins WHERE id = ?`).get(row.id) as Parameters<typeof mapPluginRow>[0];
    res.json({ plugin: mapPluginRow(updated) });
  });

  router.post('/plugins/:id/execute', async (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM plugins WHERE id = ?`).get(req.params.id) as
      | Parameters<typeof mapPluginRow>[0]
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Plugin not found.' });
      return;
    }
    const plugin = mapPluginRow(row);
    if (!plugin.enabled) {
      res.status(403).json({ error: `Plugin "${plugin.name}" is disabled. Enable it before executing.` });
      return;
    }

    const inputText = String(req.body?.input || '').trim();
    const patternText = String(req.body?.pattern || '').trim();
    const executedAt = new Date().toISOString();

    try {
      let result: Record<string, unknown> = {};

      if (plugin.id === 'plugin.core-crypto') {
        if (!inputText) {
          res.status(400).json({ error: 'Provide input text for Core Crypto & Hashing.' });
          return;
        }
        result = {
          digests: computeDigests(inputText),
          extractedIocs: extractIocs(inputText),
        };
      } else if (plugin.id === 'plugin.local-vault') {
        if (!plugin.permissions.includes('filesystem:read')) {
          res.status(403).json({ error: 'Missing required filesystem:read permission.' });
          return;
        }
        const files = db
          .prepare(`SELECT id, original_name, size_bytes, sha256, created_at FROM vault_files ORDER BY created_at DESC LIMIT 25`)
          .all();
        result = { vaultDir: 'data/vault', totalListed: files.length, files };
      } else if (plugin.id === 'plugin.ffmpeg-ocr') {
        const videoCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM media_videos`).get() as { cnt: number }).cnt;
        const imageCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM visual_images`).get() as { cnt: number }).cnt;
        result = {
          ffmpegAvailable: detectBinary('ffmpeg'),
          ocrLanguages: getInstalledLanguages(),
          storedVideos: videoCount,
          storedVisualAssets: imageCount,
        };
      } else if (plugin.id === 'plugin.pcap-inspector') {
        const capCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM pcap_captures`).get() as { cnt: number }).cnt;
        const recent = db
          .prepare(`SELECT id, file_name, format, packet_count, duration_sec FROM pcap_captures ORDER BY created_at DESC LIMIT 10`)
          .all();
        result = { totalCaptures: capCount, recentCaptures: recent };
      } else if (plugin.id === 'plugin.python-bridge') {
        result = {
          bridgeConfigured: false,
          python3Detected: detectBinary('python3'),
          note: 'Start your FastAPI worker and install a custom local-http-worker plugin pointing to http://127.0.0.1:<port>/run.',
        };
      } else if (plugin.manifest.kind === 'local-transform') {
        const op = plugin.manifest.transform || 'extract-iocs';
        if (!inputText) {
          res.status(400).json({ error: 'Input payload is required for plugin execution.' });
          return;
        }
        if (op === 'extract-iocs') result = extractIocs(inputText);
        else if (op === 'hash-bundle') result = computeDigests(inputText);
        else if (op === 'base64-encode') result = { encoded: Buffer.from(inputText, 'utf8').toString('base64') };
        else if (op === 'base64-decode') result = { decoded: Buffer.from(inputText, 'base64').toString('utf8') };
        else if (op === 'cidr-summary') result = parseIpv4Cidr(inputText);
        else if (op === 'regex-filter') {
          if (!patternText || patternText.length > 120) {
            res.status(400).json({ error: 'Provide a regex pattern (1–120 chars).' });
            return;
          }
          const rx = new RegExp(patternText, 'gi');
          const matches = Array.from(new Set(inputText.match(rx) ?? [])).slice(0, 100);
          result = { pattern: patternText, matchCount: matches.length, matches };
        }
      } else if (plugin.manifest.kind === 'local-http-worker' && plugin.manifest.workerUrl) {
        if (!plugin.permissions.includes('network:outbound')) {
          res.status(403).json({ error: 'Missing required network:outbound permission.' });
          return;
        }
        const resp = await safeFetch(plugin.manifest.workerUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pluginId: plugin.id, input: inputText, pattern: patternText }),
          timeoutMs: 5000,
          allowLoopback: isLoopbackHttpUrl(plugin.manifest.workerUrl),
        });
        const txt = await resp.text();
        let parsed: unknown = txt;
        try {
          parsed = JSON.parse(txt);
        } catch {
          // keep text
        }
        result = { httpStatus: resp.status, response: parsed };
      }

      logActivity('info', 'plugins', `Executed plugin: ${plugin.name}`, `Runtime: ${plugin.runtime} (${plugin.id})`);
      res.json({ pluginId: plugin.id, status: 'ok', executedAt, result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Plugin execution failed.' });
    }
  });

  router.delete('/plugins/:id', (req: Request, res: Response) => {
    if (!req.params.id.startsWith('plugin.custom-')) {
      res.status(400).json({ error: 'Built-in system plugins can be disabled but not deleted.' });
      return;
    }
    db.prepare(`DELETE FROM plugins WHERE id = ?`).run(req.params.id);
    logActivity('warning', 'plugins', `Uninstalled custom plugin ${req.params.id}`, 'Removed custom manifest.');
    res.json({ deleted: true });
  });

  // Reports (PDF, HTML, JSON, CSV, TXT, Markdown)
  router.get('/reports', (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim();
    const projectId = String(req.query.projectId || '').trim();
    let rows = (
      db.prepare(`SELECT * FROM reports ORDER BY created_at DESC`).all() as Array<
        Parameters<typeof mapReportRow>[0]
      >
    ).map(mapReportRow);
    if (category && category !== 'all') rows = rows.filter((r) => r.category === category);
    if (projectId) rows = rows.filter((r) => r.projectId === projectId);
    if (q) {
      rows = rows.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.summary.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q) ||
          r.technicalNotes.toLowerCase().includes(q)
      );
    }
    res.json({ reports: rows });
  });

  router.post('/reports', (req: Request, res: Response) => {
    const title = String(req.body?.title || '').trim();
    const summary = String(req.body?.summary || '').trim();
    const category = String(req.body?.category || 'General').trim();
    const allowedFormats = ['json', 'markdown', 'html', 'csv', 'txt', 'pdf'];
    const format = allowedFormats.includes(String(req.body?.format)) ? String(req.body?.format) : 'json';
    const toolId = req.body?.toolId ? String(req.body.toolId) : null;
    const taskId = req.body?.taskId ? String(req.body.taskId) : null;
    const projectId = req.body?.projectId ? String(req.body.projectId) : null;
    const sourceRefs = Array.isArray(req.body?.sourceRefs)
      ? (req.body.sourceRefs as unknown[]).map((s) => String(s).trim()).filter(Boolean).slice(0, 30)
      : [];
    const technicalNotes = String(req.body?.technicalNotes || '').trim().slice(0, 4000);
    const privacyWarning =
      String(req.body?.privacyWarning || '').trim() ||
      'Internal local workspace report. Verify no sensitive credentials, PII, or coordinates are exposed before sharing.';
    const content =
      req.body?.content && typeof req.body.content === 'object' ? req.body.content : { notes: '' };

    if (!title) {
      res.status(400).json({ error: 'Report title is required.' });
      return;
    }

    const id = `rpt-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = new Date().toISOString();
    db.prepare(
      `INSERT INTO reports
       (id, title, summary, category, tool_id, task_id, project_id, source_refs_json, technical_notes, privacy_warning, content_json, format, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      title,
      summary || 'Saved workspace report.',
      category,
      toolId,
      taskId,
      projectId,
      JSON.stringify(sourceRefs),
      technicalNotes,
      privacyWarning,
      JSON.stringify(content),
      format,
      createdAt
    );

    upsertLocalIndex(
      `report:${id}`,
      'report',
      id,
      title,
      `${summary} ${technicalNotes} ${JSON.stringify(content).slice(0, 300)}`,
      `${category},report`
    );
    logActivity('info', 'reports', `Created report: ${title}`, `Saved report ${id}.`, toolId);
    const created = db.prepare(`SELECT * FROM reports WHERE id = ?`).get(id) as Parameters<typeof mapReportRow>[0];
    res.status(201).json({ report: mapReportRow(created) });
  });

  router.delete('/reports/:id', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT id, title FROM reports WHERE id = ?`).get(req.params.id) as
      | { id: string; title: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    db.prepare(`DELETE FROM reports WHERE id = ?`).run(row.id);
    db.prepare(`DELETE FROM local_index WHERE id = ?`).run(`report:${row.id}`);
    logActivity('warning', 'reports', `Deleted report: ${row.title}`, `Removed report ${row.id}.`);
    res.json({ deleted: true, id: row.id });
  });

  router.get('/reports/:id/export', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM reports WHERE id = ?`).get(req.params.id) as
      | Parameters<typeof mapReportRow>[0]
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    const report = mapReportRow(row);
    const fmtRaw = String(req.query.format || 'json').toLowerCase();
    const format = ['pdf', 'html', 'csv', 'txt', 'md', 'json'].includes(fmtRaw) ? fmtRaw : 'json';
    const safeFileBase = sanitizeFilename(report.title.toLowerCase().replace(/\s+/g, '-'));
    const esc = (v: unknown) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    if (format === 'pdf') {
      const doc = new jsPDF({ unit: 'pt', format: 'a4' });
      const margin = 44;
      let y = 50;
      const pushLines = (text: string, size = 10, bold = false) => {
        doc.setFont('helvetica', bold ? 'bold' : 'normal');
        doc.setFontSize(size);
        const lines = doc.splitTextToSize(text, 505) as string[];
        for (const line of lines) {
          if (y > 780) {
            doc.addPage();
            y = 50;
          }
          doc.text(line, margin, y);
          y += size + 4;
        }
        y += 4;
      };
      pushLines(`SENTOOL INTELLIGENCE REPORT`, 9, true);
      pushLines(report.title, 16, true);
      pushLines(`Report ID: ${report.id}  |  Category: ${report.category}  |  Created: ${report.createdAt}`, 9);
      if (report.projectId) pushLines(`Project: ${report.projectId}`, 9);
      pushLines(`Privacy Notice: ${report.privacyWarning}`, 9);
      pushLines('Summary', 12, true);
      pushLines(report.summary, 10);
      if (report.technicalNotes) {
        pushLines('Technical Notes', 12, true);
        pushLines(report.technicalNotes, 10);
      }
      if (report.sourceRefs.length > 0) {
        pushLines('Source References', 12, true);
        for (const ref of report.sourceRefs) pushLines(`- ${ref}`, 9);
      }
      pushLines('Structured Payload', 12, true);
      pushLines(JSON.stringify(report.content, null, 2).slice(0, 6000), 8);

      const pdfBytes = Buffer.from(doc.output('arraybuffer'));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileBase}.pdf"`);
      res.send(pdfBytes);
      return;
    }

    if (format === 'html') {
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(report.title)} — SENTOOL</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:880px;margin:32px auto;padding:0 20px;color:#18181b;line-height:1.55}header{border-bottom:1px solid #e4e4e7;padding-bottom:12px;margin-bottom:20px}pre{background:#f4f4f5;padding:12px;border-radius:6px;overflow:auto;font-size:12px}code{font-family:monospace}.warn{background:#fef9c3;border:1px solid #fde047;padding:10px 14px;border-radius:6px;font-size:13px}</style></head>
<body><header><p style="color:#71717a;font-size:12px;margin:0">SENTOOL Intelligence Report · ${esc(report.id)}</p><h1 style="margin:6px 0">${esc(report.title)}</h1><p style="font-size:13px;color:#52525b">Category: ${esc(report.category)} · Created: ${esc(report.createdAt)}${report.projectId ? ` · Project: ${esc(report.projectId)}` : ''}</p></header>
<p class="warn"><strong>Privacy Notice:</strong> ${esc(report.privacyWarning)}</p>
<h2>Summary</h2><p>${esc(report.summary)}</p>
${report.technicalNotes ? `<h2>Technical Notes</h2><p>${esc(report.technicalNotes)}</p>` : ''}
${report.sourceRefs.length > 0 ? `<h2>Source References</h2><ul>${report.sourceRefs.map((s) => `<li><code>${esc(s)}</code></li>`).join('')}</ul>` : ''}
<h2>Structured Content</h2><pre>${esc(JSON.stringify(report.content, null, 2))}</pre></body></html>`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileBase}.html"`);
      res.send(html);
      return;
    }

    if (format === 'csv') {
      const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rowsCsv: string[] = ['section,key,value'];
      rowsCsv.push(['meta', 'id', csvCell(report.id)].join(','));
      rowsCsv.push(['meta', 'title', csvCell(report.title)].join(','));
      rowsCsv.push(['meta', 'category', csvCell(report.category)].join(','));
      rowsCsv.push(['meta', 'createdAt', csvCell(report.createdAt)].join(','));
      rowsCsv.push(['meta', 'projectId', csvCell(report.projectId || '')].join(','));
      rowsCsv.push(['meta', 'summary', csvCell(report.summary)].join(','));
      rowsCsv.push(['meta', 'technicalNotes', csvCell(report.technicalNotes)].join(','));
      rowsCsv.push(['meta', 'privacyWarning', csvCell(report.privacyWarning)].join(','));
      for (const ref of report.sourceRefs) {
        rowsCsv.push(['sourceRef', 'reference', csvCell(ref)].join(','));
      }
      for (const [k, v] of Object.entries(report.content)) {
        rowsCsv.push(['content', csvCell(k), csvCell(typeof v === 'object' ? JSON.stringify(v) : v)].join(','));
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileBase}.csv"`);
      res.send(rowsCsv.join('\n'));
      return;
    }

    if (format === 'txt') {
      const txt = [
        `SENTOOL INTELLIGENCE REPORT`,
        `==================================================`,
        `Title     : ${report.title}`,
        `Report ID : ${report.id}`,
        `Category  : ${report.category}`,
        `Created   : ${report.createdAt}`,
        report.projectId ? `Project   : ${report.projectId}` : null,
        `Privacy   : ${report.privacyWarning}`,
        ``,
        `SUMMARY`,
        report.summary,
        report.technicalNotes ? `\nTECHNICAL NOTES\n${report.technicalNotes}` : null,
        report.sourceRefs.length > 0 ? `\nSOURCE REFERENCES\n${report.sourceRefs.map((s) => `- ${s}`).join('\n')}` : null,
        ``,
        `STRUCTURED PAYLOAD`,
        JSON.stringify(report.content, null, 2),
      ]
        .filter((l) => l !== null)
        .join('\n');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileBase}.txt"`);
      res.send(txt);
      return;
    }

    if (format === 'md') {
      const md = [
        `# ${report.title}`,
        ``,
        `- **Report ID**: \`${report.id}\``,
        `- **Category**: ${report.category}`,
        `- **Created**: ${report.createdAt}`,
        report.projectId ? `- **Project**: \`${report.projectId}\`` : null,
        report.toolId ? `- **Tool**: \`${report.toolId}\`` : null,
        `- **Privacy Warning**: ${report.privacyWarning}`,
        ``,
        `## Summary`,
        report.summary,
        report.technicalNotes ? `\n## Technical Notes\n${report.technicalNotes}` : null,
        report.sourceRefs.length > 0 ? `\n## Source References\n${report.sourceRefs.map((s) => `- \`${s}\``).join('\n')}` : null,
        ``,
        `## Structured Data`,
        '```json',
        JSON.stringify(report.content, null, 2),
        '```',
      ]
        .filter((l) => l !== null)
        .join('\n');
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileBase}.md"`);
      res.send(md);
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileBase}.json"`);
    res.send(JSON.stringify(report, null, 2));
  });

  // Activity logs
  router.get('/activity', (req: Request, res: Response) => {
    const level = String(req.query.level || 'all');
    const rows = (
      level !== 'all'
        ? db.prepare(`SELECT * FROM activity_logs WHERE level = ? ORDER BY id DESC LIMIT 150`).all(level)
        : db.prepare(`SELECT * FROM activity_logs ORDER BY id DESC LIMIT 150`).all()
    ) as Array<{
      id: number;
      level: string;
      category: string;
      event: string;
      detail: string;
      tool_id: string | null;
      created_at: string;
    }>;
    res.json({
      logs: rows.map((r) => ({
        id: r.id,
        level: r.level,
        category: r.category,
        event: r.event,
        detail: r.detail,
        toolId: r.tool_id,
        createdAt: r.created_at,
      })),
    });
  });

  router.post('/activity/clear', (_req: Request, res: Response) => {
    db.prepare(`DELETE FROM activity_logs`).run();
    logActivity('info', 'system', 'Activity log cleared', 'User cleared previous audit log entries.');
    res.json({ cleared: true });
  });

  // Tamper-Evident Evidence Integrity & Chain-of-Custody Ledger
  router.get('/evidence/ledger', (req: Request, res: Response) => {
    const typeFilter = String(req.query.type || 'all').trim();
    const limit = Math.min(300, Math.max(20, Number(req.query.limit || 120)));
    const rows = (
      typeFilter !== 'all'
        ? db
            .prepare(`SELECT * FROM evidence_custody WHERE evidence_type = ? ORDER BY seq DESC LIMIT ?`)
            .all(typeFilter, limit)
        : db.prepare(`SELECT * FROM evidence_custody ORDER BY seq DESC LIMIT ?`).all(limit)
    ) as Array<{
      seq: number;
      evidence_type: string;
      evidence_id: string;
      file_name: string;
      action: string;
      sha256: string;
      actor: string;
      detail: string;
      prev_hash: string;
      entry_hash: string;
      created_at: string;
    }>;

    res.json({
      verification: verifyCustodyChain(),
      entries: rows.map((r) => ({
        seq: r.seq,
        evidenceType: r.evidence_type,
        evidenceId: r.evidence_id,
        fileName: r.file_name,
        action: r.action,
        sha256: r.sha256,
        actor: r.actor,
        detail: r.detail,
        prevHash: r.prev_hash,
        entryHash: r.entry_hash,
        createdAt: r.created_at,
      })),
    });
  });

  router.post('/evidence/:type/:id/verify', (req: Request, res: Response) => {
    const type = String(req.params.type || '').toLowerCase();
    const id = String(req.params.id || '');
    const checkedAt = new Date().toISOString();

    let fileName = '';
    let expectedSha256 = '';
    let diskPath: string | null = null;
    let actualSha256: string | null = null;
    let fileExists = false;
    let byteSize = 0;

    if (type === 'vault') {
      const row = db.prepare(`SELECT original_name, stored_name, sha256 FROM vault_files WHERE id = ?`).get(id) as
        | { original_name: string; stored_name: string; sha256: string }
        | undefined;
      if (!row) {
        res.status(404).json({ error: 'Vault file not found.' });
        return;
      }
      fileName = row.original_name;
      expectedSha256 = row.sha256;
      diskPath = resolveInsideDir(VAULT_DIR, row.stored_name);
    } else if (type === 'visual') {
      const row = db.prepare(`SELECT file_name, stored_name, sha256 FROM visual_images WHERE id = ?`).get(id) as
        | { file_name: string; stored_name: string; sha256: string }
        | undefined;
      if (!row) {
        res.status(404).json({ error: 'Visual asset not found.' });
        return;
      }
      fileName = row.file_name;
      expectedSha256 = row.sha256;
      diskPath = resolveVisualFile(row.stored_name);
    } else if (type === 'media') {
      const row = db.prepare(`SELECT file_name, stored_name, sha256 FROM media_videos WHERE id = ?`).get(id) as
        | { file_name: string; stored_name: string; sha256: string }
        | undefined;
      if (!row) {
        res.status(404).json({ error: 'Media asset not found.' });
        return;
      }
      fileName = row.file_name;
      expectedSha256 = row.sha256;
      diskPath = resolveInsideDir(MEDIA_DIR, row.stored_name);
    } else if (type === 'pcap') {
      const row = db.prepare(`SELECT file_name, stored_name, sha256 FROM pcap_captures WHERE id = ?`).get(id) as
        | { file_name: string; stored_name: string; sha256: string }
        | undefined;
      if (!row) {
        res.status(404).json({ error: 'PCAP capture not found.' });
        return;
      }
      fileName = row.file_name;
      expectedSha256 = row.sha256;
      diskPath = resolveInsideDir(PCAP_DIR, row.stored_name);
    } else if (type === 'forensic') {
      const row = db.prepare(`SELECT file_name, stored_name, sha256 FROM forensic_records WHERE id = ?`).get(id) as
        | { file_name: string; stored_name: string; sha256: string }
        | undefined;
      if (!row) {
        res.status(404).json({ error: 'Forensic record not found.' });
        return;
      }
      fileName = row.file_name;
      expectedSha256 = row.sha256;
      diskPath = resolveInsideDir(FORENSICS_DIR, row.stored_name);
    } else {
      res.status(400).json({ error: 'Unsupported evidence type. Expected vault, visual, media, pcap, or forensic.' });
      return;
    }

    if (diskPath && fs.existsSync(diskPath)) {
      fileExists = true;
      const buf = fs.readFileSync(diskPath);
      byteSize = buf.byteLength;
      actualSha256 = sha256Buffer(buf);
    }

    const verified = Boolean(fileExists && actualSha256 && actualSha256 === expectedSha256);
    const detail = verified
      ? `SHA-256 disk check PASSED (${byteSize} bytes)`
      : fileExists
        ? `SHA-256 MISMATCH! Expected ${expectedSha256.slice(0, 12)}, got ${(actualSha256 || '').slice(0, 12)}`
        : `File missing on disk`;

    const ledgerEntry = appendCustodyEvent({
      evidenceType: type as 'vault' | 'visual' | 'media' | 'pcap' | 'forensic',
      evidenceId: id,
      fileName,
      action: 'verified',
      sha256: actualSha256 || expectedSha256,
      detail,
    });
    if (type === 'forensic') {
      db.prepare(`UPDATE forensic_records SET integrity_status = ? WHERE id = ?`).run(
        verified ? 'intact' : 'mismatch',
        id
      );
    }
    logActivity(verified ? 'info' : 'error', 'custody', `Integrity check: ${fileName}`, detail);

    res.json({
      verified,
      evidenceType: type,
      evidenceId: id,
      fileName,
      expectedSha256,
      actualSha256,
      fileExists,
      byteSize,
      checkedAt,
      ledgerEntry,
    });
  });

  router.get('/evidence/export', (req: Request, res: Response) => {
    const verification = verifyCustodyChain();
    const rows = db.prepare(`SELECT * FROM evidence_custody ORDER BY seq ASC`).all() as Array<{
      seq: number;
      evidence_type: string;
      evidence_id: string;
      file_name: string;
      action: string;
      sha256: string;
      actor: string;
      detail: string;
      prev_hash: string;
      entry_hash: string;
      created_at: string;
    }>;
    const format = String(req.query.format || 'json').toLowerCase();
    if (format === 'csv') {
      const header = 'seq,evidenceType,evidenceId,fileName,action,sha256,actor,detail,prevHash,entryHash,createdAt';
      const lines = rows.map((r) =>
        [
          r.seq,
          `"${r.evidence_type}"`,
          `"${r.evidence_id}"`,
          `"${r.file_name.replace(/"/g, '""')}"`,
          `"${r.action}"`,
          `"${r.sha256}"`,
          `"${r.actor}"`,
          `"${r.detail.replace(/"/g, '""')}"`,
          `"${r.prev_hash}"`,
          `"${r.entry_hash}"`,
          `"${r.created_at}"`,
        ].join(',')
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="sentool-custody-ledger.csv"');
      res.send([header, ...lines].join('\n'));
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="sentool-custody-ledger.json"');
    res.send(JSON.stringify({ verification, entries: rows }, null, 2));
  });

  // Notifications
  router.get('/notifications', (_req: Request, res: Response) => {
    const rows = db.prepare(`SELECT * FROM notifications ORDER BY created_at DESC LIMIT 60`).all() as Array<{
      id: string;
      title: string;
      body: string;
      severity: string;
      is_read: number;
      created_at: string;
    }>;
    res.json({
      notifications: rows.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        severity: n.severity,
        isRead: Boolean(n.is_read),
        createdAt: n.created_at,
      })),
    });
  });

  router.post('/notifications/read-all', (_req: Request, res: Response) => {
    db.prepare(`UPDATE notifications SET is_read = 1`).run();
    res.json({ ok: true });
  });

  router.patch('/notifications/:id/read', (req: Request, res: Response) => {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ?`).run(req.params.id);
    res.json({ ok: true });
  });

  // Settings
  router.get('/settings', (_req: Request, res: Response) => {
    const rows = db.prepare(`SELECT key, value, updated_at FROM settings`).all() as Array<{
      key: string;
      value: string;
      updated_at: string;
    }>;
    const settings: Record<string, string> = {};
    for (const r of rows) settings[r.key] = r.value;
    res.json({ settings });
  });

  router.put('/settings', (req: Request, res: Response) => {
    const allowedKeys = new Set([
      'theme',
      'offlineMode',
      'defaultSearchScope',
      'autoSaveReports',
      'logRetentionDays',
      'maxUploadMb',
    ]);
    const payload = req.body?.settings;
    if (!payload || typeof payload !== 'object') {
      res.status(400).json({ error: 'Invalid settings payload.' });
      return;
    }
    for (const [key, val] of Object.entries(payload)) {
      if (allowedKeys.has(key) && (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean')) {
        setSetting(key, String(val));
      }
    }
    logActivity('info', 'settings', 'Settings updated', 'Persistent settings saved to SQLite.');
    const rows = db.prepare(`SELECT key, value FROM settings`).all() as Array<{ key: string; value: string }>;
    const settings: Record<string, string> = {};
    for (const r of rows) settings[r.key] = r.value;
    res.json({ settings });
  });

  // Secure Vault Files (strictly confined inside data/vault)
  router.get('/files', (_req: Request, res: Response) => {
    const rows = db.prepare(`SELECT * FROM vault_files ORDER BY created_at DESC`).all() as Array<{
      id: string;
      original_name: string;
      stored_name: string;
      mime_type: string;
      size_bytes: number;
      sha256: string;
      created_at: string;
    }>;
    res.json({
      files: rows.map((f) => ({
        id: f.id,
        originalName: f.original_name,
        storedName: f.stored_name,
        mimeType: f.mime_type,
        sizeBytes: f.size_bytes,
        sha256: f.sha256,
        createdAt: f.created_at,
      })),
    });
  });

  router.post('/files', (req: Request, res: Response) => {
    const originalName = sanitizeFilename(String(req.body?.name || 'artifact.bin'));
    const mimeType = String(req.body?.mimeType || 'application/octet-stream').slice(0, 100);
    const contentBase64 = String(req.body?.contentBase64 || '');

    if (!contentBase64) {
      res.status(400).json({ error: 'File content is required.' });
      return;
    }

    const parsedMaxBytes = Number(process.env.SENTOOL_MAX_UPLOAD_BYTES);
    const maxBytes =
      Number.isFinite(parsedMaxBytes) && parsedMaxBytes > 0 ? parsedMaxBytes : 10 * 1024 * 1024;
    const buffer = Buffer.from(contentBase64, 'base64');
    if (buffer.byteLength === 0) {
      res.status(400).json({ error: 'Uploaded file is empty.' });
      return;
    }
    if (buffer.byteLength > maxBytes) {
      res.status(413).json({ error: `File exceeds maximum allowed size (${Math.round(maxBytes / 1048576)} MB).` });
      return;
    }

    const id = `fil-${crypto.randomUUID().slice(0, 8)}`;
    const storedName = `${id}_${originalName}`;
    const targetPath = resolveInsideDir(VAULT_DIR, storedName);
    fs.writeFileSync(targetPath, buffer);
    const readOnlyLocked = setFileReadOnly(targetPath);

    const sha256 = sha256Buffer(buffer);
    const createdAt = new Date().toISOString();

    db.prepare(
      `INSERT INTO vault_files (id, original_name, stored_name, mime_type, size_bytes, sha256, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, originalName, storedName, mimeType, buffer.byteLength, sha256, createdAt);

    upsertLocalIndex(
      `file:${id}`,
      'file',
      id,
      originalName,
      `Vault file (${mimeType}, ${buffer.byteLength} bytes). SHA-256: ${sha256}`,
      'vault,file'
    );
    logActivity('info', 'vault', `Stored file: ${originalName}`, `SHA-256 verified (${sha256.slice(0, 12)}...).`);
    appendCustodyEvent({
      evidenceType: 'vault',
      evidenceId: id,
      fileName: originalName,
      action: 'ingested',
      sha256,
      detail: `${mimeType} (${buffer.byteLength} bytes · read-only=${readOnlyLocked})`,
    });

    res.status(201).json({
      file: {
        id,
        originalName,
        storedName,
        mimeType,
        sizeBytes: buffer.byteLength,
        sha256,
        createdAt,
      },
    });
  });

  router.get('/files/:id/download', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM vault_files WHERE id = ?`).get(req.params.id) as
      | { id: string; original_name: string; stored_name: string; mime_type: string; sha256: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const filePath = resolveInsideDir(VAULT_DIR, row.stored_name);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Stored file missing on disk.' });
      return;
    }
    appendCustodyEvent({
      evidenceType: 'vault',
      evidenceId: row.id,
      fileName: row.original_name,
      action: 'exported',
      sha256: row.sha256,
      detail: 'Downloaded from local Vault',
    });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(row.original_name)}"`);
    fs.createReadStream(filePath).pipe(res);
  });

  router.delete('/files/:id', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM vault_files WHERE id = ?`).get(req.params.id) as
      | { id: string; original_name: string; stored_name: string; sha256: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const filePath = resolveInsideDir(VAULT_DIR, row.stored_name);
    unlinkReadOnlyFile(filePath);
    db.prepare(`DELETE FROM vault_files WHERE id = ?`).run(row.id);
    db.prepare(`DELETE FROM local_index WHERE id = ?`).run(`file:${row.id}`);
    logActivity('warning', 'vault', `Deleted file: ${row.original_name}`, `Removed from local vault.`);
    appendCustodyEvent({
      evidenceType: 'vault',
      evidenceId: row.id,
      fileName: row.original_name,
      action: 'deleted',
      sha256: row.sha256,
      detail: 'Deleted from local Vault',
    });
    res.json({ deleted: true, id: row.id });
  });

  // Cache stats & clear
  router.get('/cache/stats', (_req: Request, res: Response) => {
    const vault = getVaultStats();
    const activityRows = (db.prepare(`SELECT COUNT(*) AS cnt FROM activity_logs`).get() as { cnt: number }).cnt;
    const taskRows = (db.prepare(`SELECT COUNT(*) AS cnt FROM tasks`).get() as { cnt: number }).cnt;
    const indexRows = (db.prepare(`SELECT COUNT(*) AS cnt FROM local_index`).get() as { cnt: number }).cnt;
    res.json({
      stats: {
        sqliteBytes: getSqliteFileSize(),
        vaultBytes: vault.totalBytes,
        vaultFiles: vault.count,
        activityRows,
        taskRows,
        indexRows,
      },
    });
  });

  router.post('/cache/clear', (_req: Request, res: Response) => {
    db.prepare(`DELETE FROM tasks WHERE status IN ('completed', 'failed', 'cancelled')`).run();
    db.prepare(`DELETE FROM local_index WHERE source_type = 'activity'`).run();
    db.exec('VACUUM;');
    logActivity('info', 'system', 'Cache cleared', 'Pruned finished task records and vacuumed SQLite database.');
    res.json({ cleared: true });
  });

  // Safe allowlisted integrated terminal — NO raw shell execution
  router.post('/terminal/exec', (req: Request, res: Response) => {
    const rawCmd = String(req.body?.command || '').trim();
    const timestamp = new Date().toISOString();
    if (!rawCmd) {
      res.json({ command: '', output: '', level: 'normal', timestamp });
      return;
    }

    // Normalize optional `sentool ` prefix so documented CLI forms work seamlessly
    const normalizedCmd = /^sentool\s+/i.test(rawCmd) ? rawCmd.replace(/^sentool\s+/i, '').trim() : rawCmd;
    const parts = normalizedCmd.split(/\s+/);
    const cmd = (parts[0] || '').toLowerCase();
    const arg = normalizedCmd.slice(cmd.length).trim();

    const respond = (output: string, level: 'normal' | 'error' | 'info' = 'normal') => {
      res.json({ command: rawCmd, output, level, timestamp });
    };

    try {
      // Handle multi-word documented SENTOOL subcommands cleanly
      if (cmd === 'system' && (parts[1] || '').toLowerCase() === 'info') {
        const snap = collectSystemSnapshot();
        respond(
          [
            `SENTOOL System Intelligence`,
            `OS       : ${snap.host.distroName} (${snap.host.platform}/${snap.host.arch})`,
            `Kernel   : ${snap.host.kernelRelease}`,
            `CPU      : ${snap.host.cpuModel} (${snap.host.cpuCores} cores, load ${snap.host.loadAvg.join(', ')})`,
            `Memory   : ${Math.round(snap.host.memory.usedBytes / 1048576)} / ${Math.round(snap.host.memory.totalBytes / 1048576)} MB (${snap.host.memory.usedPct}%)`,
            `Node     : ${snap.host.nodeVersion}`,
          ].join('\n')
        );
        return;
      }
      if (cmd === 'network' && (parts[1] || '').toLowerCase() === 'status') {
        const netInfo = getHostNetworkInterfaces();
        respond(
          [
            `SENTOOL Network Status (procNetDev=${netInfo.procNetDevAvailable ? 'active' : 'unavailable'})`,
            ...netInfo.interfaces.map(
              (i) =>
                `  ${i.name.padEnd(10)} ${i.addresses.map((a) => `${a.family}:${a.address}`).join(', ') || 'no address'}${i.rxBytes !== null ? `  rx=${i.rxBytes}B tx=${i.txBytes}B` : ''}`
            ),
          ].join('\n')
        );
        return;
      }
      if (cmd === 'image' && (parts[1] || '').toLowerCase() === 'analyze') {
        const targetId = parts[2];
        const rows = targetId
          ? (db.prepare(`SELECT id, file_name, width, height, sha256 FROM visual_images WHERE id = ?`).all(targetId) as Array<{
              id: string;
              file_name: string;
              width: number;
              height: number;
              sha256: string;
            }>)
          : (db.prepare(`SELECT id, file_name, width, height, sha256 FROM visual_images ORDER BY created_at DESC LIMIT 8`).all() as Array<{
              id: string;
              file_name: string;
              width: number;
              height: number;
              sha256: string;
            }>);
        respond(
          rows.length === 0
            ? 'No Visual Intelligence images stored yet. Upload in Visual Intel workspace or pass an image ID.'
            : rows.map((r) => `${r.id}  ${r.width}x${r.height}  ${r.file_name}  sha256=${r.sha256.slice(0, 12)}...`).join('\n')
        );
        return;
      }
      if (cmd === 'video' && (parts[1] || '').toLowerCase() === 'analyze') {
        const targetId = parts[2];
        const rows = targetId
          ? (db.prepare(`SELECT id, file_name, duration_sec, width, height, codec_summary FROM media_videos WHERE id = ?`).all(targetId) as Array<{
              id: string;
              file_name: string;
              duration_sec: number;
              width: number;
              height: number;
              codec_summary: string;
            }>)
          : (db.prepare(`SELECT id, file_name, duration_sec, width, height, codec_summary FROM media_videos ORDER BY created_at DESC LIMIT 8`).all() as Array<{
              id: string;
              file_name: string;
              duration_sec: number;
              width: number;
              height: number;
              codec_summary: string;
            }>);
        respond(
          rows.length === 0
            ? 'No Media Intelligence videos stored yet. Upload in Media Intel workspace or pass a video ID.'
            : rows.map((r) => `${r.id}  ${r.duration_sec}s  ${r.width}x${r.height}  ${r.file_name} [${r.codec_summary}]`).join('\n')
        );
        return;
      }
      if (cmd === 'report' && (parts[1] || '').toLowerCase() === 'export') {
        const id = parts[2];
        const fmt = (parts[3] || 'txt').toLowerCase();
        if (!id) {
          const rpts = db.prepare(`SELECT id, category, title FROM reports ORDER BY created_at DESC LIMIT 10`).all() as Array<{
            id: string;
            category: string;
            title: string;
          }>;
          respond(
            rpts.length === 0
              ? 'No reports found. Usage: sentool report export <id> [json|md|html|csv|txt|pdf]'
              : ['Usage: sentool report export <id> [json|md|html|csv|txt|pdf]', ...rpts.map((r) => `  ${r.id}  [${r.category}]  ${r.title}`)].join('\n')
          );
          return;
        }
        const rRow = db.prepare(`SELECT * FROM reports WHERE id = ?`).get(id) as Parameters<typeof mapReportRow>[0] | undefined;
        if (!rRow) {
          respond(`Report "${id}" not found.`, 'error');
          return;
        }
        const mapped = mapReportRow(rRow);
        respond(
          [
            `Export ready: GET /api/reports/${mapped.id}/export?format=${fmt}`,
            `Title: ${mapped.title} (${mapped.category})`,
            `Summary: ${mapped.summary}`,
          ].join('\n')
        );
        return;
      }
      if (cmd === 'forensics' && (parts[1] || '').toLowerCase() === 'verify') {
        const check = verifyCustodyChain();
        respond(
          `Custody Chain Valid: ${check.chainValid ? 'YES' : 'NO'} · Total Entries: ${check.totalEntries}${check.reason ? ` · ${check.reason}` : ''}`
        );
        return;
      }

      switch (cmd) {
        case 'help':
          respond(
            [
              'SENTOOL Safe Engine Console (allowlisted commands — no raw OS shell):',
              '  sentool help                      Show available commands',
              '  sentool tools                     List registered tools and readiness status',
              '  sentool system info               Display live non-privileged host telemetry',
              '  sentool network status            Display host interfaces and traffic counters',
              '  sentool image analyze [id]        List or inspect stored visual evidence',
              '  sentool video analyze [id]        List or inspect stored video streams',
              '  sentool report export [id] [fmt]  Preview report IDs and export URLs',
              '  sentool forensics verify          Verify hash-chained evidence custody integrity',
              '  status | env | tasks | plugins | providers | search <q> | hash <text> | cidr <ip/n> | b64enc | b64dec | jwt | clear',
            ].join('\n'),
            'info'
          );
          return;
        case 'status': {
          const h = buildHealthPayload(boundHost, boundPort);
          respond(
            [
              `SENTOOL ${h.version} — status: ${h.status}`,
              `Binding : ${h.boundHost}:${h.boundPort}`,
              `Database: ${h.database.engine} (${h.database.tableCount} tables)`,
              `Uptime  : ${h.uptimeSeconds}s`,
              `Adapters:`,
              ...h.adapters.map((a) => `  - ${a.name}: ${a.available ? 'available' : 'unavailable'} (${a.mode})`),
            ].join('\n')
          );
          return;
        }
        case 'env':
          respond(
            [
              `Node    : ${process.version}`,
              `OS      : ${process.platform} (${process.arch})`,
              `CPUs    : ${os.cpus().length}`,
              `Host    : ${boundHost}:${boundPort}`,
              `Offline : ${getSetting('offlineMode', 'auto')}`,
            ].join('\n')
          );
          return;
        case 'whoami':
          respond('local-operator (SENTOOL localhost workspace · sandboxed engine console)');
          return;
        case 'tools': {
          const rows = db.prepare(`SELECT id, name, status, runtime FROM tools ORDER BY status DESC, id ASC`).all() as Array<{
            id: string;
            name: string;
            status: string;
            runtime: string;
          }>;
          respond(rows.map((r) => `${r.status.padEnd(16)} ${r.id.padEnd(26)} ${r.name} [${r.runtime}]`).join('\n'));
          return;
        }
        case 'tasks': {
          const rows = db
            .prepare(`SELECT id, status, progress, tool_name FROM tasks ORDER BY created_at DESC LIMIT 12`)
            .all() as Array<{ id: string; status: string; progress: number; tool_name: string }>;
          if (rows.length === 0) {
            respond('No tasks recorded yet.');
            return;
          }
          respond(
            rows.map((r) => `${r.id}  ${r.status.padEnd(10)} ${String(r.progress).padStart(3)}%  ${r.tool_name}`).join('\n')
          );
          return;
        }
        case 'providers': {
          const rows = db
            .prepare(`SELECT modality, status, name FROM search_providers ORDER BY modality ASC`)
            .all() as Array<{ modality: string; status: string; name: string }>;
          respond(rows.map((r) => `${r.modality.padEnd(10)} ${r.status.padEnd(13)} ${r.name}`).join('\n'));
          return;
        }
        case 'plugins': {
          const rows = db
            .prepare(`SELECT id, enabled, version, name FROM plugins ORDER BY name ASC`)
            .all() as Array<{ id: string; enabled: number; version: string; name: string }>;
          respond(
            rows
              .map((r) => `${(r.enabled ? 'enabled ' : 'disabled')}  v${r.version.padEnd(6)} ${r.name} (${r.id})`)
              .join('\n')
          );
          return;
        }
        case 'search': {
          if (!arg) {
            respond('Usage: search <query>', 'error');
            return;
          }
          const pattern = `%${arg}%`;
          const rows = db
            .prepare(`SELECT source_type, title FROM local_index WHERE title LIKE ? OR content LIKE ? OR tags LIKE ? LIMIT 15`)
            .all(pattern, pattern, pattern) as Array<{ source_type: string; title: string }>;
          if (rows.length === 0) {
            respond(`No local index matches for "${arg}".`);
            return;
          }
          respond(rows.map((r) => `[${r.source_type}] ${r.title}`).join('\n'));
          return;
        }
        case 'hash': {
          if (!arg) {
            respond('Usage: hash <text>', 'error');
            return;
          }
          const d = computeDigests(arg);
          respond(
            [`MD5    : ${d.md5}`, `SHA-1  : ${d.sha1}`, `SHA-256: ${d.sha256}`, `SHA-512: ${d.sha512}`].join('\n')
          );
          return;
        }
        case 'cidr': {
          if (!arg) {
            respond('Usage: cidr <ip/prefix>  (e.g. cidr 10.0.0.0/24)', 'error');
            return;
          }
          const c = parseIpv4Cidr(arg);
          respond(
            [
              `Network  : ${c.networkAddress}/${c.prefix}`,
              `Broadcast: ${c.broadcastAddress}`,
              `Mask     : ${c.subnetMask} (wildcard ${c.wildcardMask})`,
              `Range    : ${c.firstUsable} – ${c.lastUsable}`,
              `Usable   : ${c.usableHosts} (${c.totalAddresses} total) · ${c.scope}`,
            ].join('\n')
          );
          return;
        }
        case 'b64enc':
          if (!arg) {
            respond('Usage: b64enc <text>', 'error');
            return;
          }
          respond(Buffer.from(arg, 'utf8').toString('base64'));
          return;
        case 'b64dec':
          if (!arg) {
            respond('Usage: b64dec <base64>', 'error');
            return;
          }
          respond(Buffer.from(arg, 'base64').toString('utf8'));
          return;
        case 'jwt':
          if (!arg) {
            respond('Usage: jwt <token>', 'error');
            return;
          }
          respond(JSON.stringify(decodeJwtUnverified(arg), null, 2));
          return;
        case 'clear':
          respond('__CLEAR__', 'info');
          return;
        default:
          respond(`Unknown command: "${cmd}". Type "help" for available safe SENTOOL commands.`, 'error');
      }
    } catch (err) {
      respond(err instanceof Error ? err.message : 'Command execution failed.', 'error');
    }
  });

  // Explicit 404 JSON for unmatched /api/* endpoints (prevents SPA HTML fallback returning 200)
  router.use((req: Request, res: Response) => {
    res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
  });

  // API error handler
  router.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    logActivity('error', 'api', 'API request error', err.message || 'Unhandled error');
    res.status(500).json({ error: 'Internal server error.' });
  });

  return router;
}
