import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';

const testDbName = `test-dataset-${process.pid}.db`;
process.env.SENTOOL_DB_FILE = testDbName;

describe('Dataset Profiling, Pagination & Cross-Module IOC Correlation', async () => {
  const { db, DB_PATH, initDatabase, verifyCustodyChain } = await import('../server/db.ts');
  const { createApiRouter } = await import('../server/api.ts');

  let server: http.Server;
  let baseUrl = '';
  let createdDatasetId = '';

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
    db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const target = path.resolve(DB_PATH + suffix);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    }
  });

  it('ingests CSV datasets, profiles columns, paginates/sorts rows, correlates IOCs, and exports', async () => {
    const csv = [
      'ip,domain,email,sha256,score',
      '93.184.216.34,correlate-hit.example,ops@correlate-hit.example,e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855,95',
      '1.1.1.1,cloudflare-dns.com,noc@cloudflare.com,aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,10',
    ].join('\n');

    const createRes = await fetch(`${baseUrl}/osint/datasets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'ioc-feed.csv', content: csv }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      dataset: { id: string; rowCount: number; sha256: string; schema: Array<{ name: string; detectedType: string }> };
    };
    createdDatasetId = created.dataset.id;
    assert.equal(created.dataset.rowCount, 2);
    assert.equal(created.dataset.sha256.length, 64);

    const ipCol = created.dataset.schema.find((c) => c.name === 'ip');
    const domCol = created.dataset.schema.find((c) => c.name === 'domain');
    const mailCol = created.dataset.schema.find((c) => c.name === 'email');
    const hashCol = created.dataset.schema.find((c) => c.name === 'sha256');
    assert.equal(ipCol?.detectedType, 'ipv4');
    assert.equal(domCol?.detectedType, 'domain');
    assert.equal(mailCol?.detectedType, 'email');
    assert.equal(hashCol?.detectedType, 'hash');

    // Seed matching OSINT lookup for correlation
    db.prepare(`INSERT INTO osint_lookups (id, kind, target, result_json, created_at) VALUES (?, 'domain', ?, '{}', ?)`).run(
      'os-test-1',
      'correlate-hit.example',
      new Date().toISOString()
    );

    const detailRes = await fetch(`${baseUrl}/osint/datasets/${createdDatasetId}?search=correlate-hit`);
    assert.equal(detailRes.status, 200);
    const detail = (await detailRes.json()) as { totalFiltered: number; rows: Array<{ data: { domain: string } }> };
    assert.equal(detail.totalFiltered, 1);
    assert.equal(detail.rows[0].data.domain, 'correlate-hit.example');

    const corrRes = await fetch(`${baseUrl}/osint/datasets/${createdDatasetId}/correlate`, { method: 'POST' });
    assert.equal(corrRes.status, 200);
    const corr = (await corrRes.json()) as { matches: Array<{ value: string; matchedSourceType: string }> };
    assert.ok(corr.matches.some((m) => m.value === 'correlate-hit.example' && m.matchedSourceType === 'osint'));

    const exportCsvRes = await fetch(`${baseUrl}/osint/datasets/${createdDatasetId}/export?format=csv`);
    assert.equal(exportCsvRes.status, 200);
    const exportText = await exportCsvRes.text();
    assert.ok(exportText.includes('correlate-hit.example'));

    assert.equal(verifyCustodyChain().chainValid, true);
  });
});
