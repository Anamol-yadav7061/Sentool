import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';

const testDbName = `test-network-system-${process.pid}.db`;
process.env.SENTOOL_DB_FILE = testDbName;

describe('Network Diagnostics, IPv4/IPv6 Utilities, SSRF Guards & System Intelligence', async () => {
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

  it('inspects host interfaces cleanly with passive read-only notice', async () => {
    const res = await fetch(`${baseUrl}/network/interfaces`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      interfaces: Array<{ name: string; addresses: Array<{ family: string; address: string }> }>;
      monitoringNotice: string;
    };
    assert.ok(Array.isArray(data.interfaces) && data.interfaces.length >= 1);
    assert.match(data.monitoringNotice, /packet injection are prohibited/i);
  });

  it('computes IPv4 CIDR subnets and IPv6 normalized/expanded forms offline', async () => {
    const v4Res = await fetch(`${baseUrl}/network/ip-utility`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: '10.24.0.17/24' }),
    });
    assert.equal(v4Res.status, 200);
    const v4 = (await v4Res.json()) as {
      kind: string;
      detail: {
        networkAddress: string;
        broadcastAddress: string;
        usableHosts: number;
        scope: string;
      };
    };
    assert.equal(v4.kind, 'ipv4-cidr');
    assert.equal(v4.detail.networkAddress, '10.24.0.0');
    assert.equal(v4.detail.broadcastAddress, '10.24.0.255');
    assert.equal(v4.detail.usableHosts, 254);

    const v6Res = await fetch(`${baseUrl}/network/ip-utility`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: '2001:4860::1/48' }),
    });
    assert.equal(v6Res.status, 200);
    const v6 = (await v6Res.json()) as { kind: string; detail: { expanded: string; scope: string } };
    assert.equal(v6.kind, 'ipv6');
    assert.equal(v6.detail.expanded, '2001:4860:0000:0000:0000:0000:0000:0001');
    assert.equal(v6.detail.scope, 'Global Unicast');
  });

  it('blocks SSRF targets on TCP latency, TLS probe, and HTTP diagnostics', async () => {
    const blockedHosts = ['127.0.0.1', '169.254.169.254', '10.0.0.1'];
    for (const host of blockedHosts) {
      const latRes = await fetch(`${baseUrl}/network/latency`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host, port: 443 }),
      });
      assert.equal(latRes.status, 400, `Expected SSRF block on latency for ${host}`);

      const tlsRes = await fetch(`${baseUrl}/network/tls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host, port: 443 }),
      });
      assert.equal(tlsRes.status, 400, `Expected SSRF block on TLS for ${host}`);
    }

    const httpRes = await fetch(`${baseUrl}/network/http`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data/' }),
    });
    assert.equal(httpRes.status, 400);

    const histRes = await fetch(`${baseUrl}/network/history`);
    assert.equal(histRes.status, 200);
    const histData = (await histRes.json()) as { history: unknown[] };
    assert.ok(Array.isArray(histData.history));
  });

  it('reports honest live host OS telemetry and cross-platform support profiles', async () => {
    const res = await fetch(`${baseUrl}/system/info`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      host: {
        platform: string;
        arch: string;
        cpuCores: number;
        memory: { totalBytes: number; usedPct: number };
      };
      platformProfiles: Array<{ id: string; activeOnThisHost: boolean }>;
    };

    assert.equal(data.host.platform, process.platform);
    assert.ok(data.host.cpuCores >= 1);
    assert.ok(data.host.memory.totalBytes > 0);
    assert.ok(data.platformProfiles.some((p) => p.activeOnThisHost));
  });
});
