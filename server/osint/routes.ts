import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { jsPDF } from 'jspdf';
import { appendCustodyEvent, db, logActivity, upsertLocalIndex } from '../db.ts';
import {
  decryptSecret,
  encryptSecret,
  isValidOutboundHttpUrl,
  maskSecretHint,
  safeFetch,
  sanitizeFilename,
} from '../security.ts';
import {
  analyzeDomain,
  analyzeEmailOrg,
  analyzeIp,
  analyzeSocialPublic,
  analyzeUsername,
} from './reconEngine.ts';
import { runHybridSearch } from './hybridSearchEngine.ts';
import type {
  EnrichedProvider,
  InvestigationItem,
  InvestigationProject,
} from '../../src/types/mediaOsint.ts';

function escHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function listEnrichedProviders(): EnrichedProvider[] {
  const rows = db
    .prepare(
      `SELECT p.*, s.auth_method, s.auth_header, s.encrypted_key, s.key_hint, s.tier,
              s.rate_limit_rpm, s.supported_types_json, s.last_tested_at, s.last_test_status, s.docs_note
       FROM search_providers p
       LEFT JOIN provider_secrets s ON s.provider_id = p.id
       ORDER BY p.scope DESC, p.name ASC`
    )
    .all() as Array<{
    id: string;
    name: string;
    modality: string;
    scope: 'online' | 'local';
    enabled: number;
    endpoint_url: string;
    requires_api_key: number;
    status: string;
    note: string;
    auth_method: string | null;
    auth_header: string | null;
    encrypted_key: string | null;
    key_hint: string | null;
    tier: string | null;
    rate_limit_rpm: number | null;
    supported_types_json: string | null;
    last_tested_at: string | null;
    last_test_status: string | null;
    docs_note: string | null;
  }>;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    modality: r.modality,
    scope: r.scope,
    enabled: Boolean(r.enabled),
    endpointUrl: r.endpoint_url,
    requiresApiKey: Boolean(r.requires_api_key),
    status: r.status,
    note: r.note,
    authMethod: ((r.auth_method || 'none') as EnrichedProvider['authMethod']),
    authHeader: r.auth_header || 'Authorization',
    hasApiKey: Boolean(r.encrypted_key && r.encrypted_key.length > 0),
    keyHint: r.key_hint || '',
    tier: ((r.tier || 'free') as EnrichedProvider['tier']),
    rateLimitRpm: r.rate_limit_rpm ?? 30,
    supportedTypes: r.supported_types_json ? (JSON.parse(r.supported_types_json) as string[]) : [r.modality],
    lastTestedAt: r.last_tested_at,
    lastTestStatus: r.last_test_status,
    docsNote: r.docs_note || r.note,
  }));
}

function parseCsvRows(csvText: string): Array<Record<string, string>> {
  const lines = csvText.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const splitLine = (line: string) => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = splitLine(lines[0]).map((h, i) => h || `col_${i + 1}`);
  const rows: Array<Record<string, string>> = [];
  for (let i = 1; i < Math.min(lines.length, 5001); i++) {
    const vals = splitLine(lines[i]);
    const rec: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      rec[headers[j]] = vals[j] ?? '';
    }
    rows.push(rec);
  }
  return rows;
}

interface DatasetColumnProfile {
  name: string;
  detectedType: 'ipv4' | 'domain' | 'email' | 'url' | 'hash' | 'number' | 'date' | 'string';
  nonEmptyCount: number;
  uniqueCount: number;
  sampleValues: string[];
}

function classifyValueType(v: string): DatasetColumnProfile['detectedType'] {
  if (/^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(v)) return 'ipv4';
  if (/^https?:\/\/\S+$/i.test(v)) return 'url';
  if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(v)) return 'email';
  if (/^(?:[a-fA-F0-9]{32}|[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/.test(v)) return 'hash';
  if (/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(v) && /[a-zA-Z]/.test(v)) return 'domain';
  if (/^-?\d+(?:\.\d+)?$/.test(v)) return 'number';
  if (/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2})?/.test(v)) return 'date';
  return 'string';
}

function inferDatasetSchema(rows: Record<string, unknown>[]): DatasetColumnProfile[] {
  const keys = Array.from(new Set(rows.slice(0, 200).flatMap((r) => Object.keys(r))));
  return keys.map((col) => {
    const sampleSet = new Set<string>();
    const counts: Record<DatasetColumnProfile['detectedType'], number> = {
      ipv4: 0,
      domain: 0,
      email: 0,
      url: 0,
      hash: 0,
      number: 0,
      date: 0,
      string: 0,
    };
    let nonEmpty = 0;
    for (const r of rows.slice(0, 500)) {
      const raw = r[col];
      const str = raw === null || raw === undefined ? '' : String(raw).trim();
      if (!str) continue;
      nonEmpty++;
      sampleSet.add(str);
      counts[classifyValueType(str)]++;
    }
    let bestType: DatasetColumnProfile['detectedType'] = 'string';
    let bestScore = 0;
    for (const [k, cnt] of Object.entries(counts) as Array<[DatasetColumnProfile['detectedType'], number]>) {
      if (k !== 'string' && cnt > bestScore && cnt >= Math.max(1, Math.floor(nonEmpty * 0.5))) {
        bestType = k;
        bestScore = cnt;
      }
    }
    return {
      name: col,
      detectedType: bestType,
      nonEmptyCount: nonEmpty,
      uniqueCount: sampleSet.size,
      sampleValues: Array.from(sampleSet).slice(0, 3),
    };
  });
}

export function createOsintRouter(): Router {
  const router = Router();

  // 1. OSINT Target Intelligence
  router.post('/osint/domain', async (req: Request, res: Response) => {
    try {
      const result = await analyzeDomain(String(req.body?.domain || ''));
      const id = `os-${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(`INSERT INTO osint_lookups (id, kind, target, result_json, created_at) VALUES (?, 'domain', ?, ?, ?)`).run(
        id,
        result.domain,
        JSON.stringify(result),
        result.collectedAt
      );
      db.prepare(`UPDATE tools SET execution_count = execution_count + 1, last_used_at = ? WHERE id = 'osint.domain-intel'`).run(
        result.collectedAt
      );
      logActivity(
        'info',
        'osint',
        `Domain lookup: ${result.domain}`,
        `${result.dns.a.length} A record(s), ${result.certTransparency.subdomains.length} CT subdomain(s).`,
        'osint.domain-intel'
      );
      res.json({ lookupId: id, result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Domain lookup failed.' });
    }
  });

  router.post('/osint/ip', async (req: Request, res: Response) => {
    try {
      const result = await analyzeIp(String(req.body?.ip || ''));
      const id = `os-${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(`INSERT INTO osint_lookups (id, kind, target, result_json, created_at) VALUES (?, 'ip', ?, ?, ?)`).run(
        id,
        result.ip,
        JSON.stringify(result),
        result.collectedAt
      );
      db.prepare(`UPDATE tools SET execution_count = execution_count + 1, last_used_at = ? WHERE id = 'osint.ip-email-intel'`).run(
        result.collectedAt
      );
      logActivity(
        'info',
        'osint',
        `IP intelligence lookup: ${result.ip}`,
        `Scope: ${result.scope}${result.asn.number ? ` · ${result.asn.number}` : ''}`,
        'osint.ip-email-intel'
      );
      res.json({ lookupId: id, result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'IP lookup failed.' });
    }
  });

  router.post('/osint/username', async (req: Request, res: Response) => {
    try {
      const result = await analyzeUsername(String(req.body?.username || ''));
      const id = `os-${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(`INSERT INTO osint_lookups (id, kind, target, result_json, created_at) VALUES (?, 'username', ?, ?, ?)`).run(
        id,
        result.username,
        JSON.stringify(result),
        result.collectedAt
      );
      db.prepare(`UPDATE tools SET execution_count = execution_count + 1, last_used_at = ? WHERE id = 'osint.username-enum'`).run(
        result.collectedAt
      );
      logActivity(
        'info',
        'osint',
        `Public username recon: ${result.username}`,
        `${result.platformChecks.filter((p) => p.status === 'exists').length} public handle match(es).`,
        'osint.username-enum'
      );
      res.json({ lookupId: id, result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Username check failed.' });
    }
  });

  router.post('/osint/email', async (req: Request, res: Response) => {
    try {
      const result = await analyzeEmailOrg(String(req.body?.email || ''));
      const id = `os-${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(`INSERT INTO osint_lookups (id, kind, target, result_json, created_at) VALUES (?, 'email', ?, ?, ?)`).run(
        id,
        result.email,
        JSON.stringify(result),
        result.collectedAt
      );
      db.prepare(`UPDATE tools SET execution_count = execution_count + 1, last_used_at = ? WHERE id = 'osint.ip-email-intel'`).run(
        result.collectedAt
      );
      logActivity(
        'info',
        'osint',
        `Email & Org check: ${result.domain}`,
        `${result.mxRecords.length} MX record(s) · SPF ${result.spfRecord ? 'present' : 'missing'} · DMARC ${result.dmarcRecord ? 'present' : 'missing'}`,
        'osint.ip-email-intel'
      );
      res.json({ lookupId: id, result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Email analysis failed.' });
    }
  });

  router.post('/osint/social', async (req: Request, res: Response) => {
    try {
      const result = await analyzeSocialPublic(String(req.body?.query || ''));
      const id = `os-${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(`INSERT INTO osint_lookups (id, kind, target, result_json, created_at) VALUES (?, 'social', ?, ?, ?)`).run(
        id,
        result.query,
        JSON.stringify(result),
        result.collectedAt
      );
      logActivity(
        'info',
        'osint',
        `Social public search: ${result.query}`,
        `${result.platforms.filter((p) => p.status === 'found').length} API verified · ${result.platforms.filter((p) => p.mode === 'browser-handoff').length} browser handoff(s).`
      );
      res.json({ lookupId: id, result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Social public search failed.' });
    }
  });

  router.get('/osint/history', (_req: Request, res: Response) => {
    const rows = db
      .prepare(`SELECT id, kind, target, result_json, created_at FROM osint_lookups ORDER BY created_at DESC LIMIT 30`)
      .all() as Array<{ id: string; kind: string; target: string; result_json: string; created_at: string }>;
    res.json({
      history: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        target: r.target,
        result: JSON.parse(r.result_json) as Record<string, unknown>,
        createdAt: r.created_at,
      })),
    });
  });

  router.delete('/osint/history/:id', (req: Request, res: Response) => {
    db.prepare(`DELETE FROM osint_lookups WHERE id = ?`).run(req.params.id);
    res.json({ deleted: true });
  });

  // 2. Encrypted Provider Manager
  router.get('/osint/providers', (_req: Request, res: Response) => {
    res.json({ providers: listEnrichedProviders() });
  });

  router.post('/osint/providers', (req: Request, res: Response) => {
    const name = String(req.body?.name || '').trim();
    const modality = String(req.body?.modality || 'website').trim();
    const endpointUrl = String(req.body?.endpointUrl || '').trim();
    const apiKey = String(req.body?.apiKey || '').trim();
    const authMethod = String(req.body?.authMethod || 'bearer');
    const authHeader = String(req.body?.authHeader || 'Authorization').trim() || 'Authorization';
    const tier = ['free', 'paid', 'freemium'].includes(String(req.body?.tier)) ? String(req.body.tier) : 'free';
    const rateLimitRpm = Number.isFinite(Number(req.body?.rateLimitRpm)) ? Math.max(1, Number(req.body.rateLimitRpm)) : 30;
    const docsNote = String(req.body?.docsNote || '').trim();

    if (!name || !endpointUrl) {
      res.status(400).json({ error: 'Provider name and HTTPS endpoint URL are required.' });
      return;
    }
    const urlCheck = isValidOutboundHttpUrl(endpointUrl);
    if (!urlCheck.valid) {
      res.status(400).json({ error: urlCheck.reason || 'Invalid provider URL.' });
      return;
    }

    const id = `prov.custom-${crypto.randomUUID().slice(0, 6)}`;
    const encrypted = apiKey ? encryptSecret(apiKey) : '';
    const hint = apiKey ? maskSecretHint(apiKey) : '';

    db.prepare(
      `INSERT INTO search_providers (id, name, modality, scope, enabled, endpoint_url, requires_api_key, status, note)
       VALUES (?, ?, ?, 'online', 1, ?, ?, 'ready', ?)`
    ).run(id, name, modality, endpointUrl, apiKey ? 1 : 0, docsNote || 'Custom user-configured search provider.');

    db.prepare(
      `INSERT INTO provider_secrets (provider_id, auth_method, auth_header, encrypted_key, key_hint, tier, rate_limit_rpm, supported_types_json, docs_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, authMethod, authHeader, encrypted, hint, tier, rateLimitRpm, JSON.stringify([modality]), docsNote);

    logActivity('info', 'providers', `Added custom provider: ${name}`, `AES-256-GCM secret storage active.`);
    res.status(201).json({ providers: listEnrichedProviders(), createdId: id });
  });

  router.patch('/osint/providers/:id', (req: Request, res: Response) => {
    const existing = db.prepare(`SELECT * FROM search_providers WHERE id = ?`).get(req.params.id) as
      | { id: string; name: string; enabled: number; endpoint_url: string; requires_api_key: number; status: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }

    const nextUrl = typeof req.body?.endpointUrl === 'string' ? req.body.endpointUrl.trim() : existing.endpoint_url;
    if (nextUrl) {
      const check = isValidOutboundHttpUrl(nextUrl);
      if (!check.valid) {
        res.status(400).json({ error: check.reason || 'Invalid URL.' });
        return;
      }
    }

    const nextEnabled = typeof req.body?.enabled === 'boolean' ? (req.body.enabled ? 1 : 0) : existing.enabled;

    const secRow = db.prepare(`SELECT * FROM provider_secrets WHERE provider_id = ?`).get(existing.id) as
      | { encrypted_key: string; key_hint: string; auth_method: string; auth_header: string; tier: string; rate_limit_rpm: number; docs_note: string }
      | undefined;

    let nextEnc = secRow?.encrypted_key || '';
    let nextHint = secRow?.key_hint || '';
    if (req.body?.clearApiKey) {
      nextEnc = '';
      nextHint = '';
    } else if (typeof req.body?.apiKey === 'string' && req.body.apiKey.trim()) {
      nextEnc = encryptSecret(req.body.apiKey.trim());
      nextHint = maskSecretHint(req.body.apiKey.trim());
    }

    const hasKeyOrFree = !existing.requires_api_key || nextEnc.length > 0;
    const nextStatus = nextEnabled ? (nextUrl || existing.id === 'prov.document' ? (hasKeyOrFree ? 'ready' : 'unconfigured') : 'unconfigured') : 'disabled';

    db.prepare(`UPDATE search_providers SET enabled = ?, endpoint_url = ?, status = ? WHERE id = ?`).run(
      nextEnabled,
      nextUrl,
      nextStatus,
      existing.id
    );

    db.prepare(
      `INSERT INTO provider_secrets (provider_id, auth_method, auth_header, encrypted_key, key_hint, tier, rate_limit_rpm, docs_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(provider_id) DO UPDATE SET
         auth_method = excluded.auth_method,
         auth_header = excluded.auth_header,
         encrypted_key = excluded.encrypted_key,
         key_hint = excluded.key_hint,
         tier = excluded.tier,
         rate_limit_rpm = excluded.rate_limit_rpm,
         docs_note = excluded.docs_note`
    ).run(
      existing.id,
      typeof req.body?.authMethod === 'string' ? req.body.authMethod : secRow?.auth_method || 'bearer',
      typeof req.body?.authHeader === 'string' ? req.body.authHeader.trim() : secRow?.auth_header || 'Authorization',
      nextEnc,
      nextHint,
      typeof req.body?.tier === 'string' ? req.body.tier : secRow?.tier || 'free',
      Number.isFinite(Number(req.body?.rateLimitRpm)) ? Math.max(1, Number(req.body.rateLimitRpm)) : secRow?.rate_limit_rpm || 30,
      typeof req.body?.docsNote === 'string' ? req.body.docsNote : secRow?.docs_note || ''
    );

    logActivity('info', 'providers', `Updated provider configuration: ${existing.name}`, `Status: ${nextStatus}`);
    const updated = listEnrichedProviders().find((p) => p.id === existing.id);
    res.json({ provider: updated });
  });

  router.post('/osint/providers/:id/test', async (req: Request, res: Response) => {
    const prov = listEnrichedProviders().find((p) => p.id === req.params.id);
    if (!prov) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }

    const testedAt = new Date().toISOString();
    let statusMsg = '';
    let ok = false;

    if (prov.scope === 'local' || prov.id === 'prov.document') {
      ok = true;
      statusMsg = 'Local SQLite & Media index reachable offline.';
    } else if (!prov.endpointUrl) {
      statusMsg = 'No endpoint URL configured.';
    } else {
      const check = isValidOutboundHttpUrl(prov.endpointUrl);
      if (!check.valid) {
        statusMsg = check.reason || 'Blocked URL.';
      } else {
        try {
          const secRow = db
            .prepare(`SELECT encrypted_key FROM provider_secrets WHERE provider_id = ?`)
            .get(prov.id) as { encrypted_key: string } | undefined;
          const rawKey = secRow?.encrypted_key ? decryptSecret(secRow.encrypted_key) : '';
          let testUrl = prov.endpointUrl.replace('{query}', 'example.org');
          const headers: Record<string, string> = { 'User-Agent': 'SENTOOL-Provider-Test/3.0' };
          if (rawKey) {
            if (prov.authMethod === 'bearer') headers[prov.authHeader] = `Bearer ${rawKey}`;
            else if (prov.authMethod === 'header') headers[prov.authHeader] = rawKey;
            else if (prov.authMethod === 'query') {
              testUrl += `${testUrl.includes('?') ? '&' : '?'}${encodeURIComponent(prov.authHeader)}=${encodeURIComponent(rawKey)}`;
            }
          }
          const resp = await safeFetch(testUrl, { headers, timeoutMs: 5000 });
          ok = resp.ok;
          statusMsg = resp.ok ? `Connected cleanly (HTTP ${resp.status})` : `Endpoint returned HTTP ${resp.status}`;
        } catch (err) {
          statusMsg = err instanceof Error ? err.message : 'Connection failed.';
        }
      }
    }

    db.prepare(`UPDATE provider_secrets SET last_tested_at = ?, last_test_status = ? WHERE provider_id = ?`).run(
      testedAt,
      statusMsg,
      prov.id
    );
    res.json({ ok, statusMsg, testedAt, provider: listEnrichedProviders().find((p) => p.id === prov.id) });
  });

  router.delete('/osint/providers/:id', (req: Request, res: Response) => {
    if (!req.params.id.startsWith('prov.custom-')) {
      res.status(400).json({ error: 'Built-in system providers can be disabled but not deleted.' });
      return;
    }
    db.prepare(`DELETE FROM search_providers WHERE id = ?`).run(req.params.id);
    db.prepare(`DELETE FROM provider_secrets WHERE provider_id = ?`).run(req.params.id);
    res.json({ deleted: true });
  });

  // 3. Hybrid Search & Local Datasets
  router.post('/osint/search/hybrid', async (req: Request, res: Response) => {
    const query = String(req.body?.query || '');
    const scope = (['local', 'online', 'hybrid'].includes(String(req.body?.scope))
      ? String(req.body.scope)
      : 'hybrid') as 'local' | 'online' | 'hybrid';
    const category = String(req.body?.category || 'all');
    const deduplicate = req.body?.deduplicate !== false;
    const sortBy = (['relevance', 'newest', 'source'].includes(String(req.body?.sortBy))
      ? String(req.body.sortBy)
      : 'relevance') as 'relevance' | 'newest' | 'source';
    const page = Number(req.body?.page || 1);
    const pageSize = Number(req.body?.pageSize || 20);

    try {
      const result = await runHybridSearch({ query, scope, category, deduplicate, sortBy, page, pageSize });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Hybrid search failed.' });
    }
  });

  router.get('/osint/datasets', (_req: Request, res: Response) => {
    const rows = db
      .prepare(`SELECT * FROM imported_datasets ORDER BY created_at DESC LIMIT 30`)
      .all() as Array<{
      id: string;
      name: string;
      format: 'json' | 'csv';
      row_count: number;
      preview_json: string;
      schema_json?: string;
      sha256?: string;
      created_at: string;
    }>;
    res.json({
      datasets: rows.map((d) => ({
        id: d.id,
        name: d.name,
        format: d.format,
        rowCount: d.row_count,
        preview: JSON.parse(d.preview_json) as Record<string, unknown>[],
        schema: d.schema_json ? (JSON.parse(d.schema_json) as DatasetColumnProfile[]) : [],
        sha256: d.sha256 || '',
        createdAt: d.created_at,
      })),
    });
  });

  router.get('/osint/datasets/:id', (req: Request, res: Response) => {
    const meta = db
      .prepare(`SELECT * FROM imported_datasets WHERE id = ?`)
      .get(req.params.id) as
      | {
          id: string;
          name: string;
          format: 'json' | 'csv';
          row_count: number;
          preview_json: string;
          schema_json?: string;
          sha256?: string;
          created_at: string;
        }
      | undefined;
    if (!meta) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }

    const search = String(req.query.search || '').trim().toLowerCase();
    const sortCol = String(req.query.sortCol || '').trim();
    const sortDir = String(req.query.sortDir || 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(200, Math.max(10, Number(req.query.pageSize || 50)));

    let allRows: Array<{ rowIndex: number; data: Record<string, unknown> }> = [];
    if (search) {
      const stored = db
        .prepare(`SELECT row_index, row_json FROM dataset_rows WHERE dataset_id = ? AND row_json LIKE ? ORDER BY row_index ASC`)
        .all(meta.id, `%${search}%`) as Array<{ row_index: number; row_json: string }>;
      allRows = stored.map((r) => ({ rowIndex: r.row_index, data: JSON.parse(r.row_json) as Record<string, unknown> }));
    } else {
      const stored = db
        .prepare(`SELECT row_index, row_json FROM dataset_rows WHERE dataset_id = ? ORDER BY row_index ASC`)
        .all(meta.id) as Array<{ row_index: number; row_json: string }>;
      allRows = stored.map((r) => ({ rowIndex: r.row_index, data: JSON.parse(r.row_json) as Record<string, unknown> }));
    }

    // Legacy fallback if imported before dataset_rows migration
    if (allRows.length === 0 && !search) {
      const preview = JSON.parse(meta.preview_json) as Record<string, unknown>[];
      allRows = preview.map((data, idx) => ({ rowIndex: idx, data }));
    }

    if (sortCol) {
      allRows.sort((a, b) => {
        const av = String(a.data[sortCol] ?? '');
        const bv = String(b.data[sortCol] ?? '');
        const an = Number(av);
        const bn = Number(bv);
        const cmp =
          av !== '' && bv !== '' && Number.isFinite(an) && Number.isFinite(bn)
            ? an - bn
            : av.localeCompare(bv);
        return sortDir === 'desc' ? -cmp : cmp;
      });
    }

    const totalFiltered = allRows.length;
    const startIdx = (page - 1) * pageSize;
    const paged = allRows.slice(startIdx, startIdx + pageSize);

    const schema = meta.schema_json ? (JSON.parse(meta.schema_json) as DatasetColumnProfile[]) : inferDatasetSchema(allRows.map((x) => x.data));

    res.json({
      dataset: {
        id: meta.id,
        name: meta.name,
        format: meta.format,
        rowCount: meta.row_count,
        sha256: meta.sha256 || '',
        schema,
        createdAt: meta.created_at,
      },
      rows: paged,
      totalFiltered,
      page,
      pageSize,
    });
  });

  router.post('/osint/datasets', (req: Request, res: Response) => {
    const name = sanitizeFilename(String(req.body?.name || 'dataset.json'));
    const rawContent = String(req.body?.content || '').trim();
    if (!rawContent) {
      res.status(400).json({ error: 'Dataset content is empty.' });
      return;
    }

    let rows: Record<string, unknown>[] = [];
    let format: 'json' | 'csv' = 'json';
    if (name.toLowerCase().endsWith('.csv') || (!rawContent.startsWith('[') && !rawContent.startsWith('{'))) {
      format = 'csv';
      rows = parseCsvRows(rawContent);
    } else {
      try {
        const parsed = JSON.parse(rawContent) as unknown;
        rows = Array.isArray(parsed)
          ? (parsed as Record<string, unknown>[]).slice(0, 5000)
          : [parsed as Record<string, unknown>];
      } catch {
        format = 'csv';
        rows = parseCsvRows(rawContent);
      }
    }

    if (rows.length === 0) {
      res.status(400).json({ error: 'Could not parse any rows from uploaded JSON/CSV dataset.' });
      return;
    }

    const id = `dst-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = new Date().toISOString();
    const preview = rows.slice(0, 10);
    const schema = inferDatasetSchema(rows);
    const sha256 = crypto.createHash('sha256').update(rawContent, 'utf8').digest('hex');

    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO imported_datasets (id, name, format, row_count, preview_json, schema_json, sha256, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, name, format, rows.length, JSON.stringify(preview), JSON.stringify(schema), sha256, createdAt);

      const insRow = db.prepare(`INSERT INTO dataset_rows (dataset_id, row_index, row_json) VALUES (?, ?, ?)`);
      for (let i = 0; i < rows.length; i++) {
        insRow.run(id, i, JSON.stringify(rows[i]));
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to store dataset.' });
      return;
    }

    const searchableBody = rows.map((r) => JSON.stringify(r)).join(' ').slice(0, 24000);
    upsertLocalIndex(`dataset:${id}`, 'dataset', id, name, searchableBody, `dataset,${format}`);
    logActivity('info', 'search', `Imported local dataset: ${name}`, `${rows.length} ${format.toUpperCase()} rows profiled (${schema.length} columns).`);
    appendCustodyEvent({
      evidenceType: 'dataset',
      evidenceId: id,
      fileName: name,
      action: 'ingested',
      sha256,
      detail: `${rows.length} rows, ${schema.length} columns (${format.toUpperCase()})`,
    });

    res.status(201).json({
      dataset: { id, name, format, rowCount: rows.length, preview, schema, sha256, createdAt },
    });
  });

  router.post('/osint/datasets/:id/correlate', (req: Request, res: Response) => {
    const meta = db
      .prepare(`SELECT * FROM imported_datasets WHERE id = ?`)
      .get(req.params.id) as { id: string; name: string; preview_json: string } | undefined;
    if (!meta) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }

    const stored = db
      .prepare(`SELECT row_index, row_json FROM dataset_rows WHERE dataset_id = ? ORDER BY row_index ASC LIMIT 5000`)
      .all(meta.id) as Array<{ row_index: number; row_json: string }>;
    const rows =
      stored.length > 0
        ? stored.map((s) => ({ rowIndex: s.row_index, data: JSON.parse(s.row_json) as Record<string, unknown> }))
        : (JSON.parse(meta.preview_json) as Record<string, unknown>[]).map((data, rowIndex) => ({ rowIndex, data }));

    // Build indicator map -> first occurrence in dataset
    const candidateValues = new Map<string, { raw: string; column: string; rowIndex: number }>();
    for (const r of rows) {
      for (const [col, val] of Object.entries(r.data)) {
        const s = String(val ?? '').trim();
        if (s.length < 3 || s.length > 180) continue;
        const kind = classifyValueType(s);
        if (kind === 'ipv4' || kind === 'domain' || kind === 'email' || kind === 'hash' || kind === 'url' || s.length >= 4) {
          const lower = s.toLowerCase();
          if (!candidateValues.has(lower)) {
            candidateValues.set(lower, { raw: s, column: col, rowIndex: r.rowIndex });
          }
        }
      }
    }

    const matches: Array<{
      value: string;
      column: string;
      rowIndex: number;
      matchedSourceType: string;
      matchedId: string;
      matchedTitle: string;
      detail: string;
    }> = [];

    const osintRows = db.prepare(`SELECT id, kind, target, created_at FROM osint_lookups`).all() as Array<{
      id: string;
      kind: string;
      target: string;
      created_at: string;
    }>;
    const osintMap = new Map(osintRows.map((o) => [o.target.toLowerCase(), o]));

    const vaultRows = db.prepare(`SELECT id, original_name, sha256 FROM vault_files`).all() as Array<{
      id: string;
      original_name: string;
      sha256: string;
    }>;
    const vaultShaMap = new Map(vaultRows.map((v) => [v.sha256.toLowerCase(), v]));

    const pcapRows = db.prepare(`SELECT id, file_name, summary_json FROM pcap_captures`).all() as Array<{
      id: string;
      file_name: string;
      summary_json: string;
    }>;
    const pcapEntityMap = new Map<string, { id: string; fileName: string; kind: string }>();
    for (const p of pcapRows) {
      try {
        const sum = JSON.parse(p.summary_json) as {
          topTalkers?: Array<{ ip: string }>;
          dnsQueries?: Array<{ query: string }>;
          tlsSniHosts?: Array<{ serverName: string }>;
        };
        for (const t of sum.topTalkers ?? []) {
          pcapEntityMap.set(t.ip.toLowerCase(), { id: p.id, fileName: p.file_name, kind: 'IP Talker' });
        }
        for (const d of sum.dnsQueries ?? []) {
          pcapEntityMap.set(d.query.toLowerCase(), { id: p.id, fileName: p.file_name, kind: 'DNS Query' });
        }
        for (const s of sum.tlsSniHosts ?? []) {
          pcapEntityMap.set(s.serverName.toLowerCase(), { id: p.id, fileName: p.file_name, kind: 'TLS SNI' });
        }
      } catch {
        // ignore
      }
    }

    const visRows = db.prepare(`SELECT id, file_name, sha256 FROM visual_images`).all() as Array<{
      id: string;
      file_name: string;
      sha256: string;
    }>;
    const visShaMap = new Map(visRows.map((v) => [v.sha256.toLowerCase(), v]));

    for (const [lower, metaVal] of candidateValues.entries()) {
      const osMatch = osintMap.get(lower);
      if (osMatch) {
        matches.push({
          value: metaVal.raw,
          column: metaVal.column,
          rowIndex: metaVal.rowIndex,
          matchedSourceType: 'osint',
          matchedId: osMatch.id,
          matchedTitle: `OSINT ${osMatch.kind}: ${osMatch.target}`,
          detail: `Matches stored OSINT reconnaissance lookup (${osMatch.created_at})`,
        });
      }
      const pcapMatch = pcapEntityMap.get(lower);
      if (pcapMatch) {
        matches.push({
          value: metaVal.raw,
          column: metaVal.column,
          rowIndex: metaVal.rowIndex,
          matchedSourceType: 'pcap',
          matchedId: pcapMatch.id,
          matchedTitle: `${pcapMatch.fileName} (${pcapMatch.kind})`,
          detail: `Observed in PCAP network telemetry`,
        });
      }
      const vaultMatch = vaultShaMap.get(lower);
      if (vaultMatch) {
        matches.push({
          value: metaVal.raw,
          column: metaVal.column,
          rowIndex: metaVal.rowIndex,
          matchedSourceType: 'vault',
          matchedId: vaultMatch.id,
          matchedTitle: vaultMatch.original_name,
          detail: `Exact SHA-256 match with Vault file`,
        });
      }
      const visMatch = visShaMap.get(lower);
      if (visMatch) {
        matches.push({
          value: metaVal.raw,
          column: metaVal.column,
          rowIndex: metaVal.rowIndex,
          matchedSourceType: 'visual',
          matchedId: visMatch.id,
          matchedTitle: visMatch.file_name,
          detail: `Exact SHA-256 match with Visual Intelligence asset`,
        });
      }
    }

    res.json({
      datasetId: meta.id,
      scannedRows: rows.length,
      uniqueValuesChecked: candidateValues.size,
      matches: matches.slice(0, 150),
    });
  });

  router.get('/osint/datasets/:id/export', (req: Request, res: Response) => {
    const meta = db
      .prepare(`SELECT * FROM imported_datasets WHERE id = ?`)
      .get(req.params.id) as { id: string; name: string; preview_json: string; sha256?: string } | undefined;
    if (!meta) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }

    const stored = db
      .prepare(`SELECT row_json FROM dataset_rows WHERE dataset_id = ? ORDER BY row_index ASC`)
      .all(meta.id) as Array<{ row_json: string }>;
    const rows: Record<string, unknown>[] =
      stored.length > 0
        ? stored.map((r) => JSON.parse(r.row_json) as Record<string, unknown>)
        : (JSON.parse(meta.preview_json) as Record<string, unknown>[]);

    const format = String(req.query.format || 'csv').toLowerCase();
    const base = sanitizeFilename(meta.name.replace(/\.[^.]+$/, ''));

    appendCustodyEvent({
      evidenceType: 'dataset',
      evidenceId: meta.id,
      fileName: meta.name,
      action: 'exported',
      sha256: meta.sha256 || '',
      detail: `Exported dataset (${rows.length} rows, ${format.toUpperCase()})`,
    });

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${base}-export.json"`);
      res.send(JSON.stringify(rows, null, 2));
      return;
    }

    const headers = Array.from(new Set(rows.slice(0, 200).flatMap((r) => Object.keys(r))));
    const csvLines = [
      headers.map((h) => `"${h.replace(/"/g, '""')}"`).join(','),
      ...rows.map((r) =>
        headers.map((h) => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(',')
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${base}-export.csv"`);
    res.send(csvLines.join('\n'));
  });

  router.delete('/osint/datasets/:id', (req: Request, res: Response) => {
    const existing = db
      .prepare(`SELECT id, name, sha256 FROM imported_datasets WHERE id = ?`)
      .get(req.params.id) as { id: string; name: string; sha256?: string } | undefined;
    db.prepare(`DELETE FROM dataset_rows WHERE dataset_id = ?`).run(req.params.id);
    db.prepare(`DELETE FROM imported_datasets WHERE id = ?`).run(req.params.id);
    db.prepare(`DELETE FROM local_index WHERE id = ?`).run(`dataset:${req.params.id}`);
    if (existing) {
      appendCustodyEvent({
        evidenceType: 'dataset',
        evidenceId: existing.id,
        fileName: existing.name,
        action: 'deleted',
        sha256: existing.sha256 || '',
        detail: `Deleted dataset and indexed rows`,
      });
    }
    res.json({ deleted: true });
  });

  // 4. Investigation Projects Workspace
  router.get('/investigations', (_req: Request, res: Response) => {
    const rows = db
      .prepare(
        `SELECT p.*, (SELECT COUNT(*) FROM investigation_items i WHERE i.project_id = p.id) AS item_count
         FROM investigation_projects p ORDER BY p.updated_at DESC`
      )
      .all() as Array<{
      id: string;
      title: string;
      scope_note: string;
      status: string;
      item_count: number;
      created_at: string;
      updated_at: string;
    }>;
    res.json({
      projects: rows.map((r) => ({
        id: r.id,
        title: r.title,
        scopeNote: r.scope_note,
        status: r.status as InvestigationProject['status'],
        itemCount: r.item_count,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    });
  });

  router.post('/investigations', (req: Request, res: Response) => {
    const title = String(req.body?.title || '').trim();
    const scopeNote = String(req.body?.scopeNote || '').trim();
    if (!title) {
      res.status(400).json({ error: 'Project title is required.' });
      return;
    }
    const id = `inv-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO investigation_projects (id, title, scope_note, status, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?)`
    ).run(id, title, scopeNote, now, now);
    logActivity('info', 'investigations', `Created investigation project: ${title}`, `Project ID: ${id}`);
    res.status(201).json({
      project: { id, title, scopeNote, status: 'active', itemCount: 0, createdAt: now, updatedAt: now },
    });
  });

  router.get('/investigations/:id', (req: Request, res: Response) => {
    const proj = db.prepare(`SELECT * FROM investigation_projects WHERE id = ?`).get(req.params.id) as
      | { id: string; title: string; scope_note: string; status: string; created_at: string; updated_at: string }
      | undefined;
    if (!proj) {
      res.status(404).json({ error: 'Investigation project not found.' });
      return;
    }
    const itemRows = db
      .prepare(`SELECT * FROM investigation_items WHERE project_id = ? ORDER BY collected_at DESC`)
      .all(proj.id) as Array<{
      id: string;
      project_id: string;
      item_type: string;
      title: string;
      source_name: string;
      source_url: string;
      collected_at: string;
      payload_json: string;
      note_text: string;
      linked_item_ids_json: string;
    }>;

    const items: InvestigationItem[] = itemRows.map((i) => ({
      id: i.id,
      projectId: i.project_id,
      itemType: i.item_type as InvestigationItem['itemType'],
      title: i.title,
      sourceName: i.source_name,
      sourceUrl: i.source_url,
      collectedAt: i.collected_at,
      payload: JSON.parse(i.payload_json) as Record<string, unknown>,
      noteText: i.note_text,
      linkedItemIds: JSON.parse(i.linked_item_ids_json) as string[],
    }));

    res.json({
      project: {
        id: proj.id,
        title: proj.title,
        scopeNote: proj.scope_note,
        status: proj.status,
        itemCount: items.length,
        createdAt: proj.created_at,
        updatedAt: proj.updated_at,
      },
      items,
    });
  });

  router.patch('/investigations/:id', (req: Request, res: Response) => {
    const proj = db.prepare(`SELECT id FROM investigation_projects WHERE id = ?`).get(req.params.id);
    if (!proj) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const now = new Date().toISOString();
    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      db.prepare(`UPDATE investigation_projects SET title = ?, updated_at = ? WHERE id = ?`).run(
        req.body.title.trim(),
        now,
        req.params.id
      );
    }
    if (typeof req.body?.scopeNote === 'string') {
      db.prepare(`UPDATE investigation_projects SET scope_note = ?, updated_at = ? WHERE id = ?`).run(
        req.body.scopeNote.trim(),
        now,
        req.params.id
      );
    }
    if (req.body?.status === 'active' || req.body?.status === 'archived') {
      db.prepare(`UPDATE investigation_projects SET status = ?, updated_at = ? WHERE id = ?`).run(
        req.body.status,
        now,
        req.params.id
      );
    }
    res.json({ ok: true });
  });

  router.delete('/investigations/:id', (req: Request, res: Response) => {
    db.prepare(`DELETE FROM investigation_items WHERE project_id = ?`).run(req.params.id);
    db.prepare(`DELETE FROM investigation_projects WHERE id = ?`).run(req.params.id);
    res.json({ deleted: true });
  });

  router.post('/investigations/:id/items', (req: Request, res: Response) => {
    const proj = db.prepare(`SELECT id, title FROM investigation_projects WHERE id = ?`).get(req.params.id) as
      | { id: string; title: string }
      | undefined;
    if (!proj) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const title = String(req.body?.title || '').trim();
    const itemType = String(req.body?.itemType || 'note');
    const sourceName = String(req.body?.sourceName || 'Analyst Note').trim();
    const sourceUrl = String(req.body?.sourceUrl || '').trim();
    const noteText = String(req.body?.noteText || '').trim();
    const collectedAt = String(req.body?.collectedAt || new Date().toISOString());
    const payload = req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {};

    if (!title) {
      res.status(400).json({ error: 'Finding title is required.' });
      return;
    }

    const itemId = `itm-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO investigation_items (id, project_id, item_type, title, source_name, source_url, collected_at, payload_json, note_text, linked_item_ids_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]')`
    ).run(itemId, proj.id, itemType, title, sourceName, sourceUrl, collectedAt, JSON.stringify(payload), noteText);

    db.prepare(`UPDATE investigation_projects SET updated_at = ? WHERE id = ?`).run(new Date().toISOString(), proj.id);
    logActivity('info', 'investigations', `Pinned "${title}" to ${proj.title}`, `Source: ${sourceName}`);

    res.status(201).json({
      item: {
        id: itemId,
        projectId: proj.id,
        itemType,
        title,
        sourceName,
        sourceUrl,
        collectedAt,
        payload,
        noteText,
        linkedItemIds: [],
      },
    });
  });

  router.patch('/investigations/items/:itemId', (req: Request, res: Response) => {
    const existing = db.prepare(`SELECT id, project_id FROM investigation_items WHERE id = ?`).get(req.params.itemId) as
      | { id: string; project_id: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Finding item not found.' });
      return;
    }
    if (typeof req.body?.noteText === 'string') {
      db.prepare(`UPDATE investigation_items SET note_text = ? WHERE id = ?`).run(req.body.noteText, existing.id);
    }
    if (Array.isArray(req.body?.linkedItemIds)) {
      db.prepare(`UPDATE investigation_items SET linked_item_ids_json = ? WHERE id = ?`).run(
        JSON.stringify(req.body.linkedItemIds.map(String)),
        existing.id
      );
    }
    db.prepare(`UPDATE investigation_projects SET updated_at = ? WHERE id = ?`).run(
      new Date().toISOString(),
      existing.project_id
    );
    res.json({ ok: true });
  });

  router.delete('/investigations/items/:itemId', (req: Request, res: Response) => {
    db.prepare(`DELETE FROM investigation_items WHERE id = ?`).run(req.params.itemId);
    res.json({ deleted: true });
  });

  router.get('/investigations/:id/export', (req: Request, res: Response) => {
    const proj = db.prepare(`SELECT * FROM investigation_projects WHERE id = ?`).get(req.params.id) as
      | { id: string; title: string; scope_note: string; status: string; created_at: string; updated_at: string }
      | undefined;
    if (!proj) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const items = (
      db
        .prepare(`SELECT * FROM investigation_items WHERE project_id = ? ORDER BY collected_at ASC`)
        .all(proj.id) as Array<{
        id: string;
        item_type: string;
        title: string;
        source_name: string;
        source_url: string;
        collected_at: string;
        payload_json: string;
        note_text: string;
      }>
    ).map((i) => ({
      id: i.id,
      type: i.item_type,
      title: i.title,
      source: i.source_name,
      url: i.source_url,
      collectedAt: i.collected_at,
      note: i.note_text,
      payload: JSON.parse(i.payload_json) as Record<string, unknown>,
    }));

    const format = String(req.query.format || 'json').toLowerCase();
    const base = sanitizeFilename(proj.title.toLowerCase().replace(/\s+/g, '-'));

    if (format === 'md') {
      const md = [
        `# SENTOOL Investigation Report: ${proj.title}`,
        ``,
        `- **Status**: ${proj.status}`,
        `- **Scope**: ${proj.scope_note || 'Public technical / OSINT & media research'}`,
        `- **Findings**: ${items.length}`,
        `- **Exported**: ${new Date().toISOString()}`,
        ``,
        `## Chronological Timeline & Findings`,
        ...items.map((it, idx) =>
          [
            `### ${idx + 1}. [${it.type.toUpperCase()}] ${it.title}`,
            `- **Source**: ${it.source}`,
            it.url ? `- **Reference URL**: ${it.url}` : null,
            `- **Collected At**: ${it.collectedAt}`,
            it.note ? `- **Analyst Note**: ${it.note}` : null,
            '',
          ]
            .filter(Boolean)
            .join('\n')
        ),
      ].join('\n');
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${base}-case.md"`);
      res.send(md);
      return;
    }

    if (format === 'html') {
      const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escHtml(proj.title)} — SENTOOL</title>
<style>body{font-family:system-ui,sans-serif;max-width:920px;margin:2rem auto;padding:0 1.2rem;color:#18181b;line-height:1.5}
.item{border:1px solid #e4e4e7;border-radius:8px;padding:1rem;margin:0.85rem 0}
.meta{font-size:12px;color:#71717a;font-family:monospace}</style></head>
<body>
<h1>${escHtml(proj.title)}</h1>
<p class="meta">Project ID: ${escHtml(proj.id)} · Status: ${escHtml(proj.status)} · Findings: ${items.length}</p>
<p>${escHtml(proj.scope_note || 'Authorized public technical & digital media research project.')}</p>
<hr/>
${items
  .map(
    (it) => `<div class="item">
  <h3>${escHtml(it.title)}</h3>
  <div class="meta">${escHtml(it.type)} · ${escHtml(it.source)} · Collected ${escHtml(it.collectedAt)}</div>
  ${it.url ? `<p class="meta">URL: ${escHtml(it.url)}</p>` : ''}
  ${it.note ? `<p>${escHtml(it.note)}</p>` : ''}
</div>`
  )
  .join('\n')}
</body></html>`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${base}-case.html"`);
      res.send(html);
      return;
    }

    if (format === 'pdf') {
      const doc = new jsPDF({ unit: 'pt', format: 'a4' });
      let y = 46;
      doc.setFontSize(15);
      doc.text(`SENTOOL Investigation: ${proj.title}`, 40, y);
      y += 20;
      doc.setFontSize(9);
      doc.text(`ID: ${proj.id} | Status: ${proj.status} | Items: ${items.length} | Exported: ${new Date().toISOString()}`, 40, y);
      y += 20;
      for (const it of items) {
        if (y > 760) {
          doc.addPage();
          y = 46;
        }
        doc.setFontSize(11);
        doc.text(`[${it.type.toUpperCase()}] ${it.title}`.slice(0, 85), 40, y);
        y += 14;
        doc.setFontSize(8.5);
        doc.text(`Source: ${it.source} | Collected: ${it.collectedAt}`.slice(0, 95), 48, y);
        y += 12;
        if (it.note) {
          const lines = doc.splitTextToSize(`Note: ${it.note}`, 495) as string[];
          for (const line of lines.slice(0, 6)) {
            if (y > 770) {
              doc.addPage();
              y = 46;
            }
            doc.text(line, 48, y);
            y += 11;
          }
        }
        y += 8;
      }
      const pdfArrayBuf = doc.output('arraybuffer');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${base}-case.pdf"`);
      res.send(Buffer.from(pdfArrayBuf));
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${base}-case.json"`);
    res.send(JSON.stringify({ project: proj, items, exportedAt: new Date().toISOString() }, null, 2));
  });

  router.post('/investigations/:id/save-report', (req: Request, res: Response) => {
    const proj = db.prepare(`SELECT * FROM investigation_projects WHERE id = ?`).get(req.params.id) as
      | { id: string; title: string; scope_note: string }
      | undefined;
    if (!proj) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const items = db
      .prepare(`SELECT id, item_type, title, source_name, source_url, collected_at, note_text FROM investigation_items WHERE project_id = ?`)
      .all(proj.id);

    const reportId = `rpt-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const title = `Case Report — ${proj.title}`;
    const summary = `${items.length} timestamped finding(s). ${proj.scope_note || 'Public research case export.'}`;
    db.prepare(
      `INSERT INTO reports (id, title, summary, category, tool_id, task_id, content_json, format, created_at)
       VALUES (?, ?, ?, 'OSINT', 'osint.domain-intel', NULL, ?, 'json', ?)`
    ).run(reportId, title, summary, JSON.stringify({ project: proj, items }), now);

    upsertLocalIndex(`report:${reportId}`, 'report', reportId, title, summary, 'OSINT,investigation,report');
    logActivity('info', 'reports', `Saved investigation report: ${proj.title}`, `Report ID: ${reportId}`);
    res.status(201).json({ reportId });
  });

  return router;
}
