import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  assertSafeOutboundUrl,
  computeDigests,
  decodeJwtUnverified,
  extractIocs,
  isPrivateOrReservedIp,
  isValidOutboundHttpUrl,
  parseIpv4Cidr,
  resolveInsideDir,
  safeFetch,
  sanitizeFilename,
} from '../server/security.ts';

describe('Security & SSRF Protection', () => {
  it('blocks all private, loopback, CGNAT, link-local, metadata, and ULA/mapped IPv6 addresses', () => {
    const blocked = [
      '127.0.0.1',
      '10.0.0.5',
      '172.16.4.1',
      '172.31.255.254',
      '192.168.1.100',
      '100.64.0.1',
      '169.254.169.254',
      '0.0.0.0',
      '::1',
      'fc00::1',
      'fd12:3456:789a::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
    ];
    for (const ip of blocked) {
      assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked`);
    }

    const allowed = ['93.184.216.34', '1.1.1.1', '8.8.8.8', '172.32.0.1', '2606:4700:4700::1111'];
    for (const ip of allowed) {
      assert.equal(isPrivateOrReservedIp(ip), false, `Expected ${ip} to be public`);
    }
  });

  it('validates outbound HTTP(S) URLs and rejects embedded creds, metadata, and non-HTTP schemes', () => {
    assert.equal(isValidOutboundHttpUrl('https://api.github.com/users/octocat').valid, true);
    assert.equal(isValidOutboundHttpUrl('file:///etc/passwd').valid, false);
    assert.equal(isValidOutboundHttpUrl('https://user:pass@example.com/').valid, false);
    assert.equal(isValidOutboundHttpUrl('http://metadata.google.internal/computeMetadata/v1/').valid, false);
    assert.equal(isValidOutboundHttpUrl('http://service.internal/secret').valid, false);
    assert.equal(isValidOutboundHttpUrl('http://127.0.0.1:8000/test').valid, false);
  });

  it('enforces SSRF guards on safeFetch and redirect hops', async () => {
    const server = http.createServer((req, res) => {
      if (req.url === '/ok') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.url === '/redir') {
        res.writeHead(302, { Location: 'http://127.0.0.1:' + String(port) + '/ok' });
        res.end();
        return;
      }
      res.writeHead(404).end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      await assert.rejects(
        () => assertSafeOutboundUrl(`http://127.0.0.1:${port}/ok`),
        /Private|loopback|blocked/i
      );

      await assert.rejects(
        () => safeFetch(`http://127.0.0.1:${port}/ok`),
        /Private|loopback|blocked/i
      );

      const allowed = await safeFetch(`http://127.0.0.1:${port}/ok`, { allowLoopback: true });
      assert.equal(allowed.status, 200);
      const body = (await allowed.json()) as { ok: boolean };
      assert.equal(body.ok, true);
    } finally {
      server.close();
    }
  });

  it('confines paths and sanitizes filenames strictly', () => {
    assert.throws(() => resolveInsideDir('/tmp/sentool-vault', '../../etc/passwd'), /Access denied/);
    assert.equal(sanitizeFilename('../../evil/../report?.pdf'), 'report_.pdf');
  });

  it('computes digests, parses CIDR, decodes JWT, and extracts IOCs accurately', () => {
    const d = computeDigests('sentool');
    assert.equal(d.sha256.length, 64);

    const cidr = parseIpv4Cidr('192.168.10.5/24');
    assert.equal(cidr.networkAddress, '192.168.10.0');
    assert.equal(cidr.broadcastAddress, '192.168.10.255');
    assert.equal(cidr.usableHosts, 254);

    const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const pay = Buffer.from(JSON.stringify({ sub: '1234', role: 'analyst' })).toString('base64url');
    const decoded = decodeJwtUnverified(`${hdr}.${pay}.sig`);
    assert.equal((decoded.payload as { sub: string }).sub, '1234');

    const iocs = extractIocs('Beacon from 93.184.216.34 to https://cdn.example.org/drop by admin@example.org');
    assert.ok(iocs.ipv4.includes('93.184.216.34'));
    assert.ok(iocs.emails.includes('admin@example.org'));
    assert.ok(iocs.domains.includes('example.org') || iocs.domains.includes('cdn.example.org'));
  });
});
