import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router, type Request, type Response } from 'express';
import { appendCustodyEvent, db, logActivity, upsertLocalIndex } from '../db.ts';
import {
  FORENSICS_DIR,
  VAULT_DIR,
  resolveInsideDir,
  sanitizeFilename,
  setFileReadOnly,
  sha256Buffer,
  unlinkReadOnlyFile,
} from '../security.ts';
import { MAX_FORENSIC_BYTES, analyzeForensicBuffer, compareTwoBuffers } from './engine.ts';

interface ForensicRow {
  id: string;
  vault_file_id: string | null;
  file_name: string;
  stored_name: string;
  size_bytes: number;
  sha256: string;
  sha512: string;
  md5: string;
  sha1: string;
  signature_type: string;
  mime_guess: string;
  detection_json: string;
  metadata_json: string;
  archive_json: string;
  log_summary_json: string;
  timeline_json: string;
  integrity_status: string;
  custody_note: string;
  read_only: number;
  created_at: string;
}

function mapForensicRow(row: ForensicRow) {
  return {
    id: row.id,
    vaultFileId: row.vault_file_id,
    fileName: row.file_name,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    sha512: row.sha512,
    md5: row.md5,
    sha1: row.sha1,
    signatureType: row.signature_type,
    mimeGuess: row.mime_guess,
    detection: JSON.parse(row.detection_json) as Record<string, unknown>,
    metadata: JSON.parse(row.metadata_json) as Record<string, unknown>,
    archive: JSON.parse(row.archive_json) as Record<string, unknown> | null,
    logSummary: JSON.parse(row.log_summary_json) as Record<string, unknown> | null,
    timeline: JSON.parse(row.timeline_json) as Array<{ timestamp: string; source: string; detail: string }>,
    integrityStatus: row.integrity_status,
    custodyNote: row.custody_note,
    readOnlyPreserved: Boolean(row.read_only),
    createdAt: row.created_at,
  };
}

function findDuplicatesBySha256(sha256: string, excludeId?: string) {
  const matches: Array<{ store: string; id: string; fileName: string; createdAt: string }> = [];

  for (const r of db.prepare(`SELECT id, original_name, created_at FROM vault_files WHERE sha256 = ?`).all(sha256) as Array<{
    id: string;
    original_name: string;
    created_at: string;
  }>) {
    matches.push({ store: 'vault', id: r.id, fileName: r.original_name, createdAt: r.created_at });
  }
  for (const r of db.prepare(`SELECT id, file_name, created_at FROM forensic_records WHERE sha256 = ?`).all(sha256) as Array<{
    id: string;
    file_name: string;
    created_at: string;
  }>) {
    if (r.id !== excludeId) matches.push({ store: 'forensics', id: r.id, fileName: r.file_name, createdAt: r.created_at });
  }
  for (const r of db.prepare(`SELECT id, file_name, created_at FROM visual_images WHERE sha256 = ?`).all(sha256) as Array<{
    id: string;
    file_name: string;
    created_at: string;
  }>) {
    matches.push({ store: 'visual', id: r.id, fileName: r.file_name, createdAt: r.created_at });
  }
  for (const r of db.prepare(`SELECT id, file_name, created_at FROM pcap_captures WHERE sha256 = ?`).all(sha256) as Array<{
    id: string;
    file_name: string;
    created_at: string;
  }>) {
    matches.push({ store: 'pcap', id: r.id, fileName: r.file_name, createdAt: r.created_at });
  }
  return matches;
}

export function createForensicsRouter(): Router {
  const router = Router();
  fs.mkdirSync(FORENSICS_DIR, { recursive: true });

  router.get('/records', (_req: Request, res: Response) => {
    const rows = db
      .prepare(`SELECT * FROM forensic_records ORDER BY created_at DESC LIMIT 50`)
      .all() as unknown as ForensicRow[];
    res.json({ records: rows.map(mapForensicRow) });
  });

  router.post('/analyze', async (req: Request, res: Response) => {
    try {
      const vaultFileId = req.body?.vaultFileId ? String(req.body.vaultFileId) : null;
      const custodyNote = String(req.body?.custodyNote || '').trim().slice(0, 600);
      let fileName = sanitizeFilename(String(req.body?.name || 'evidence.bin'));
      let buffer: Buffer;

      if (vaultFileId) {
        const vRow = db.prepare(`SELECT * FROM vault_files WHERE id = ?`).get(vaultFileId) as
          | { original_name: string; stored_name: string }
          | undefined;
        if (!vRow) {
          res.status(404).json({ error: 'Referenced Vault file not found.' });
          return;
        }
        fileName = vRow.original_name;
        const vPath = resolveInsideDir(VAULT_DIR, vRow.stored_name);
        if (!fs.existsSync(vPath)) {
          res.status(404).json({ error: 'Vault binary missing on disk.' });
          return;
        }
        buffer = fs.readFileSync(vPath);
      } else {
        const contentBase64 = String(req.body?.contentBase64 || '');
        if (!contentBase64) {
          res.status(400).json({ error: 'Provide either vaultFileId or base64 file content.' });
          return;
        }
        const cleanB64 = contentBase64.replace(/^data:[^;]+;base64,/, '');
        buffer = Buffer.from(cleanB64, 'base64');
      }

      if (buffer.byteLength === 0) {
        res.status(400).json({ error: 'Evidence artifact is empty.' });
        return;
      }
      if (buffer.byteLength > MAX_FORENSIC_BYTES) {
        res.status(413).json({ error: `Artifact exceeds ${Math.round(MAX_FORENSIC_BYTES / 1048576)} MB forensic limit.` });
        return;
      }

      const id = `for-${crypto.randomUUID().slice(0, 8)}`;
      const storedName = `${id}_${fileName}`;
      const targetPath = resolveInsideDir(FORENSICS_DIR, storedName);
      fs.writeFileSync(targetPath, buffer);
      const locked = setFileReadOnly(targetPath);

      const analyzed = await analyzeForensicBuffer(buffer, fileName);
      const createdAt = new Date().toISOString();

      db.prepare(
        `INSERT INTO forensic_records
          (id, vault_file_id, file_name, stored_name, size_bytes, sha256, sha512, md5, sha1,
           signature_type, mime_guess, detection_json, metadata_json, archive_json, log_summary_json,
           timeline_json, integrity_status, custody_note, read_only, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'intact', ?, ?, ?)`
      ).run(
        id,
        vaultFileId,
        fileName,
        storedName,
        buffer.byteLength,
        analyzed.digests.sha256,
        analyzed.digests.sha512,
        analyzed.digests.md5,
        analyzed.digests.sha1,
        analyzed.signature.signatureType,
        analyzed.signature.mimeGuess,
        JSON.stringify(analyzed.signature),
        JSON.stringify(analyzed.metadata),
        JSON.stringify(analyzed.archiveInspection),
        JSON.stringify(analyzed.logSummary),
        JSON.stringify(analyzed.timeline),
        custodyNote,
        locked ? 1 : 0,
        createdAt
      );

      upsertLocalIndex(
        `forensic:${id}`,
        'file',
        id,
        fileName,
        `Forensic artifact (${analyzed.signature.signatureType}, ${buffer.byteLength} bytes) SHA256=${analyzed.digests.sha256} ${custodyNote}`,
        'forensics,evidence,custody'
      );
      db.prepare(`UPDATE tools SET execution_count = execution_count + 1, last_used_at = ? WHERE id = 'forensics.file-inspector'`).run(
        createdAt
      );
      appendCustodyEvent({
        evidenceType: 'forensic',
        evidenceId: id,
        fileName,
        action: 'analyzed',
        sha256: analyzed.digests.sha256,
        detail: `${analyzed.signature.signatureType} · read-only preserved (${locked ? '0444' : 'default'}) · ${custodyNote || 'Forensic triage'}`,
      });
      logActivity(
        'info',
        'forensics',
        `Analyzed evidence: ${fileName}`,
        `${analyzed.signature.signatureType} · SHA-256 ${analyzed.digests.sha256.slice(0, 12)}...`,
        'forensics.file-inspector'
      );

      const saved = db.prepare(`SELECT * FROM forensic_records WHERE id = ?`).get(id) as unknown as ForensicRow;
      const duplicates = findDuplicatesBySha256(analyzed.digests.sha256, id);

      res.status(201).json({
        record: mapForensicRow(saved),
        duplicates,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Forensic analysis failed.' });
    }
  });

  router.get('/records/:id/duplicates', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT id, sha256 FROM forensic_records WHERE id = ?`).get(req.params.id) as
      | { id: string; sha256: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Forensic record not found.' });
      return;
    }
    res.json({ sha256: row.sha256, duplicates: findDuplicatesBySha256(row.sha256, row.id) });
  });

  router.patch('/records/:id/note', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM forensic_records WHERE id = ?`).get(req.params.id) as
      | ForensicRow
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Forensic record not found.' });
      return;
    }
    const note = String(req.body?.custodyNote || '').trim().slice(0, 800);
    db.prepare(`UPDATE forensic_records SET custody_note = ? WHERE id = ?`).run(note, row.id);
    appendCustodyEvent({
      evidenceType: 'forensic',
      evidenceId: row.id,
      fileName: row.file_name,
      action: 'analyzed',
      sha256: row.sha256,
      detail: `Custody note updated: ${note || '(cleared)'}`,
    });
    const updated = db.prepare(`SELECT * FROM forensic_records WHERE id = ?`).get(row.id) as unknown as ForensicRow;
    res.json({ record: mapForensicRow(updated) });
  });

  router.get('/records/:id/manifest', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM forensic_records WHERE id = ?`).get(req.params.id) as
      | ForensicRow
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Forensic record not found.' });
      return;
    }
    const mapped = mapForensicRow(row);
    const custodyEntries = db
      .prepare(`SELECT * FROM evidence_custody WHERE evidence_id = ? ORDER BY seq ASC`)
      .all(row.id);

    const filePath = resolveInsideDir(FORENSICS_DIR, row.stored_name);
    let actualSha256: string | null = null;
    if (fs.existsSync(filePath)) {
      actualSha256 = sha256Buffer(fs.readFileSync(filePath));
    }

    appendCustodyEvent({
      evidenceType: 'forensic',
      evidenceId: row.id,
      fileName: row.file_name,
      action: 'exported',
      sha256: row.sha256,
      detail: 'Exported forensic evidence manifest JSON',
    });

    const manifest = {
      schema: 'sentool-evidence-manifest-v1',
      generatedAt: new Date().toISOString(),
      integrityVerifiedOnDisk: actualSha256 === row.sha256,
      actualSha256,
      record: mapped,
      custodyTrail: custodyEntries,
    };
    const base = sanitizeFilename(row.file_name.replace(/\.[^.]+$/, ''));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${base}-manifest.json"`);
    res.send(JSON.stringify(manifest, null, 2));
  });

  router.post('/compare', (req: Request, res: Response) => {
    try {
      const loadSide = (idKey: string, b64Key: string, nameKey: string): { buf: Buffer; name: string } => {
        const recId = req.body?.[idKey];
        if (recId) {
          const r = db
            .prepare(`SELECT file_name, stored_name FROM forensic_records WHERE id = ?`)
            .get(String(recId)) as { file_name: string; stored_name: string } | undefined;
          if (!r) throw new Error(`Record ${recId} not found.`);
          const p = resolveInsideDir(FORENSICS_DIR, r.stored_name);
          if (!fs.existsSync(p)) throw new Error(`Stored bytes missing for ${r.file_name}.`);
          return { buf: fs.readFileSync(p), name: r.file_name };
        }
        const b64 = String(req.body?.[b64Key] || '');
        const text = String(req.body?.[nameKey === 'nameA' ? 'textA' : 'textB'] || '');
        if (b64) {
          return {
            buf: Buffer.from(b64.replace(/^data:[^;]+;base64,/, ''), 'base64'),
            name: sanitizeFilename(String(req.body?.[nameKey] || 'artifact')),
          };
        }
        return {
          buf: Buffer.from(text, 'utf8'),
          name: sanitizeFilename(String(req.body?.[nameKey] || 'snippet.txt')),
        };
      };

      const a = loadSide('recordIdA', 'contentBase64A', 'nameA');
      const b = loadSide('recordIdB', 'contentBase64B', 'nameB');
      res.json({ comparison: compareTwoBuffers(a.buf, a.name, b.buf, b.name) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Comparison failed.' });
    }
  });

  router.delete('/records/:id', (req: Request, res: Response) => {
    const row = db.prepare(`SELECT * FROM forensic_records WHERE id = ?`).get(req.params.id) as
      | ForensicRow
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Forensic record not found.' });
      return;
    }
    try {
      unlinkReadOnlyFile(resolveInsideDir(FORENSICS_DIR, row.stored_name));
    } catch {
      // ignore
    }
    db.prepare(`DELETE FROM forensic_records WHERE id = ?`).run(row.id);
    db.prepare(`DELETE FROM local_index WHERE id = ?`).run(`forensic:${row.id}`);
    appendCustodyEvent({
      evidenceType: 'forensic',
      evidenceId: row.id,
      fileName: row.file_name,
      action: 'deleted',
      sha256: row.sha256,
      detail: 'Removed forensic record and unlocked read-only file',
    });
    res.json({ deleted: true, id: row.id });
  });

  return router;
}
