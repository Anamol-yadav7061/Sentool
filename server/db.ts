import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_ROOT, ensureDataDirectories, resolveInsideDir, sanitizeFilename } from './security.ts';

const dbFileName = sanitizeFilename(process.env.SENTOOL_DB_FILE || 'sentool.db');
ensureDataDirectories();
export const DB_PATH = resolveInsideDir(DATA_ROOT, dbFileName);

export const db = new DatabaseSync(DB_PATH);

export function initDatabase(): void {
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tools (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      version TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL,
      runtime TEXT NOT NULL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      platforms_json TEXT NOT NULL,
      permissions_json TEXT NOT NULL,
      execution_count INTEGER NOT NULL DEFAULT 0,
      last_used_at TEXT,
      requires_network INTEGER NOT NULL DEFAULT 0,
      doc_summary TEXT NOT NULL,
      input_schema_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      tool_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      mode TEXT NOT NULL,
      input_json TEXT NOT NULL,
      output_json TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level TEXT NOT NULL,
      category TEXT NOT NULL,
      event TEXT NOT NULL,
      detail TEXT NOT NULL,
      tool_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      category TEXT NOT NULL,
      tool_id TEXT,
      task_id TEXT,
      content_json TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'json',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS plugins (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      version TEXT NOT NULL,
      author TEXT NOT NULL,
      description TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      permissions_json TEXT NOT NULL,
      runtime TEXT NOT NULL,
      installed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      severity TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS search_providers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      modality TEXT NOT NULL,
      scope TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      endpoint_url TEXT NOT NULL DEFAULT '',
      requires_api_key INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL,
      note TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS local_index (
      id TEXT PRIMARY KEY,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      tags TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vault_files (
      id TEXT PRIMARY KEY,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS visual_images (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      preview_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      extension TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      sha512 TEXT NOT NULL,
      dhash TEXT NOT NULL,
      phash TEXT NOT NULL,
      metadata_json TEXT,
      forensics_json TEXT,
      last_ocr_json TEXT,
      last_symbols_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS visual_analyses (
      id TEXT PRIMARY KEY,
      image_id TEXT NOT NULL,
      analysis_type TEXT NOT NULL,
      variant TEXT NOT NULL,
      summary TEXT NOT NULL,
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS visual_regions (
      id TEXT PRIMARY KEY,
      image_id TEXT NOT NULL,
      x INTEGER NOT NULL,
      y INTEGER NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      label TEXT NOT NULL,
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS media_videos (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      extension TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      duration_sec REAL NOT NULL DEFAULT 0,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      fps REAL NOT NULL DEFAULT 0,
      codec_summary TEXT NOT NULL DEFAULT '',
      metadata_json TEXT,
      integrity_json TEXT,
      sha256 TEXT NOT NULL,
      sha512 TEXT NOT NULL,
      subtitles_json TEXT,
      waveform_json TEXT,
      transcript_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS media_frames (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      timestamp_ms INTEGER NOT NULL,
      mode TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      dhash TEXT NOT NULL DEFAULT '',
      duplicate_of_id TEXT,
      ocr_json TEXT,
      symbols_json TEXT,
      promoted_visual_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS provider_secrets (
      provider_id TEXT PRIMARY KEY,
      auth_method TEXT NOT NULL DEFAULT 'none',
      auth_header TEXT NOT NULL DEFAULT 'Authorization',
      encrypted_key TEXT NOT NULL DEFAULT '',
      key_hint TEXT NOT NULL DEFAULT '',
      tier TEXT NOT NULL DEFAULT 'free',
      rate_limit_rpm INTEGER NOT NULL DEFAULT 30,
      supported_types_json TEXT NOT NULL DEFAULT '[]',
      custom_headers_json TEXT NOT NULL DEFAULT '{}',
      last_tested_at TEXT,
      last_test_status TEXT,
      docs_note TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS osint_lookups (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      target TEXT NOT NULL,
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS imported_datasets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      format TEXT NOT NULL,
      row_count INTEGER NOT NULL,
      preview_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS investigation_projects (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      scope_note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS investigation_items (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      item_type TEXT NOT NULL,
      title TEXT NOT NULL,
      source_name TEXT NOT NULL,
      source_url TEXT NOT NULL DEFAULT '',
      collected_at TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      note_text TEXT NOT NULL DEFAULT '',
      linked_item_ids_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS pcap_captures (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      format TEXT NOT NULL,
      packet_count INTEGER NOT NULL DEFAULT 0,
      duration_sec REAL NOT NULL DEFAULT 0,
      sha256 TEXT NOT NULL,
      sha512 TEXT NOT NULL,
      summary_json TEXT NOT NULL DEFAULT '{}',
      packets_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dataset_rows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dataset_id TEXT NOT NULL,
      row_index INTEGER NOT NULL,
      row_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dataset_rows_dataset_id ON dataset_rows(dataset_id);

    CREATE TABLE IF NOT EXISTS evidence_custody (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      evidence_type TEXT NOT NULL,
      evidence_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      action TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT 'local-operator',
      detail TEXT NOT NULL DEFAULT '',
      prev_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS forensic_records (
      id TEXT PRIMARY KEY,
      vault_file_id TEXT,
      file_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      sha512 TEXT NOT NULL,
      md5 TEXT NOT NULL,
      sha1 TEXT NOT NULL,
      signature_type TEXT NOT NULL,
      mime_guess TEXT NOT NULL,
      detection_json TEXT NOT NULL DEFAULT '{}',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      archive_json TEXT NOT NULL DEFAULT 'null',
      log_summary_json TEXT NOT NULL DEFAULT 'null',
      timeline_json TEXT NOT NULL DEFAULT '[]',
      integrity_status TEXT NOT NULL DEFAULT 'intact',
      custody_note TEXT NOT NULL DEFAULT '',
      read_only INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS diagnostic_history (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      target TEXT NOT NULL,
      summary TEXT NOT NULL,
      latency_ms REAL,
      result_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS remote_tokens (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      token_prefix TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'operator',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      last_used_at TEXT
    );
  `);

  runSafeMigrations();
  seedInitialData();
}

function hasColumn(table: string, col: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === col);
}

function runSafeMigrations(): void {
  if (!hasColumn('imported_datasets', 'schema_json')) {
    db.exec(`ALTER TABLE imported_datasets ADD COLUMN schema_json TEXT NOT NULL DEFAULT '[]';`);
  }
  if (!hasColumn('imported_datasets', 'sha256')) {
    db.exec(`ALTER TABLE imported_datasets ADD COLUMN sha256 TEXT NOT NULL DEFAULT '';`);
  }
  if (!hasColumn('plugins', 'manifest_json')) {
    db.exec(`ALTER TABLE plugins ADD COLUMN manifest_json TEXT NOT NULL DEFAULT '{}';`);
  }
  if (!hasColumn('plugins', 'min_version')) {
    db.exec(`ALTER TABLE plugins ADD COLUMN min_version TEXT NOT NULL DEFAULT '1.0.0';`);
  }
  if (!hasColumn('plugins', 'dependencies_json')) {
    db.exec(`ALTER TABLE plugins ADD COLUMN dependencies_json TEXT NOT NULL DEFAULT '[]';`);
  }
  if (!hasColumn('plugins', 'changelog')) {
    db.exec(`ALTER TABLE plugins ADD COLUMN changelog TEXT NOT NULL DEFAULT '';`);
  }
  if (!hasColumn('reports', 'project_id')) {
    db.exec(`ALTER TABLE reports ADD COLUMN project_id TEXT;`);
  }
  if (!hasColumn('reports', 'source_refs_json')) {
    db.exec(`ALTER TABLE reports ADD COLUMN source_refs_json TEXT NOT NULL DEFAULT '[]';`);
  }
  if (!hasColumn('reports', 'technical_notes')) {
    db.exec(`ALTER TABLE reports ADD COLUMN technical_notes TEXT NOT NULL DEFAULT '';`);
  }
  if (!hasColumn('reports', 'privacy_warning')) {
    db.exec(`ALTER TABLE reports ADD COLUMN privacy_warning TEXT NOT NULL DEFAULT 'Internal local workspace report. Review before external distribution.';`);
  }

  // Reconcile orphaned tasks left queued/running before a server restart
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE tasks
     SET status = 'failed',
         error_message = 'Interrupted by server restart before completion.',
         completed_at = COALESCE(completed_at, ?)
     WHERE status IN ('queued', 'running')`
  ).run(now);
}

function nowIso(): string {
  return new Date().toISOString();
}

export function logActivity(
  level: 'info' | 'warning' | 'error',
  category: string,
  event: string,
  detail: string,
  toolId: string | null = null
): void {
  db.prepare(
    `INSERT INTO activity_logs (level, category, event, detail, tool_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(level, category, event, detail, toolId, nowIso());
}

export function computeCustodyHash(parts: {
  evidenceType: string;
  evidenceId: string;
  fileName: string;
  action: string;
  sha256: string;
  actor: string;
  detail: string;
  prevHash: string;
  createdAt: string;
}): string {
  const payload = [
    parts.evidenceType,
    parts.evidenceId,
    parts.fileName,
    parts.action,
    parts.sha256,
    parts.actor,
    parts.detail,
    parts.prevHash,
    parts.createdAt,
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export function appendCustodyEvent(params: {
  evidenceType: 'vault' | 'visual' | 'media' | 'pcap' | 'dataset' | 'investigation' | 'forensic';
  evidenceId: string;
  fileName: string;
  action: 'ingested' | 'analyzed' | 'exported' | 'promoted' | 'deleted' | 'verified';
  sha256: string;
  detail: string;
  actor?: string;
}) {
  const last = db
    .prepare(`SELECT entry_hash FROM evidence_custody ORDER BY seq DESC LIMIT 1`)
    .get() as { entry_hash: string } | undefined;
  const prevHash = last?.entry_hash || 'GENESIS_0000000000000000';
  const createdAt = nowIso();
  const actor = params.actor || 'local-operator';
  const entryHash = computeCustodyHash({
    evidenceType: params.evidenceType,
    evidenceId: params.evidenceId,
    fileName: params.fileName,
    action: params.action,
    sha256: params.sha256,
    actor,
    detail: params.detail,
    prevHash,
    createdAt,
  });

  const res = db
    .prepare(
      `INSERT INTO evidence_custody
       (evidence_type, evidence_id, file_name, action, sha256, actor, detail, prev_hash, entry_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.evidenceType,
      params.evidenceId,
      params.fileName,
      params.action,
      params.sha256,
      actor,
      params.detail,
      prevHash,
      entryHash,
      createdAt
    );

  return {
    seq: Number(res.lastInsertRowid),
    entryHash,
    prevHash,
    createdAt,
  };
}

export function verifyCustodyChain(): {
  chainValid: boolean;
  totalEntries: number;
  brokenAtSeq: number | null;
  reason: string | null;
} {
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

  let expectedPrev = 'GENESIS_0000000000000000';
  for (const row of rows) {
    if (row.prev_hash !== expectedPrev) {
      return {
        chainValid: false,
        totalEntries: rows.length,
        brokenAtSeq: row.seq,
        reason: `Previous hash mismatch at sequence #${row.seq}.`,
      };
    }
    const recomputed = computeCustodyHash({
      evidenceType: row.evidence_type,
      evidenceId: row.evidence_id,
      fileName: row.file_name,
      action: row.action,
      sha256: row.sha256,
      actor: row.actor,
      detail: row.detail,
      prevHash: row.prev_hash,
      createdAt: row.created_at,
    });
    if (recomputed !== row.entry_hash) {
      return {
        chainValid: false,
        totalEntries: rows.length,
        brokenAtSeq: row.seq,
        reason: `Entry digest tampered at sequence #${row.seq}.`,
      };
    }
    expectedPrev = row.entry_hash;
  }

  return {
    chainValid: true,
    totalEntries: rows.length,
    brokenAtSeq: null,
    reason: null,
  };
}

export function upsertLocalIndex(
  id: string,
  sourceType: string,
  sourceId: string,
  title: string,
  content: string,
  tags: string
): void {
  db.prepare(
    `INSERT INTO local_index (id, source_type, source_id, title, content, tags, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       content = excluded.content,
       tags = excluded.tags,
       updated_at = excluded.updated_at`
  ).run(id, sourceType, sourceId, title, content, tags, nowIso());
}

export function getSetting(key: string, fallback = ''): string {
  const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}

export function setSetting(key: string, value: string): void {
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value, nowIso());
}

export function getSqliteFileSize(): number {
  try {
    return fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;
  } catch {
    return 0;
  }
}

export function getTableCount(): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
    .get() as { cnt: number };
  return row.cnt;
}

export function hashBearerToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

export function mintRemoteToken(label: string, ttlHours = 24, scope: 'operator' | 'readonly' = 'operator') {
  const rawToken = `snt_${crypto.randomBytes(24).toString('base64url')}`;
  const id = `tok-${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = nowIso();
  const safeHours = Math.min(24 * 90, Math.max(1 / 60, ttlHours));
  const expiresAt = new Date(Date.now() + safeHours * 3600 * 1000).toISOString();
  const tokenHash = hashBearerToken(rawToken);
  const tokenPrefix = rawToken.slice(0, 10);

  db.prepare(
    `INSERT INTO remote_tokens (id, label, token_prefix, token_hash, scope, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, label.trim().slice(0, 80) || 'Operator Token', tokenPrefix, tokenHash, scope, createdAt, expiresAt);

  return {
    token: {
      id,
      label: label.trim().slice(0, 80) || 'Operator Token',
      tokenPrefix,
      scope,
      createdAt,
      expiresAt,
      revokedAt: null as string | null,
      lastUsedAt: null as string | null,
      active: true,
    },
    plainTextToken: rawToken,
  };
}

export function listRemoteTokens() {
  const now = Date.now();
  const rows = db
    .prepare(
      `SELECT id, label, token_prefix, scope, created_at, expires_at, revoked_at, last_used_at
       FROM remote_tokens ORDER BY created_at DESC LIMIT 50`
    )
    .all() as Array<{
    id: string;
    label: string;
    token_prefix: string;
    scope: string;
    created_at: string;
    expires_at: string;
    revoked_at: string | null;
    last_used_at: string | null;
  }>;

  return rows.map((r) => {
    const expired = Date.parse(r.expires_at) <= now;
    return {
      id: r.id,
      label: r.label,
      tokenPrefix: r.token_prefix,
      scope: r.scope as 'operator' | 'readonly',
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      revokedAt: r.revoked_at,
      lastUsedAt: r.last_used_at,
      expired,
      active: !r.revoked_at && !expired,
    };
  });
}

export function verifyRemoteToken(rawToken: string): { valid: boolean; reason?: string; tokenId?: string; scope?: string } {
  const tokenHash = hashBearerToken(rawToken);
  const row = db
    .prepare(`SELECT id, scope, expires_at, revoked_at FROM remote_tokens WHERE token_hash = ?`)
    .get(tokenHash) as
    | { id: string; scope: string; expires_at: string; revoked_at: string | null }
    | undefined;
  if (!row) return { valid: false, reason: 'Unrecognized access token.' };
  if (row.revoked_at) return { valid: false, reason: 'Token has been revoked.' };
  if (Date.parse(row.expires_at) <= Date.now()) return { valid: false, reason: 'Token has expired.' };
  db.prepare(`UPDATE remote_tokens SET last_used_at = ? WHERE id = ?`).run(nowIso(), row.id);
  return { valid: true, tokenId: row.id, scope: row.scope };
}

export function revokeRemoteToken(tokenId: string): boolean {
  const res = db
    .prepare(`UPDATE remote_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?`)
    .run(nowIso(), tokenId);
  return res.changes > 0;
}

export function rotateRemoteToken(tokenId: string, ttlHours = 24) {
  const existing = db
    .prepare(`SELECT id, label, scope FROM remote_tokens WHERE id = ?`)
    .get(tokenId) as { id: string; label: string; scope: 'operator' | 'readonly' } | undefined;
  if (!existing) return null;
  revokeRemoteToken(existing.id);
  return mintRemoteToken(`${existing.label} (rotated)`, ttlHours, existing.scope || 'operator');
}

function seedInitialData(): void {
  const ts = nowIso();

  // Default persistent settings
  const effectivePort = process.env.PORT || process.env.SENTOOL_PORT || '3000';
  const effectiveHost = process.env.SENTOOL_HOST || (process.env.APP_URL ? '0.0.0.0' : '127.0.0.1');
  const parsedUploadBytes = Number(process.env.SENTOOL_MAX_UPLOAD_BYTES);
  const safeUploadBytes =
    Number.isFinite(parsedUploadBytes) && parsedUploadBytes > 0 ? parsedUploadBytes : 10485760;

  const defaultSettings: [string, string][] = [
    ['theme', 'dark'],
    ['bindHost', effectiveHost],
    ['port', effectivePort],
    ['offlineMode', 'auto'],
    ['maxUploadMb', String(Math.round(safeUploadBytes / (1024 * 1024)))],
    ['defaultSearchScope', 'hybrid'],
    ['autoSaveReports', 'false'],
    ['logRetentionDays', '30'],
    ['whisperUrl', process.env.SENTOOL_WHISPER_URL || 'http://127.0.0.1:8000'],
    ['whisperModel', 'base'],
    ['whisperServerKind', 'auto'],
    ['allowCloudWhisper', 'false'],
  ];

  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)`
  );
  for (const [k, v] of defaultSettings) {
    insertSetting.run(k, v, ts);
  }

  // Tool registry: Part 1 working local foundation tools + honestly marked Part 2–4 adapter modules
  const toolSeed = [
    {
      id: 'core.hash-digest',
      name: 'Hash Digest Generator',
      category: 'Digital Forensics',
      version: '1.0.0',
      description: 'Computes MD5, SHA-1, SHA-256, and SHA-512 cryptographic digests locally for text inputs.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 1,
      platforms: ['windows', 'macos', 'linux', 'android', 'ios', 'web', 'localhost'],
      permissions: [],
      requiresNetwork: 0,
      docSummary:
        'Generates deterministic message digests via Node.js native crypto API without transmitting data externally. Suitable for verifying snippet checksums and creating baseline evidence hashes.',
      inputSchema: [
        {
          key: 'text',
          label: 'Input Text',
          type: 'textarea',
          placeholder: 'Paste text, artifact content, or payload to hash...',
          required: true,
        },
      ],
    },
    {
      id: 'net.cidr-calc',
      name: 'IPv4 CIDR Calculator',
      category: 'Network',
      version: '1.0.0',
      description: 'Calculates network address, broadcast, subnet mask, wildcard mask, host bounds, and RFC 1918 scope.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 1,
      platforms: ['windows', 'macos', 'linux', 'android', 'ios', 'web', 'localhost'],
      permissions: [],
      requiresNetwork: 0,
      docSummary:
        'Performs deterministic bitwise IPv4 subnetting locally. Identifies loopback, private RFC 1918, and public address blocks without issuing DNS or network probes.',
      inputSchema: [
        {
          key: 'cidr',
          label: 'CIDR Notation',
          type: 'text',
          placeholder: '192.168.10.0/24',
          defaultValue: '192.168.10.0/24',
          required: true,
        },
      ],
    },
    {
      id: 'sec.jwt-inspector',
      name: 'JWT Structural Inspector',
      category: 'Cybersecurity',
      version: '1.0.0',
      description: 'Decodes JWT header and payload claims locally and evaluates issued/expiration timestamps.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 1,
      platforms: ['windows', 'macos', 'linux', 'android', 'ios', 'web', 'localhost'],
      permissions: [],
      requiresNetwork: 0,
      docSummary:
        'Inspects Base64URL-encoded JSON Web Token segments without verifying cryptographic signatures or transmitting tokens over the network.',
      inputSchema: [
        {
          key: 'token',
          label: 'JWT Token',
          type: 'textarea',
          placeholder: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
          required: true,
          helpText: 'Do not paste live production credentials into shared environments.',
        },
      ],
    },
    {
      id: 'sec.password-entropy',
      name: 'Password Entropy Analyzer',
      category: 'Cybersecurity',
      version: '1.0.0',
      description: 'Measures character pool diversity, estimated entropy bits, and actionable hardening suggestions.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 0,
      platforms: ['windows', 'macos', 'linux', 'android', 'ios', 'web', 'localhost'],
      permissions: [],
      requiresNetwork: 0,
      docSummary:
        'Evaluates password entropy in memory only. Raw passwords are scrubbed before saving task records or activity logs.',
      inputSchema: [
        {
          key: 'password',
          label: 'Candidate Password',
          type: 'password',
          placeholder: 'Enter a candidate passphrase to analyze',
          required: true,
          helpText: 'Evaluated in memory and never written to SQLite.',
        },
      ],
    },
    {
      id: 'forensics.ioc-extractor',
      name: 'IOC Artifact Extractor',
      category: 'Digital Forensics',
      version: '1.0.0',
      description: 'Extracts deduplicated IPv4 addresses, domains, URLs, emails, MD5, SHA-1, and SHA-256 indicators from logs.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 0,
      platforms: ['windows', 'macos', 'linux', 'android', 'ios', 'web', 'localhost'],
      permissions: [],
      requiresNetwork: 0,
      docSummary:
        'Parses raw incident reports, firewall logs, or email headers offline to extract structured Indicators of Compromise ready to export into a Report.',
      inputSchema: [
        {
          key: 'text',
          label: 'Raw Log or Artifact Text',
          type: 'textarea',
          placeholder: 'Paste log lines, headers, or notes containing IPs, URLs, emails, or hashes...',
          required: true,
        },
      ],
    },
    {
      id: 'dev.codec-transform',
      name: 'Base64 / Hex / URL Codec',
      category: 'Developer',
      version: '1.0.0',
      description: 'Encodes and decodes text payloads using Base64, Hexadecimal, or URL component encoding locally.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 0,
      platforms: ['windows', 'macos', 'linux', 'android', 'ios', 'web', 'localhost'],
      permissions: [],
      requiresNetwork: 0,
      docSummary:
        'Utility module for rapid encoding and decoding transformations during debugging, log analysis, and protocol inspection.',
      inputSchema: [
        {
          key: 'operation',
          label: 'Operation',
          type: 'select',
          defaultValue: 'b64-encode',
          required: true,
          options: [
            { label: 'Base64 Encode', value: 'b64-encode' },
            { label: 'Base64 Decode', value: 'b64-decode' },
            { label: 'Hex Encode', value: 'hex-encode' },
            { label: 'Hex Decode', value: 'hex-decode' },
            { label: 'URL Encode', value: 'url-encode' },
            { label: 'URL Decode', value: 'url-decode' },
          ],
        },
        {
          key: 'text',
          label: 'Input Payload',
          type: 'textarea',
          placeholder: 'Enter text or encoded string...',
          required: true,
        },
      ],
    },
    {
      id: 'dev.json-validator',
      name: 'JSON Formatter & Validator',
      category: 'Developer',
      version: '1.0.0',
      description: 'Validates JSON syntax, counts structural keys/depth, and returns normalized pretty-printed output.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 0,
      platforms: ['windows', 'macos', 'linux', 'android', 'ios', 'web', 'localhost'],
      permissions: [],
      requiresNetwork: 0,
      docSummary:
        'Parses raw JSON documents locally and summarizes top-level keys, nesting depth, and byte length.',
      inputSchema: [
        {
          key: 'json',
          label: 'JSON Payload',
          type: 'textarea',
          placeholder: '{"service": "sentool", "status": "ok"}',
          required: true,
        },
      ],
    },
    {
      id: 'sys.env-snapshot',
      name: 'Runtime Environment Snapshot',
      category: 'System',
      version: '1.0.0',
      description: 'Captures live Node runtime, OS platform, architecture, memory usage, and SQLite health metrics.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 0,
      platforms: ['windows', 'macos', 'linux', 'localhost'],
      permissions: ['system:info'],
      requiresNetwork: 0,
      docSummary:
        'Reads non-sensitive host runtime metadata from the active localhost backend and stores a timestamped diagnostic snapshot.',
      inputSchema: [
        {
          key: 'label',
          label: 'Snapshot Label',
          type: 'text',
          defaultValue: 'Baseline Environment Check',
          placeholder: 'Optional note for this snapshot',
        },
      ],
    },
    // Honestly declared Part 2–4 adapter modules (no fake execution)
    {
      id: 'osint.domain-intel',
      name: 'Domain & DNS Intelligence',
      category: 'OSINT',
      version: '3.0.0',
      description: 'Live DNS records, SPF/DMARC/DKIM, RDAP registration, crt.sh subdomains, TLS cert, and HTTP security headers.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 1,
      platforms: ['windows', 'macos', 'linux', 'web', 'localhost'],
      permissions: ['network:outbound'],
      requiresNetwork: 1,
      docSummary:
        'Executes on-demand zero-key DNS, TLS, RDAP, Certificate Transparency (crt.sh), and HTTP security header checks.',
      inputSchema: [],
    },
    {
      id: 'osint.username-enum',
      name: 'Username & Profile Intelligence',
      category: 'OSINT',
      version: '3.0.0',
      description: 'Public handle availability checks, official GitHub REST recon, and username variation generation.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 0,
      platforms: ['windows', 'macos', 'linux', 'web', 'localhost'],
      permissions: ['network:outbound'],
      requiresNetwork: 1,
      docSummary:
        'Checks public developer and community handles using official APIs and permitted public endpoints without scraping private profiles.',
      inputSchema: [],
    },
    {
      id: 'media.video-intel',
      name: 'Video & Audio Intelligence Engine',
      category: 'Media & OCR',
      version: '3.0.0',
      description: 'FFmpeg metadata, frame/scene extraction, video range OCR, subtitle extraction, waveform, and local Whisper.',
      status: 'ready',
      runtime: 'ffmpeg',
      isFavorite: 1,
      platforms: ['windows', 'macos', 'linux', 'localhost'],
      permissions: ['filesystem:read', 'filesystem:write', 'media:decode', 'ocr:local'],
      requiresNetwork: 0,
      docSummary:
        'Processes video, keyframes, frame OCR, audio waveforms, and embedded subtitles offline with FFmpeg and optional local Whisper servers.',
      inputSchema: [],
    },
    {
      id: 'osint.ip-email-intel',
      name: 'IP, Email & Org Intelligence',
      category: 'OSINT',
      version: '3.0.0',
      description: 'IPv4/IPv6 ASN/RDAP/PTR/geo recon plus email MX/SPF/DMARC and organization public metadata.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 0,
      platforms: ['windows', 'macos', 'linux', 'web', 'localhost'],
      permissions: ['network:outbound'],
      requiresNetwork: 1,
      docSummary:
        'Resolves public ASN, RDAP network ownership, reverse PTR, approximate regional geo, email DNS hygiene, and optional authorized breach APIs.',
      inputSchema: [],
    },
    {
      id: 'media.exif-inspector',
      name: 'Image Metadata & EXIF Explorer',
      category: 'Media & OCR',
      version: '2.0.0',
      description: 'Extracts EXIF, IPTC, XMP, ICC profile, GPS (masked by default), and embedded thumbnails locally.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 1,
      platforms: ['windows', 'macos', 'linux', 'web', 'localhost'],
      permissions: ['filesystem:read', 'media:decode'],
      requiresNetwork: 0,
      docSummary:
        'Parses real image binary headers using exifr and sharp without external uploads. Protects sensitive GPS fields until explicitly revealed.',
      inputSchema: [],
    },
    {
      id: 'media.local-ocr',
      name: 'Visual Intelligence & Local OCR Engine',
      category: 'Media & OCR',
      version: '2.0.0',
      description: 'Offline English + Hindi OCR, low-visibility enhancement, barcode/symbol detection, and ELA forensics.',
      status: 'ready',
      runtime: 'local-ocr',
      isFavorite: 1,
      platforms: ['windows', 'macos', 'linux', 'web', 'localhost'],
      permissions: ['filesystem:read', 'filesystem:write', 'ocr:local', 'media:decode'],
      requiresNetwork: 0,
      docSummary:
        'Powered locally by Tesseract OCR (eng + hin traineddata), Sharp/Jimp preprocessing, ZXing/jsQR symbol decoding, and perceptual hashing.',
      inputSchema: [],
    },
    {
      id: 'net.pcap-analyzer',
      name: 'PCAP & Packet Flow Analyzer',
      category: 'Network',
      version: '2.0.0',
      description: 'Offline binary parser for libpcap (.pcap) and .pcapng packet captures with protocol, DNS, TLS SNI, and anomaly summaries.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 1,
      platforms: ['windows', 'macos', 'linux', 'web', 'localhost'],
      permissions: ['filesystem:read', 'network:passive'],
      requiresNetwork: 0,
      docSummary:
        'Parses raw .pcap and .pcapng binary capture files offline without raw socket privileges or tshark.',
      inputSchema: [],
    },
    {
      id: 'net.diagnostics-suite',
      name: 'Network Diagnostics & TLS Inspector',
      category: 'Network',
      version: '4.0.0',
      description: 'Live host NICs, IPv4/IPv6 utilities, on-demand DNS/latency/HTTP diagnostics, TLS cert inspection, and traffic charts.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 1,
      platforms: ['windows', 'macos', 'linux', 'web', 'localhost'],
      permissions: ['network:outbound', 'network:passive', 'system:info'],
      requiresNetwork: 1,
      docSummary:
        'Executes explicit, SSRF-guarded network diagnostics (DNS, TCP latency, TLS handshake inspection, HTTP headers) alongside local interface statistics.',
      inputSchema: [],
    },
    {
      id: 'forensics.file-inspector',
      name: 'Digital Forensics Workbench',
      category: 'Digital Forensics',
      version: '4.0.0',
      description: 'Read-only magic-byte signatures, SHA-256/512 hashing, duplicate checks, EXIF/PDF/OOXML/ZIP inspection, log analysis, and diffing.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 1,
      platforms: ['windows', 'macos', 'linux', 'web', 'localhost'],
      permissions: ['filesystem:read'],
      requiresNetwork: 0,
      docSummary:
        'Analyzes binary files and evidence artifacts non-destructively while locking stored Vault/Forensic sources read-only and recording custody events.',
      inputSchema: [],
    },
    {
      id: 'dev.toolbox-suite',
      name: 'Developer Toolbox & GitHub Explorer',
      category: 'Developer',
      version: '4.0.0',
      description: 'Offline text/XML/YAML/CSV/JSON utilities, Base64/Unicode/HTML/JWT codecs, crypto generators, QR codec, and GitHub public API explorer.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 0,
      platforms: ['windows', 'macos', 'linux', 'web', 'localhost'],
      permissions: ['network:outbound'],
      requiresNetwork: 0,
      docSummary:
        'Comprehensive developer utilities plus on-demand GitHub public repo, release, and commit lookups.',
      inputSchema: [],
    },
    {
      id: 'sys.host-inspector',
      name: 'System Intelligence & Platform Inspector',
      category: 'System',
      version: '4.0.0',
      description: 'Non-privileged host OS, CPU, RAM, storage, interface, service/package telemetry plus cross-platform adapter matrix.',
      status: 'ready',
      runtime: 'local-node',
      isFavorite: 0,
      platforms: ['windows', 'macos', 'linux', 'android', 'localhost'],
      permissions: ['system:info'],
      requiresNetwork: 0,
      docSummary:
        'Reads real OS and Linux host telemetry without root access while transparently reporting unsupported native targets.',
      inputSchema: [],
    },
    {
      id: 'net.port-scanner',
      name: 'Authorized TCP Port Auditor',
      category: 'Network',
      version: '0.1.0',
      description: 'Planned native desktop Rust module for auditing explicitly authorized hosts and local interfaces.',
      status: 'planned',
      runtime: 'tauri-rust',
      isFavorite: 0,
      platforms: ['windows', 'macos', 'linux', 'localhost'],
      permissions: ['network:outbound', 'process:exec'],
      requiresNetwork: 1,
      docSummary:
        'Raw socket scanning cannot run inside standard web browsers. Scheduled for the Tauri/Rust desktop adapter.',
      inputSchema: [],
    },
    {
      id: 'forensics.file-carver',
      name: 'Disk Image Signature Carver',
      category: 'Digital Forensics',
      version: '0.1.0',
      description: 'Planned native Rust module for raw block-device imaging and disk partition carving.',
      status: 'planned',
      runtime: 'tauri-rust',
      isFavorite: 0,
      platforms: ['windows', 'macos', 'linux'],
      permissions: ['filesystem:read', 'filesystem:write'],
      requiresNetwork: 0,
      docSummary:
        'Requires direct native block-device permissions via Tauri/Rust. Explicitly unavailable on web, Android, and iOS sandboxes.',
      inputSchema: [],
    },
  ];

  const insertTool = db.prepare(
    `INSERT OR IGNORE INTO tools
      (id, name, category, version, description, status, runtime, is_favorite, platforms_json, permissions_json, execution_count, last_used_at, requires_network, doc_summary, input_schema_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?)`
  );

  for (const t of toolSeed) {
    insertTool.run(
      t.id,
      t.name,
      t.category,
      t.version,
      t.description,
      t.status,
      t.runtime,
      t.isFavorite,
      JSON.stringify(t.platforms),
      JSON.stringify(t.permissions),
      t.requiresNetwork,
      t.docSummary,
      JSON.stringify(t.inputSchema)
    );
    upsertLocalIndex(
      `tool:${t.id}`,
      'tool',
      t.id,
      t.name,
      `${t.category} ${t.description} ${t.docSummary}`,
      `${t.category},${t.runtime},${t.status}`
    );
  }

  // Upgrade Part 1/2 placeholders for Visual, Media & OSINT Intelligence tools on existing databases
  const upgradeTool = db.prepare(
    `UPDATE tools
     SET name = ?, version = ?, description = ?, status = ?, runtime = ?,
         platforms_json = ?, permissions_json = ?, requires_network = ?, doc_summary = ?
     WHERE id = ? AND version != ?`
  );
  for (const t of toolSeed.filter((item) =>
    [
      'media.exif-inspector',
      'media.local-ocr',
      'media.video-intel',
      'osint.domain-intel',
      'osint.username-enum',
      'osint.ip-email-intel',
    ].includes(item.id)
  )) {
    upgradeTool.run(
      t.name,
      t.version,
      t.description,
      t.status,
      t.runtime,
      JSON.stringify(t.platforms),
      JSON.stringify(t.permissions),
      t.requiresNetwork,
      t.docSummary,
      t.id,
      t.version
    );
  }

  // Plugins
  const insertPlugin = db.prepare(
    `INSERT OR IGNORE INTO plugins
      (id, name, version, author, description, enabled, permissions_json, runtime, installed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const pluginSeed = [
    {
      id: 'plugin.core-crypto',
      name: 'Core Crypto & Hashing',
      version: '1.0.0',
      author: 'SENTOOL Core',
      description: 'Provides native digest generation, JWT inspection, codec transforms, and password entropy analysis.',
      enabled: 1,
      permissions: [],
      runtime: 'local-node',
    },
    {
      id: 'plugin.local-vault',
      name: 'Secure Local Vault',
      version: '1.0.0',
      author: 'SENTOOL Core',
      description: 'Manages confined file storage under data/vault with SHA-256 verification and strict path guards.',
      enabled: 1,
      permissions: ['filesystem:read', 'filesystem:write'],
      runtime: 'local-node',
    },
    {
      id: 'plugin.python-bridge',
      name: 'Python FastAPI Worker Bridge',
      version: '0.1.0',
      author: 'SENTOOL Adapters',
      description: 'Interface adapter prepared for Part 2 OSINT and forensics workers running on localhost Python FastAPI.',
      enabled: 0,
      permissions: ['network:outbound', 'process:exec'],
      runtime: 'python-fastapi',
    },
    {
      id: 'plugin.ffmpeg-ocr',
      name: 'FFmpeg & Local OCR Adapter',
      version: '3.0.0',
      author: 'SENTOOL Core',
      description: 'Active offline video metadata, frame extraction, audio waveform, embedded subtitles, and local OCR indexing.',
      enabled: 1,
      permissions: ['filesystem:read', 'media:decode', 'ocr:local', 'process:exec'],
      runtime: 'ffmpeg',
    },
    {
      id: 'plugin.pcap-inspector',
      name: 'Binary PCAP / PCAPNG Dissector',
      version: '2.0.0',
      author: 'SENTOOL Core',
      description: 'Offline Ethernet/IPv4/IPv6/TCP/UDP/DNS/HTTP/TLS-SNI capture analyzer for .pcap and .pcapng artifacts.',
      enabled: 1,
      permissions: ['filesystem:read', 'network:passive'],
      runtime: 'local-node',
    },
  ];

  for (const p of pluginSeed) {
    insertPlugin.run(
      p.id,
      p.name,
      p.version,
      p.author,
      p.description,
      p.enabled,
      JSON.stringify(p.permissions),
      p.runtime,
      ts
    );
  }
  db.prepare(
    `UPDATE plugins SET version = '3.0.0', enabled = 1, description = ? WHERE id = 'plugin.ffmpeg-ocr' AND version = '0.1.0'`
  ).run('Active offline video metadata, frame extraction, audio waveform, embedded subtitles, and local OCR indexing.');

  // Search provider registry — zero-key public protocols + configurable encrypted API providers
  const insertProvider = db.prepare(
    `INSERT OR IGNORE INTO search_providers
      (id, name, modality, scope, enabled, endpoint_url, requires_api_key, status, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const providers = [
    ['prov.github', 'GitHub Public Repositories & Users', 'website', 'online', 1, 'https://api.github.com/search/repositories?q={query}&per_page=8', 0, 'ready', 'Official unauthenticated GitHub REST API (60 req/hr without token; optional Bearer token raises limit).'],
    ['prov.nvd', 'NIST NVD CVE Advisories', 'website', 'online', 1, 'https://services.nvd.nist.gov/rest/json/cves/2.0?keywordSearch={query}&resultsPerPage=8', 0, 'ready', 'Public National Vulnerability Database API (free, rate-limited without API key).'],
    ['prov.wikipedia', 'Wikipedia OpenSearch', 'website', 'online', 1, 'https://en.wikipedia.org/w/api.php?action=opensearch&search={query}&limit=6&format=json', 0, 'ready', 'Public encyclopedic entity & documentation lookup.'],
    ['prov.domain', 'Domain RDAP / crt.sh / DNS Engine', 'domain', 'online', 1, 'https://rdap.org/domain/{query}', 0, 'ready', 'Uses native Node DNS, TLS, and public RDAP / crt.sh APIs with zero keys required.'],
    ['prov.ip', 'IP ASN / RDAP / Geo Public Lookup', 'ip', 'online', 1, 'https://rdap.org/ip/{query}', 0, 'ready', 'Uses native PTR + Team Cymru ASN DNS + public RDAP and regional GeoIP APIs.'],
    ['prov.username', 'Public Developer & Community Handles', 'username', 'online', 1, 'https://api.github.com/users/{query}', 0, 'ready', 'Checks public GitHub, GitLab, npm, PyPI, Dev.to, HackerNews, and Keybase profiles.'],
    ['prov.image', 'Reverse Image Search Provider', 'image', 'online', 0, '', 1, 'unconfigured', 'Optional custom image-match JSON API endpoint; manual reverse-image links remain active locally.'],
    ['prov.video', 'Custom Video Intelligence API', 'video', 'online', 0, '', 1, 'unconfigured', 'Local FFmpeg analysis is active offline; optional external provider URL can be configured here.'],
    ['prov.document', 'Local OCR, Video & Dataset Index', 'document', 'local', 1, '', 0, 'ready', 'Active offline search across vault files, OCR images, video subtitles/transcripts, and CSV/JSON datasets.'],
    ['prov.virustotal', 'VirusTotal v3 Threat Intel', 'ip', 'online', 0, 'https://www.virustotal.com/api/v3/ip_addresses/{query}', 1, 'unconfigured', 'Optional API-keyed threat reputation provider (header: x-apikey). Free tier: 4 req/min.'],
    ['prov.abuseipdb', 'AbuseIPDB Reputation API', 'ip', 'online', 0, 'https://api.abuseipdb.com/api/v2/check?ipAddress={query}', 1, 'unconfigured', 'Optional API-keyed IP abuse reputation feed (header: Key). Free tier: 1,000 req/day.'],
    ['prov.hibp', 'Have I Been Pwned Breach API', 'website', 'online', 0, 'https://haveibeenpwned.com/api/v3/breachedaccount/{query}', 1, 'unconfigured', 'Optional authorized public breach check for emails/domains (header: hibp-api-key). Never checks passwords.'],
  ];

  for (const p of providers) {
    insertProvider.run(...p);
  }
  db.prepare(
    `UPDATE search_providers SET enabled = 1, status = 'ready', note = 'Local OCR, video subtitle/transcript & dataset indexing active.' WHERE id = 'prov.document' AND status = 'unconfigured'`
  ).run();

  const insertSecretMeta = db.prepare(
    `INSERT OR IGNORE INTO provider_secrets
      (provider_id, auth_method, auth_header, tier, rate_limit_rpm, supported_types_json, docs_note)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const secretMetaSeeds: [string, string, string, string, number, string, string][] = [
    ['prov.github', 'bearer', 'Authorization', 'freemium', 60, '["website","code","username"]', 'Optional GitHub personal access token increases rate limit from 60 to 5,000 req/hr.'],
    ['prov.nvd', 'header', 'apiKey', 'free', 10, '["website","advisory","cve"]', 'NIST NVD API key optional; unauthenticated calls are capped at ~5 req/30s.'],
    ['prov.wikipedia', 'none', 'Authorization', 'free', 60, '["website","docs"]', 'No API key required. Respects Wikimedia User-Agent policy.'],
    ['prov.domain', 'none', 'Authorization', 'free', 30, '["domain","tls","dns"]', 'Native Node DNS + TLS + public IANA RDAP + crt.sh.'],
    ['prov.ip', 'none', 'Authorization', 'free', 30, '["ip","asn","geo"]', 'Native reverse PTR + Team Cymru ASN + public RDAP + approximate regional GeoIP.'],
    ['prov.username', 'none', 'Authorization', 'free', 20, '["username","profile"]', 'Queries official public APIs and HTTP profile status without auth bypass.'],
    ['prov.virustotal', 'header', 'x-apikey', 'freemium', 4, '["ip","domain","hash"]', 'Requires VirusTotal v3 API key (x-apikey header). Free tier: 4 req/min, 500/day.'],
    ['prov.abuseipdb', 'header', 'Key', 'freemium', 30, '["ip","reputation"]', 'Requires AbuseIPDB v2 API key (Key header). Free tier: 1,000 checks/day.'],
    ['prov.hibp', 'header', 'hibp-api-key', 'paid', 10, '["email","breach"]', 'Requires paid HIBP v3 API key (hibp-api-key header). Checks public breach names only.'],
    ['prov.image', 'bearer', 'Authorization', 'paid', 30, '["image"]', 'Custom JSON reverse-image endpoint returning { results: [{ title, url, snippet }] }.'],
    ['prov.video', 'bearer', 'Authorization', 'paid', 20, '["video"]', 'Optional external video search endpoint.'],
    ['prov.document', 'none', 'Authorization', 'free', 999, '["local","ocr","dataset"]', 'Offline SQLite FTS/LIKE index across local artifacts and imported CSV/JSON datasets.'],
  ];
  for (const s of secretMetaSeeds) {
    insertSecretMeta.run(...s);
  }

  // Initial welcome report & notification & log only on fresh DB
  const reportCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM reports`).get() as { cnt: number }).cnt;
  if (reportCount === 0) {
    const reportId = 'rpt-foundation-001';
    const reportContent = {
      milestone: 'Part 1/4 Foundation',
      database: 'SQLite (WAL mode)',
      binding: `${effectiveHost}:${effectivePort}`,
      offlineReady: true,
      notes: 'All ready tools execute locally without outbound network dependencies.',
    };
    db.prepare(
      `INSERT INTO reports (id, title, summary, category, tool_id, task_id, content_json, format, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      reportId,
      'SENTOOL Foundation Verification Snapshot',
      'Initial baseline record confirming SQLite persistence, tool registry, and local security boundaries.',
      'System',
      'sys.env-snapshot',
      null,
      JSON.stringify(reportContent),
      'json',
      ts
    );
    upsertLocalIndex(
      `report:${reportId}`,
      'report',
      reportId,
      'SENTOOL Foundation Verification Snapshot',
      'Initial baseline record confirming SQLite persistence, tool registry, and local security boundaries.',
      'System,Foundation,SQLite'
    );
  }

  const notifCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM notifications`).get() as { cnt: number }).cnt;
  if (notifCount === 0) {
    db.prepare(
      `INSERT INTO notifications (id, title, body, severity, is_read, created_at)
       VALUES (?, ?, ?, ?, 0, ?)`
    ).run(
      'notif-welcome-001',
      'Local Foundation Initialized',
      'SQLite database, tool registry, background task queue, and secure vault are ready for offline-first operations.',
      'success',
      ts
    );
    db.prepare(
      `INSERT INTO notifications (id, title, body, severity, is_read, created_at)
       VALUES (?, ?, ?, ?, 0, ?)`
    ).run(
      'notif-providers-002',
      'Online Search Providers Unconfigured',
      'Local search is active. Online image, video, domain, IP, username, and website providers never fabricate results.',
      'info',
      ts
    );
  }

  const logCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM activity_logs`).get() as { cnt: number }).cnt;
  if (logCount === 0) {
    logActivity(
      'info',
      'system',
      'Foundation database initialized',
      `SQLite database ready at ${path.basename(DB_PATH)} with WAL journaling enabled.`
    );
  }
}
