import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';

const testDbName = `test-evidence-jobs-${process.pid}.db`;
process.env.SENTOOL_DB_FILE = testDbName;

describe('Evidence Custody Integrity & Bounded Background Jobs', async () => {
  const { db, DB_PATH, initDatabase, appendCustodyEvent, verifyCustodyChain } = await import('../server/db.ts');
  const { createApiRouter } = await import('../server/api.ts');
  const { MAX_CONCURRENT_TASKS, TASK_TIMEOUT_MS, cancelTask, enqueueToolTask, getJobQueueMetrics } = await import(
    '../server/taskQueue.ts'
  );
  const { VAULT_DIR, resolveInsideDir } = await import('../server/security.ts');

  let server: http.Server;
  let baseUrl = '';
  const createdVaultStoredNames: string[] = [];

  before(async () => {
    initDatabase();
    const app = express();
    app.use(express.json({ limit: '10mb' }));
    app.use('/api', createApiRouter('127.0.0.1', 0));
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    baseUrl = `http://127.0.0.1:${port}/api`;
  });

  after(() => {
    server.close();
    for (const storedName of createdVaultStoredNames) {
      try {
        const p = resolveInsideDir(VAULT_DIR, storedName);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
    db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const target = path.resolve(DB_PATH + suffix);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    }
  });

  it('verifies stored Vault evidence SHA-256 on disk and detects tampering on disk and in the hash chain', async () => {
    const contentB64 = Buffer.from('SENTOOL forensic sample artifact\n').toString('base64');
    const upRes = await fetch(`${baseUrl}/files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'sample-artifact.txt', mimeType: 'text/plain', contentBase64: contentB64 }),
    });
    assert.equal(upRes.status, 201);
    const upData = (await upRes.json()) as { file: { id: string; storedName: string; sha256: string } };
    createdVaultStoredNames.push(upData.file.storedName);

    const verOkRes = await fetch(`${baseUrl}/evidence/vault/${upData.file.id}/verify`, { method: 'POST' });
    assert.equal(verOkRes.status, 200);
    const verOk = (await verOkRes.json()) as { verified: boolean; actualSha256: string };
    assert.equal(verOk.verified, true);
    assert.equal(verOk.actualSha256, upData.file.sha256);

    // Confirm Vault evidence is preserved read-only on disk, then simulate adversarial tampering
    const diskPath = resolveInsideDir(VAULT_DIR, upData.file.storedName);
    const mode = fs.statSync(diskPath).mode & 0o777;
    assert.equal(mode & 0o222, 0, `Expected read-only Vault evidence, got mode ${mode.toString(8)}`);
    fs.chmodSync(diskPath, 0o644);
    fs.writeFileSync(diskPath, 'MODIFIED_BYTES');

    const verBadRes = await fetch(`${baseUrl}/evidence/vault/${upData.file.id}/verify`, { method: 'POST' });
    assert.equal(verBadRes.status, 200);
    const verBad = (await verBadRes.json()) as { verified: boolean };
    assert.equal(verBad.verified, false);

    // Verify hash-chain detects row tampering in evidence_custody
    appendCustodyEvent({
      evidenceType: 'dataset',
      evidenceId: 'dst-check',
      fileName: 'chain.csv',
      action: 'analyzed',
      sha256: '0'.repeat(64),
      detail: 'Original valid detail',
    });
    assert.equal(verifyCustodyChain().chainValid, true);

    const lastRow = db.prepare(`SELECT MAX(seq) AS max_seq FROM evidence_custody`).get() as { max_seq: number };
    db.prepare(`UPDATE evidence_custody SET detail = 'TAMPERED_DETAIL' WHERE seq = ?`).run(lastRow.max_seq);
    const tamperedCheck = verifyCustodyChain();
    assert.equal(tamperedCheck.chainValid, false);
    assert.equal(tamperedCheck.brokenAtSeq, lastRow.max_seq);
  });

  it('tracks job queue bounds, metrics, and immediate cancellation', async () => {
    assert.equal(MAX_CONCURRENT_TASKS, 4);
    assert.equal(TASK_TIMEOUT_MS, 30_000);

    const toolRow = db.prepare(`SELECT * FROM tools WHERE id = 'core.hash-digest'`).get() as unknown as Parameters<
      typeof enqueueToolTask
    >[0];
    const task = enqueueToolTask(toolRow, { text: 'hello-queue' });
    assert.ok(task.id.startsWith('tsk-'));

    const metricsRes = await fetch(`${baseUrl}/jobs/metrics`);
    assert.equal(metricsRes.status, 200);
    const metrics = (await metricsRes.json()) as ReturnType<typeof getJobQueueMetrics>;
    assert.equal(metrics.maxConcurrent, 4);

    const cancelled = cancelTask(task.id);
    assert.ok(cancelled === null || ['cancelled', 'completed'].includes(cancelled.status));
  });
});
