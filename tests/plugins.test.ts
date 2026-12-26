import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';

const testDbName = `test-plugins-${process.pid}.db`;
process.env.SENTOOL_DB_FILE = testDbName;

describe('Extensible Plugin Manifests & Permission Enforcement', async () => {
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

  it('installs declarative transform plugins, executes them, blocks disabled execution, and cleans up', async () => {
    // Reject unsupported transform
    const badRes = await fetch(`${baseUrl}/plugins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bad Transform',
        description: 'Should fail validation',
        kind: 'local-transform',
        transform: 'arbitrary-eval',
      }),
    });
    assert.equal(badRes.status, 400);

    // Install valid plugin
    const insRes = await fetch(`${baseUrl}/plugins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test IOC Parser',
        description: 'Extracts network indicators locally.',
        kind: 'local-transform',
        transform: 'extract-iocs',
        permissions: ['clipboard:read'],
      }),
    });
    assert.equal(insRes.status, 201);
    const installed = (await insRes.json()) as { plugin: { id: string; enabled: boolean } };
    assert.equal(installed.plugin.enabled, true);

    // Execute enabled plugin
    const execRes = await fetch(`${baseUrl}/plugins/${installed.plugin.id}/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'Beacon to 93.184.216.34 and https://alert.example.org' }),
    });
    assert.equal(execRes.status, 200);
    const execJson = (await execRes.json()) as { result: { ipv4: string[] } };
    assert.ok(execJson.result.ipv4.includes('93.184.216.34'));

    // Disable and verify 403 block
    await fetch(`${baseUrl}/plugins/${installed.plugin.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    const blockedRes = await fetch(`${baseUrl}/plugins/${installed.plugin.id}/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: '93.184.216.34' }),
    });
    assert.equal(blockedRes.status, 403);

    // Protect built-in plugins from deletion, allow custom uninstall
    const delBuiltinRes = await fetch(`${baseUrl}/plugins/plugin.core-crypto`, { method: 'DELETE' });
    assert.equal(delBuiltinRes.status, 400);

    const delCustomRes = await fetch(`${baseUrl}/plugins/${installed.plugin.id}`, { method: 'DELETE' });
    assert.equal(delCustomRes.status, 200);
  });
});
