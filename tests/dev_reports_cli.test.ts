import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';

const testDbName = `test-dev-reports-cli-${process.pid}.db`;
process.env.SENTOOL_DB_FILE = testDbName;

describe('Developer Toolbox, Plugin SDK Updates, Integrated CLI & Multi-Format Report Exports', async () => {
  const { db, DB_PATH, initDatabase } = await import('../server/db.ts');
  const { createApiRouter } = await import('../server/api.ts');

  let server: http.Server;
  let baseUrl = '';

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
    db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const target = path.resolve(DB_PATH + suffix);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    }
  });

  it('validates XML/YAML parsers and CSPRNG token batch endpoints', async () => {
    const xmlOk = await fetch(`${baseUrl}/dev/xml`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ xml: '<root><item id="1">hello</item></root>' }),
    });
    assert.equal(xmlOk.status, 200);
    const xmlJson = (await xmlOk.json()) as { valid: boolean; rootTag: string; elementCount: number };
    assert.equal(xmlJson.valid, true);
    assert.equal(xmlJson.rootTag, 'root');
    assert.equal(xmlJson.elementCount, 2);

    const xmlBad = await fetch(`${baseUrl}/dev/xml`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ xml: '<root><item></wrong></root>' }),
    });
    const xmlBadJson = (await xmlBad.json()) as { valid: boolean };
    assert.equal(xmlBadJson.valid, false);

    const yamlRes = await fetch(`${baseUrl}/dev/yaml`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ yaml: 'service: sentool\nport: 3000\nfeatures:\n  - ocr\n  - pcap' }),
    });
    assert.equal(yamlRes.status, 200);
    const yamlJson = (await yamlRes.json()) as { valid: boolean; parsed: { service: string; port: number } };
    assert.equal(yamlJson.valid, true);
    assert.equal(yamlJson.parsed.service, 'sentool');
    assert.equal(yamlJson.parsed.port, 3000);

    const randRes = await fetch(`${baseUrl}/dev/crypto-random`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: 3, byteLength: 16 }),
    });
    assert.equal(randRes.status, 200);
    const randJson = (await randRes.json()) as { uuids: string[]; tokensHex: string[] };
    assert.equal(randJson.uuids.length, 3);
    assert.equal(randJson.tokensHex[0].length, 32);
  });

  it('executes allowlisted sentool CLI subcommands and rejects arbitrary shell strings', async () => {
    const cmds = ['sentool help', 'sentool system info', 'sentool network status', 'sentool forensics verify'];
    for (const command of cmds) {
      const res = await fetch(`${baseUrl}/terminal/exec`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command }),
      });
      assert.equal(res.status, 200);
      const data = (await res.json()) as { output: string; level: string };
      assert.ok(data.output.length > 10);
      assert.notEqual(data.level, 'error');
    }

    const blockedRes = await fetch(`${baseUrl}/terminal/exec`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command: 'rm -rf /' }),
    });
    assert.equal(blockedRes.status, 200);
    const blockedJson = (await blockedRes.json()) as { level: string; output: string };
    assert.equal(blockedJson.level, 'error');
    assert.match(blockedJson.output, /Unknown command.*safe SENTOOL commands/i);
  });

  it('exposes Plugin SDK schema and supports version-checked plugin updates', async () => {
    const sdkRes = await fetch(`${baseUrl}/plugins/sdk`);
    assert.equal(sdkRes.status, 200);
    const sdk = (await sdkRes.json()) as { sdkVersion: string; allowedPermissions: string[] };
    assert.ok(sdk.sdkVersion);
    assert.ok(sdk.allowedPermissions.includes('filesystem:read'));

    const insRes = await fetch(`${baseUrl}/plugins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'SDK Versioned Plugin',
        description: 'Initial version',
        version: '1.0.0',
        kind: 'local-transform',
        transform: 'hash-bundle',
      }),
    });
    assert.equal(insRes.status, 201);
    const { plugin } = (await insRes.json()) as { plugin: { id: string; version: string } };

    // Downgrade / equal version rejected
    const badUpd = await fetch(`${baseUrl}/plugins/${plugin.id}/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: '1.0.0', changelog: 'No bump' }),
    });
    assert.equal(badUpd.status, 400);

    // Semver bump succeeds
    const okUpd = await fetch(`${baseUrl}/plugins/${plugin.id}/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: '1.1.0', changelog: 'Added SHA-512 support' }),
    });
    assert.equal(okUpd.status, 200);
    const updated = (await okUpd.json()) as { plugin: { version: string; changelog: string } };
    assert.equal(updated.plugin.version, '1.1.0');
    assert.match(updated.plugin.changelog, /SHA-512/);
  });

  it('creates a report and exports verified non-empty PDF, HTML, JSON, CSV, TXT, and MD files', async () => {
    const createRes = await fetch(`${baseUrl}/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Part 4 Audit Report',
        summary: 'Verified report generation across every format.',
        category: 'Forensics',
        sourceRefs: ['sha256:abcdef012345', 'pcap:cap-test'],
        technicalNotes: 'Zero simulated findings.',
        content: { findings: 2, status: 'verified' },
      }),
    });
    assert.equal(createRes.status, 201);
    const { report } = (await createRes.json()) as { report: { id: string; title: string } };

    // Verify PDF export starts with %PDF-
    const pdfRes = await fetch(`${baseUrl}/reports/${report.id}/export?format=pdf`);
    assert.equal(pdfRes.status, 200);
    assert.match(pdfRes.headers.get('content-type') || '', /application\/pdf/);
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(pdfBuf.byteLength > 500);

    // Verify HTML, CSV, TXT, MD, JSON exports
    const htmlRes = await fetch(`${baseUrl}/reports/${report.id}/export?format=html`);
    assert.equal(htmlRes.status, 200);
    assert.match(await htmlRes.text(), /Part 4 Audit Report/);

    const csvRes = await fetch(`${baseUrl}/reports/${report.id}/export?format=csv`);
    assert.equal(csvRes.status, 200);
    assert.match(await csvRes.text(), /"Part 4 Audit Report"/);

    const txtRes = await fetch(`${baseUrl}/reports/${report.id}/export?format=txt`);
    assert.equal(txtRes.status, 200);
    assert.match(await txtRes.text(), /TECHNICAL NOTES/);

    const mdRes = await fetch(`${baseUrl}/reports/${report.id}/export?format=md`);
    assert.equal(mdRes.status, 200);
    assert.match(await mdRes.text(), /# Part 4 Audit Report/);

    const jsonRes = await fetch(`${baseUrl}/reports/${report.id}/export?format=json`);
    assert.equal(jsonRes.status, 200);
    const jsonData = (await jsonRes.json()) as { title: string; sourceRefs: string[] };
    assert.equal(jsonData.title, 'Part 4 Audit Report');
    assert.equal(jsonData.sourceRefs.length, 2);
  });
});
