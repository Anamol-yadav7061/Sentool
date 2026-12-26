import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';

const testDbName = `test-backup-recovery-${process.pid}.db`;
process.env.SENTOOL_DB_FILE = testDbName;

describe('Atomic SQLite VACUUM INTO Backup & Recovery Verification', async () => {
  const { db, DB_PATH, initDatabase } = await import('../server/db.ts');
  const { createApiRouter } = await import('../server/api.ts');
  const { TMP_DIR, resolveInsideDir } = await import('../server/security.ts');

  let server: http.Server;
  let baseUrl = '';
  const restoredTempPath = resolveInsideDir(TMP_DIR, `restored-${process.pid}.db`);

  before(async () => {
    initDatabase();
    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api', createApiRouter('127.0.0.1', 0));
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    baseUrl = `http://127.0.0.1:${port}/api`;
  });

  after(() => {
    server.close();
    if (fs.existsSync(restoredTempPath)) fs.unlinkSync(restoredTempPath);
    db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const target = path.resolve(DB_PATH + suffix);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    }
  });

  it('verifies DB integrity + custody chain and produces an independent restorable SQLite backup snapshot', async () => {
    // Seed a real report prior to snapshot
    const createRes = await fetch(`${baseUrl}/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Pre-Backup Snapshot Sentinel Report',
        summary: 'Verifies VACUUM INTO durability across simulated deletion.',
        category: 'Audit',
      }),
    });
    assert.equal(createRes.status, 201);
    const { report } = (await createRes.json()) as { report: { id: string; title: string } };

    // Verify health & custody chain
    const verifyRes = await fetch(`${baseUrl}/backup/verify`, { method: 'POST' });
    assert.equal(verifyRes.status, 200);
    const verifyJson = (await verifyRes.json()) as {
      sqliteHealthy: boolean;
      sqliteIntegrity: string;
      custody: { chainValid: boolean };
    };
    assert.equal(verifyJson.sqliteHealthy, true);
    assert.equal(verifyJson.sqliteIntegrity, 'ok');
    assert.equal(verifyJson.custody.chainValid, true);

    // Export atomic VACUUM INTO snapshot
    const expRes = await fetch(`${baseUrl}/backup/export`, { method: 'POST' });
    assert.equal(expRes.status, 200);
    const bytes = Buffer.from(await expRes.arrayBuffer());
    assert.equal(bytes.subarray(0, 15).toString('ascii'), 'SQLite format 3');

    fs.writeFileSync(restoredTempPath, bytes);

    // Delete report from active primary database to simulate data loss
    const delRes = await fetch(`${baseUrl}/reports/${report.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);

    // Confirm restored snapshot file opens cleanly, passes integrity_check, and preserves deleted report
    const restoredDb = new DatabaseSync(restoredTempPath, { readOnly: true });
    try {
      const check = restoredDb.prepare(`PRAGMA integrity_check`).get() as { integrity_check: string };
      assert.equal(check.integrity_check, 'ok');
      const recovered = restoredDb.prepare(`SELECT id, title FROM reports WHERE id = ?`).get(report.id) as
        | { id: string; title: string }
        | undefined;
      assert.ok(recovered);
      assert.equal(recovered.title, 'Pre-Backup Snapshot Sentinel Report');
    } finally {
      restoredDb.close();
    }
  });
});
