import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { Router, type Request, type Response } from 'express';
import { appendCustodyEvent, db, logActivity, upsertLocalIndex } from '../db.ts';
import {
  PCAP_DIR,
  hashFileReadOnly,
  resolveInsideDir,
  sanitizeFilename,
  setFileReadOnly,
  unlinkReadOnlyFile,
} from '../security.ts';
import { MAX_PCAP_BYTES, parsePcapFileStream, type ParsedPacket, type PcapSummary } from './parser.ts';

interface PcapRow {
  id: string;
  file_name: string;
  stored_name: string;
  size_bytes: number;
  format: 'pcap' | 'pcapng';
  packet_count: number;
  duration_sec: number;
  sha256: string;
  sha512: string;
  summary_json: string;
  packets_json: string;
  created_at: string;
}

function mapPcapMeta(row: PcapRow) {
  return {
    id: row.id,
    fileName: row.file_name,
    sizeBytes: row.size_bytes,
    format: row.format,
    packetCount: row.packet_count,
    durationSec: row.duration_sec,
    sha256: row.sha256,
    sha512: row.sha512,
    summary: JSON.parse(row.summary_json) as PcapSummary,
    createdAt: row.created_at,
  };
}

export function createPcapRouter(): Router {
  const router = Router();
  fs.mkdirSync(PCAP_DIR, { recursive: true });

  router.get('/captures', (_req: Request, res: Response) => {
    const rows = db
      .prepare(
        `SELECT id, file_name, stored_name, size_bytes, format, packet_count, duration_sec, sha256, sha512, summary_json, '[]' AS packets_json, created_at
         FROM pcap_captures ORDER BY created_at DESC LIMIT 30`
      )
      .all() as unknown as PcapRow[];
    res.json({ captures: rows.map(mapPcapMeta) });
  });

  router.get('/captures/:id', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM pcap_captures WHERE id = ?`)
      .get(req.params.id) as unknown as PcapRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'PCAP capture not found.' });
      return;
    }

    const protocolFilter = String(req.query.protocol || 'all').toLowerCase();
    const search = String(req.query.search || '').trim().toLowerCase();
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(200, Math.max(10, Number(req.query.pageSize || 75)));

    let packets = JSON.parse(row.packets_json) as ParsedPacket[];
    if (protocolFilter && protocolFilter !== 'all') {
      packets = packets.filter((p) => p.protocol.toLowerCase() === protocolFilter);
    }
    if (search) {
      packets = packets.filter(
        (p) =>
          p.srcIp.toLowerCase().includes(search) ||
          p.dstIp.toLowerCase().includes(search) ||
          p.info.toLowerCase().includes(search) ||
          (p.dnsQuery && p.dnsQuery.toLowerCase().includes(search)) ||
          (p.tlsSni && p.tlsSni.toLowerCase().includes(search)) ||
          String(p.srcPort ?? '').includes(search) ||
          String(p.dstPort ?? '').includes(search)
      );
    }

    const totalFiltered = packets.length;
    const startIdx = (page - 1) * pageSize;
    const slice = packets.slice(startIdx, startIdx + pageSize);

    res.json({
      capture: mapPcapMeta(row),
      packets: slice,
      totalFiltered,
      page,
      pageSize,
    });
  });

  router.post(
    '/upload',
    express.raw({ type: 'application/octet-stream', limit: MAX_PCAP_BYTES }),
    async (req: Request, res: Response) => {
      let writtenPath: string | null = null;
      try {
        let rawBuffer: Buffer;
        let rawName = 'capture.pcap';

        if (Buffer.isBuffer(req.body)) {
          rawBuffer = req.body;
          const hdrName = String(req.headers['x-file-name'] || 'capture.pcap');
          try {
            rawName = decodeURIComponent(hdrName);
          } catch {
            rawName = hdrName;
          }
        } else if (req.body && typeof req.body.contentBase64 === 'string') {
          rawName = String(req.body.name || 'capture.pcap');
          const cleanB64 = req.body.contentBase64.replace(/^data:[^;]+;base64,/, '');
          rawBuffer = Buffer.from(cleanB64, 'base64');
        } else {
          res.status(400).json({ error: 'Upload a binary .pcap/.pcapng payload or contentBase64.' });
          return;
        }

        if (rawBuffer.byteLength === 0) {
          res.status(400).json({ error: 'PCAP file is empty.' });
          return;
        }
        if (rawBuffer.byteLength > MAX_PCAP_BYTES) {
          res.status(413).json({ error: `PCAP exceeds ${Math.round(MAX_PCAP_BYTES / 1048576)} MB limit.` });
          return;
        }

        const cleanName = sanitizeFilename(rawName);
        const id = `pcap-${crypto.randomUUID().slice(0, 8)}`;
        const storedName = `${id}_${cleanName}`;
        writtenPath = resolveInsideDir(PCAP_DIR, storedName);
        fs.writeFileSync(writtenPath, rawBuffer);

        const parsed = parsePcapFileStream(writtenPath);
        const hashes = await hashFileReadOnly(writtenPath);
        setFileReadOnly(writtenPath);

        const sha256 = hashes.sha256;
        const sha512 = hashes.sha512;
        const createdAt = new Date().toISOString();

        db.prepare(
          `INSERT INTO pcap_captures
            (id, file_name, stored_name, size_bytes, format, packet_count, duration_sec, sha256, sha512, summary_json, packets_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          cleanName,
          storedName,
          rawBuffer.byteLength,
          parsed.format,
          parsed.summary.packetCount,
          parsed.summary.durationSec,
          sha256,
          sha512,
          JSON.stringify(parsed.summary),
          JSON.stringify(parsed.packets),
          createdAt
        );

        const searchTokens = [
          parsed.summary.topTalkers.map((t) => t.ip).join(' '),
          parsed.summary.dnsQueries.map((d) => d.query).join(' '),
          parsed.summary.tlsSniHosts.map((s) => s.serverName).join(' '),
        ]
          .filter(Boolean)
          .join(' ')
          .slice(0, 12000);

        upsertLocalIndex(
          `pcap:${id}`,
          'file',
          id,
          cleanName,
          `PCAP (${parsed.format}, ${parsed.summary.packetCount} packets, ${parsed.summary.durationSec}s) ${searchTokens}`,
          `pcap,network,${parsed.format}`
        );
        db.prepare(`UPDATE tools SET execution_count = execution_count + 1, last_used_at = ? WHERE id = 'net.pcap-analyzer'`).run(
          createdAt
        );
        logActivity(
          'info',
          'network',
          `Analyzed PCAP capture: ${cleanName}`,
          `${parsed.summary.packetCount} packets · ${parsed.summary.dnsQueries.length} DNS · ${parsed.summary.tlsSniHosts.length} TLS SNI · ${parsed.summary.anomalies.length} alerts`,
          'net.pcap-analyzer'
        );
        appendCustodyEvent({
          evidenceType: 'pcap',
          evidenceId: id,
          fileName: cleanName,
          action: 'ingested',
          sha256,
          detail: `${parsed.format.toUpperCase()} · ${parsed.summary.packetCount} packets · ${rawBuffer.byteLength} bytes`,
        });

        const saved = db.prepare(`SELECT * FROM pcap_captures WHERE id = ?`).get(id) as unknown as PcapRow;
        res.status(201).json({ capture: mapPcapMeta(saved) });
      } catch (err) {
        if (writtenPath) {
          try {
            unlinkReadOnlyFile(writtenPath);
          } catch {
            // ignore cleanup error
          }
        }
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to parse PCAP capture.' });
      }
    }
  );

  router.get('/captures/:id/export', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM pcap_captures WHERE id = ?`)
      .get(req.params.id) as unknown as PcapRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Capture not found.' });
      return;
    }

    const format = String(req.query.format || 'json').toLowerCase();
    const base = sanitizeFilename(row.file_name.replace(/\.[^.]+$/, ''));
    const meta = mapPcapMeta(row);
    const packets = JSON.parse(row.packets_json) as ParsedPacket[];

    appendCustodyEvent({
      evidenceType: 'pcap',
      evidenceId: row.id,
      fileName: row.file_name,
      action: 'exported',
      sha256: row.sha256,
      detail: `Exported PCAP telemetry (${format.toUpperCase()})`,
    });

    if (format === 'csv') {
      const header = 'index,timestampSec,protocol,srcIp,srcPort,dstIp,dstPort,length,flags,info';
      const lines = packets.map((p) =>
        [
          p.index,
          p.timestampSec,
          `"${p.protocol}"`,
          `"${p.srcIp}"`,
          p.srcPort ?? '',
          `"${p.dstIp}"`,
          p.dstPort ?? '',
          p.length,
          `"${p.tcpFlags.join('|')}"`,
          `"${p.info.replace(/"/g, '""')}"`,
        ].join(',')
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${base}-packets.csv"`);
      res.send([header, ...lines].join('\n'));
      return;
    }

    if (format === 'html') {
      const esc = (v: unknown) =>
        String(v ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SENTOOL PCAP Report — ${esc(row.file_name)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:960px;margin:24px auto;padding:0 16px;color:#18181b}table{width:100%;border-collapse:collapse;margin:16px 0;font-size:12px}th,td{border:1px solid #e4e4e7;padding:6px 8px;text-align:left}code{font-family:monospace}</style></head>
<body><h1>SENTOOL PCAP Analysis Report</h1><p><strong>File:</strong> ${esc(row.file_name)} · <strong>Format:</strong> ${esc(row.format.toUpperCase())} · <strong>Packets:</strong> ${row.packet_count} · <strong>Duration:</strong> ${row.duration_sec}s</p>
<p><strong>SHA-256:</strong> <code>${esc(row.sha256)}</code></p>
<h2>Protocols</h2><table><tr><th>Protocol</th><th>Packets</th><th>Bytes</th><th>Share %</th></tr>${meta.summary.protocols
        .map((p) => `<tr><td>${esc(p.protocol)}</td><td>${p.count}</td><td>${p.bytes}</td><td>${p.sharePct}%</td></tr>`)
        .join('')}</table>
<h2>Sample Packets (first 100)</h2><table><tr><th>#</th><th>Proto</th><th>Source</th><th>Destination</th><th>Len</th><th>Info</th></tr>${packets
        .slice(0, 100)
        .map(
          (p) =>
            `<tr><td>${p.index}</td><td>${esc(p.protocol)}</td><td>${esc(p.srcIp)}:${esc(p.srcPort ?? '-')}</td><td>${esc(p.dstIp)}:${esc(p.dstPort ?? '-')}</td><td>${p.length}</td><td>${esc(p.info)}</td></tr>`
        )
        .join('')}</table></body></html>`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${base}-report.html"`);
      res.send(html);
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${base}-analysis.json"`);
    res.send(JSON.stringify({ capture: meta, packets }, null, 2));
  });

  router.delete('/captures/:id', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM pcap_captures WHERE id = ?`)
      .get(req.params.id) as unknown as PcapRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Capture not found.' });
      return;
    }
    try {
      const p = resolveInsideDir(PCAP_DIR, row.stored_name);
      unlinkReadOnlyFile(p);
    } catch {
      // ignore missing
    }
    db.prepare(`DELETE FROM pcap_captures WHERE id = ?`).run(row.id);
    db.prepare(`DELETE FROM local_index WHERE id = ?`).run(`pcap:${row.id}`);
    logActivity('warning', 'network', `Deleted PCAP capture: ${row.file_name}`, `Capture ${row.id} removed.`);
    appendCustodyEvent({
      evidenceType: 'pcap',
      evidenceId: row.id,
      fileName: row.file_name,
      action: 'deleted',
      sha256: row.sha256,
      detail: `Removed PCAP binary and parsed packet index`,
    });
    res.json({ deleted: true, id: row.id });
  });

  return router;
}
