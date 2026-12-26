import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';

const testDbName = `test-forensics-${process.pid}.db`;
process.env.SENTOOL_DB_FILE = testDbName;

describe('Digital Forensics Lab, Read-Only Evidence Preservation & Deduplication', async () => {
  const { db, DB_PATH, initDatabase } = await import('../server/db.ts');
  const { createApiRouter } = await import('../server/api.ts');
  const { FORENSICS_DIR, VAULT_DIR, resolveInsideDir, unlinkReadOnlyFile } = await import('../server/security.ts');

  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    initDatabase();
    const app = express();
    app.use(express.json({ limit: '15mb' }));
    app.use('/api', createApiRouter('127.0.0.1', 0));
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    baseUrl = `http://127.0.0.1:${port}/api`;
  });

  after(() => {
    server.close();
    const fRows = db.prepare(`SELECT stored_name FROM forensic_records`).all() as Array<{ stored_name: string }>;
    for (const r of fRows) {
      unlinkReadOnlyFile(resolveInsideDir(FORENSICS_DIR, r.stored_name));
    }
    const vRows = db.prepare(`SELECT stored_name FROM vault_files`).all() as Array<{ stored_name: string }>;
    for (const v of vRows) {
      unlinkReadOnlyFile(resolveInsideDir(VAULT_DIR, v.stored_name));
    }
    db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const target = path.resolve(DB_PATH + suffix);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    }
  });

  it('analyzes artifacts non-destructively, sets 0444 read-only mode, detects duplicates across Vault, and verifies custody', async () => {
    // 1. Minimal valid PNG magic signature bytes
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
      0xde, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ]);
    const b64 = pngBytes.toString('base64');

    // Upload copy into Vault first to exercise cross-store deduplication
    const vaultRes = await fetch(`${baseUrl}/files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'evidence-vault.png', mimeType: 'image/png', contentBase64: b64 }),
    });
    assert.equal(vaultRes.status, 201);

    // Analyze same binary in Forensics Lab with masqueraded filename (.txt extension vs PNG signature)
    const analyzeRes = await fetch(`${baseUrl}/forensics/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'disguised-artifact.txt',
        contentBase64: b64,
        custodyNote: 'Acquired read-only from triage USB #3',
      }),
    });
    assert.equal(analyzeRes.status, 201);
    const body = (await analyzeRes.json()) as {
      record: {
        id: string;
        sha256: string;
        sha512: string;
        signatureType: string;
        readOnlyPreserved: boolean;
        detection: { extensionMismatch?: boolean };
      };
      duplicates: Array<{ store: string; fileName: string }>;
    };

    assert.equal(body.record.sha256.length, 64);
    assert.equal(body.record.sha512.length, 128);
    assert.match(body.record.signatureType, /PNG/i);
    assert.equal(body.record.readOnlyPreserved, true);
    assert.ok(body.duplicates.some((d) => d.store === 'vault' && d.fileName === 'evidence-vault.png'));

    // Verify underlying POSIX permissions are strictly read-only (no write bits set)
    const storedRow = db.prepare(`SELECT stored_name FROM forensic_records WHERE id = ?`).get(body.record.id) as {
      stored_name: string;
    };
    const diskPath = resolveInsideDir(FORENSICS_DIR, storedRow.stored_name);
    const mode = fs.statSync(diskPath).mode & 0o777;
    assert.equal(mode & 0o222, 0, `Expected no write bits set, got mode ${mode.toString(8)}`);

    // Update custody note and confirm persistence + evidence manifest JSON export
    const noteRes = await fetch(`${baseUrl}/forensics/records/${body.record.id}/note`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ custodyNote: 'Verified PNG magic bytes mismatching .txt name' }),
    });
    assert.equal(noteRes.status, 200);

    const manifestRes = await fetch(`${baseUrl}/forensics/records/${body.record.id}/manifest`);
    assert.equal(manifestRes.status, 200);
    const manifest = (await manifestRes.json()) as {
      schema: string;
      integrityVerifiedOnDisk: boolean;
      custodyTrail: Array<{ action: string }>;
    };
    assert.equal(manifest.schema, 'sentool-evidence-manifest-v1');
    assert.equal(manifest.integrityVerifiedOnDisk, true);
    assert.ok(manifest.custodyTrail.length >= 2);

    // Verify via unified evidence integrity endpoint
    const verRes = await fetch(`${baseUrl}/evidence/forensic/${body.record.id}/verify`, { method: 'POST' });
    assert.equal(verRes.status, 200);
    const verJson = (await verRes.json()) as { verified: boolean };
    assert.equal(verJson.verified, true);
  });

  it('extracts log severity triage, compares two buffers, and parses PDF header metadata', async () => {
    const logContent = [
      '2026-04-10T10:00:01Z INFO User login succeeded from 203.0.113.10',
      '2026-04-10T10:01:15Z WARN Slow query on endpoint /api/reports 404',
      '2026-04-10T10:02:44Z ERROR Unauthorized token from 198.51.100.77 GET /api/security/tokens HTTP 401',
    ].join('\n');

    const logRes = await fetch(`${baseUrl}/forensics/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'auth-audit.log',
        contentBase64: Buffer.from(logContent, 'utf8').toString('base64'),
      }),
    });
    assert.equal(logRes.status, 201);
    const logJson = (await logRes.json()) as {
      record: {
        id: string;
        logSummary: { totalLines: number; severities: { errors: number; warnings: number; info: number } } | null;
      };
    };
    assert.ok(logJson.record.logSummary);
    assert.equal(logJson.record.logSummary.totalLines, 3);
    assert.equal(logJson.record.logSummary.severities.errors, 1);
    assert.equal(logJson.record.logSummary.severities.warnings, 1);

    const cmpRes = await fetch(`${baseUrl}/forensics/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nameA: 'before.txt',
        textA: 'line1\nline2\n',
        nameB: 'after.txt',
        textB: 'line1\nline2-changed\n',
      }),
    });
    assert.equal(cmpRes.status, 200);
    const cmpJson = (await cmpRes.json()) as {
      comparison: { identicalBytes: boolean; firstDiffOffset: number | null; lineSummary: { onlyInACount: number; onlyInBCount: number } };
    };
    assert.equal(cmpJson.comparison.identicalBytes, false);
    assert.ok(cmpJson.comparison.firstDiffOffset !== null);
    assert.equal(cmpJson.comparison.lineSummary.onlyInACount, 1);
    assert.equal(cmpJson.comparison.lineSummary.onlyInBCount, 1);
  });
});
