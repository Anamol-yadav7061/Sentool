import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';

const testDbName = `test-auth-security-${process.pid}.db`;
process.env.SENTOOL_DB_FILE = testDbName;

describe('Remote Operator Authentication, Token Scope, Rotation & Revocation', async () => {
  const { db, DB_PATH, initDatabase } = await import('../server/db.ts');
  const { createApiRouter } = await import('../server/api.ts');

  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    initDatabase();
    const app = express();
    app.set('trust proxy', true);
    app.use(express.json({ limit: '2mb' }));
    app.use('/api', createApiRouter('0.0.0.0', 0));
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

  it('allows localhost without auth by default, protects remote access when passcode is set, and enforces readonly scope + rotation + revocation', async () => {
    const remoteHeaders = { 'x-forwarded-for': '203.0.113.45' };

    // Before passcode configured: open locally
    const openLocal = await fetch(`${baseUrl}/overview`);
    assert.equal(openLocal.status, 200);

    // Configure operator passcode from localhost
    const passRes = await fetch(`${baseUrl}/security/configure-passcode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'sentool-strong-pass-42' }),
    });
    assert.equal(passRes.status, 200);
    const passData = (await passRes.json()) as { configured: boolean; plainTextToken: string };
    assert.equal(passData.configured, true);
    assert.ok(passData.plainTextToken.startsWith('snt_'));

    // Unauthenticated remote request must be denied 401
    const unauthRemote = await fetch(`${baseUrl}/overview`, { headers: remoteHeaders });
    assert.equal(unauthRemote.status, 401);
    const unauthJson = (await unauthRemote.json()) as { authRequired: boolean };
    assert.equal(unauthJson.authRequired, true);

    // Localhost remains open when SENTOOL_ENFORCE_LOCAL_AUTH is not true
    const localAfterPass = await fetch(`${baseUrl}/overview`);
    assert.equal(localAfterPass.status, 200);

    // Remote login via passcode issues expiring operator Bearer token
    const loginRes = await fetch(`${baseUrl}/security/login`, {
      method: 'POST',
      headers: { ...remoteHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'sentool-strong-pass-42', ttlHours: 4 }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = (await loginRes.json()) as { token: { id: string }; plainTextToken: string };

    // Mint a readonly scoped token
    const roMint = await fetch(`${baseUrl}/security/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Audit Viewer', ttlHours: 2, scope: 'readonly' }),
    });
    assert.equal(roMint.status, 201);
    const roData = (await roMint.json()) as { token: { id: string }; plainTextToken: string };

    // Readonly token allows GET from remote, blocks POST mutation with 403
    const roGet = await fetch(`${baseUrl}/reports`, {
      headers: { ...remoteHeaders, Authorization: `Bearer ${roData.plainTextToken}` },
    });
    assert.equal(roGet.status, 200);

    const roPost = await fetch(`${baseUrl}/reports`, {
      method: 'POST',
      headers: {
        ...remoteHeaders,
        'Content-Type': 'application/json',
        Authorization: `Bearer ${roData.plainTextToken}`,
      },
      body: JSON.stringify({ title: 'Should Be Blocked' }),
    });
    assert.equal(roPost.status, 403);

    // Rotate operator token: old token stops working, new token succeeds
    const rotRes = await fetch(`${baseUrl}/security/tokens/${loginJson.token.id}/rotate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttlHours: 8 }),
    });
    assert.equal(rotRes.status, 200);
    const rotData = (await rotRes.json()) as { token: { id: string }; plainTextToken: string };

    const oldAfterRot = await fetch(`${baseUrl}/overview`, {
      headers: { ...remoteHeaders, Authorization: `Bearer ${loginJson.plainTextToken}` },
    });
    assert.equal(oldAfterRot.status, 401);

    const newAfterRot = await fetch(`${baseUrl}/overview`, {
      headers: { ...remoteHeaders, Authorization: `Bearer ${rotData.plainTextToken}` },
    });
    assert.equal(newAfterRot.status, 200);

    // Revoke rotated token: immediately returns 401
    const revRes = await fetch(`${baseUrl}/security/tokens/${rotData.token.id}/revoke`, { method: 'POST' });
    assert.equal(revRes.status, 200);

    const afterRev = await fetch(`${baseUrl}/overview`, {
      headers: { ...remoteHeaders, Authorization: `Bearer ${rotData.plainTextToken}` },
    });
    assert.equal(afterRev.status, 401);
  });
});
