import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { db, logActivity } from '../db.ts';
import {
  fetchPublicIpOnDemand,
  getHostNetworkInterfaces,
  getHostSocketInventory,
  inspectIpUtility,
  inspectTlsCertificate,
  probeTcpLatency,
  runDnsLookup,
  runHttpDiagnostics,
} from './diagnostics.ts';

function saveDiagnosticHistory(kind: string, target: string, summary: string, latencyMs: number | null, result: unknown) {
  const id = `diag-${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO diagnostic_history (id, kind, target, summary, latency_ms, result_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, kind, target, summary, latencyMs, JSON.stringify(result), createdAt);
  db.prepare(`UPDATE tools SET execution_count = execution_count + 1, last_used_at = ? WHERE id = 'net.diagnostics-suite'`).run(
    createdAt
  );
  return { id, kind, target, summary, latencyMs, createdAt };
}

export function createNetworkDiagnosticsRouter(): Router {
  const router = Router();

  router.get('/interfaces', (_req: Request, res: Response) => {
    const info = getHostNetworkInterfaces();
    const sockets = getHostSocketInventory();
    res.json({
      ...info,
      socketsSupported: sockets.supported,
      connections: sockets.connections,
      socketNote: sockets.note,
      monitoringNotice:
        'Interface stats and host socket tables use passive read-only OS interfaces. Credential interception and packet injection are prohibited.',
    });
  });

  router.get('/history', (_req: Request, res: Response) => {
    const rows = db
      .prepare(
        `SELECT id, kind, target, summary, latency_ms, created_at
         FROM diagnostic_history ORDER BY created_at DESC LIMIT 60`
      )
      .all() as Array<{
      id: string;
      kind: string;
      target: string;
      summary: string;
      latency_ms: number | null;
      created_at: string;
    }>;
    res.json({
      history: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        target: r.target,
        summary: r.summary,
        latencyMs: r.latency_ms,
        createdAt: r.created_at,
      })),
    });
  });

  router.post('/ip-utility', (req: Request, res: Response) => {
    try {
      const result = inspectIpUtility(String(req.body?.input || ''));
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid IP input.' });
    }
  });

  router.post('/dns', async (req: Request, res: Response) => {
    try {
      const domain = String(req.body?.domain || '').trim();
      const result = await runDnsLookup(domain);
      const count = result.A.length + result.AAAA.length + result.MX.length + result.TXT.length;
      saveDiagnosticHistory('dns', result.domain, `${count} DNS record(s) resolved`, null, result);
      logActivity('info', 'network', `DNS lookup: ${result.domain}`, `${count} records found.`);
      res.json({ result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'DNS lookup failed.' });
    }
  });

  router.post('/latency', async (req: Request, res: Response) => {
    try {
      const host = String(req.body?.host || '').trim();
      const port = Number(req.body?.port || 443);
      const result = await probeTcpLatency(host, port);
      saveDiagnosticHistory(
        'latency',
        `${result.host}:${result.port}`,
        `TCP reachable in ${result.latencyMs}ms (${result.resolvedIp})`,
        result.latencyMs,
        result
      );
      logActivity('info', 'network', `Connectivity check: ${result.host}:${result.port}`, `${result.latencyMs}ms`);
      res.json({ result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Connectivity probe failed.' });
    }
  });

  router.post('/tls', async (req: Request, res: Response) => {
    try {
      const host = String(req.body?.host || '').trim();
      const port = Number(req.body?.port || 443);
      const result = await inspectTlsCertificate(host, port);
      saveDiagnosticHistory(
        'tls',
        `${host}:${port}`,
        `${String(result.protocol || 'TLS')} · authorized=${Boolean(result.authorized)}`,
        typeof result.latencyMs === 'number' ? result.latencyMs : null,
        result
      );
      logActivity('info', 'network', `TLS inspection: ${host}:${port}`, `Protocol: ${String(result.protocol || 'TLS')}`);
      res.json({ result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'TLS inspection failed.' });
    }
  });

  router.post('/http', async (req: Request, res: Response) => {
    try {
      const url = String(req.body?.url || '').trim();
      const result = await runHttpDiagnostics(url);
      saveDiagnosticHistory(
        'http',
        result.url,
        `HTTP ${result.status} ${result.statusText} (${result.latencyMs}ms)`,
        result.latencyMs,
        { status: result.status, headers: result.headers, securityHeaders: result.securityHeaders }
      );
      logActivity('info', 'network', `HTTP diagnostics: ${result.url}`, `HTTP ${result.status} (${result.latencyMs}ms)`);
      res.json({ result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'HTTP diagnostics failed.' });
    }
  });

  router.post('/public-ip', async (_req: Request, res: Response) => {
    try {
      const result = await fetchPublicIpOnDemand();
      saveDiagnosticHistory('public-ip', 'api.ipify.org', `Egress IP ${result.publicIp}`, null, result);
      res.json({ result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Public IP lookup failed.' });
    }
  });

  return router;
}
