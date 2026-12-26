import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parsePcapBuffer } from '../server/pcap/parser.ts';

function ipv4Bytes(ip: string): Buffer {
  return Buffer.from(ip.split('.').map(Number));
}

function buildEthIpv4Packet(srcIp: string, dstIp: string, proto: number, l4Payload: Buffer): Buffer {
  const eth = Buffer.alloc(14);
  eth.writeUInt16BE(0x0800, 12); // IPv4

  const ipHeader = Buffer.alloc(20);
  ipHeader[0] = 0x45; // v4, IHL=5
  const totalLen = 20 + l4Payload.length;
  ipHeader.writeUInt16BE(totalLen, 2);
  ipHeader[8] = 64; // TTL
  ipHeader[9] = proto;
  ipv4Bytes(srcIp).copy(ipHeader, 12);
  ipv4Bytes(dstIp).copy(ipHeader, 16);

  return Buffer.concat([eth, ipHeader, l4Payload]);
}

function buildUdpSegment(srcPort: number, dstPort: number, appPayload: Buffer): Buffer {
  const hdr = Buffer.alloc(8);
  hdr.writeUInt16BE(srcPort, 0);
  hdr.writeUInt16BE(dstPort, 2);
  hdr.writeUInt16BE(8 + appPayload.length, 4);
  return Buffer.concat([hdr, appPayload]);
}

function buildTcpSegment(srcPort: number, dstPort: number, flags: number, appPayload: Buffer): Buffer {
  const hdr = Buffer.alloc(20);
  hdr.writeUInt16BE(srcPort, 0);
  hdr.writeUInt16BE(dstPort, 2);
  hdr[12] = 0x50; // data offset = 5 (20 bytes)
  hdr[13] = flags;
  hdr.writeUInt16BE(65535, 14);
  return Buffer.concat([hdr, appPayload]);
}

function buildDnsQueryPayload(domain: string): Buffer {
  const hdr = Buffer.alloc(12);
  hdr.writeUInt16BE(0x1337, 0); // Transaction ID
  hdr.writeUInt16BE(0x0100, 2); // Standard query
  hdr.writeUInt16BE(1, 4); // QDCOUNT = 1

  const labelBufs: Buffer[] = [];
  for (const part of domain.split('.')) {
    const b = Buffer.from(part, 'ascii');
    labelBufs.push(Buffer.from([b.length]), b);
  }
  labelBufs.push(Buffer.from([0x00])); // terminator
  const tail = Buffer.alloc(4);
  tail.writeUInt16BE(1, 0); // QTYPE A
  tail.writeUInt16BE(1, 2); // QCLASS IN

  return Buffer.concat([hdr, ...labelBufs, tail]);
}

function buildTlsClientHelloWithSni(sniHost: string): Buffer {
  const hostBytes = Buffer.from(sniHost, 'ascii');
  // Server Name extension payload: listLen(2) + type(1=0x00) + nameLen(2) + hostBytes
  const extData = Buffer.alloc(5 + hostBytes.length);
  extData.writeUInt16BE(3 + hostBytes.length, 0);
  extData[2] = 0x00;
  extData.writeUInt16BE(hostBytes.length, 3);
  hostBytes.copy(extData, 5);

  // Extension header: type(0x0000) + len(2) + extData
  const ext = Buffer.alloc(4 + extData.length);
  ext.writeUInt16BE(0x0000, 0);
  ext.writeUInt16BE(extData.length, 2);
  extData.copy(ext, 4);

  // Handshake body: clientVersion(2) + random(32) + sessionIdLen(1=0) + cipherSuitesLen(2=2) + cipher(2) + compLen(1=1) + comp(1=0) + extsLen(2) + ext
  const chBody = Buffer.alloc(2 + 32 + 1 + 2 + 2 + 1 + 1 + 2 + ext.length);
  chBody.writeUInt16BE(0x0303, 0); // TLS 1.2
  let off = 34;
  chBody[off++] = 0; // session id len
  chBody.writeUInt16BE(2, off); // cipher suites len
  off += 2;
  chBody.writeUInt16BE(0x1301, off);
  off += 2;
  chBody[off++] = 1; // compression methods len
  chBody[off++] = 0; // null
  chBody.writeUInt16BE(ext.length, off);
  off += 2;
  ext.copy(chBody, off);

  // Handshake header: msgType=1 + 3-byte length
  const hs = Buffer.alloc(4 + chBody.length);
  hs[0] = 0x01;
  hs[1] = (chBody.length >> 16) & 0xff;
  hs[2] = (chBody.length >> 8) & 0xff;
  hs[3] = chBody.length & 0xff;
  chBody.copy(hs, 4);

  // TLS Record header: type=22 + version=0x0301 + length
  const rec = Buffer.alloc(5 + hs.length);
  rec[0] = 0x16;
  rec.writeUInt16BE(0x0301, 1);
  rec.writeUInt16BE(hs.length, 3);
  hs.copy(rec, 5);
  return rec;
}

function buildPcapFile(frames: Array<{ sec: number; usec: number; data: Buffer }>): Buffer {
  const gh = Buffer.alloc(24);
  gh.writeUInt32LE(0xa1b2c3d4, 0); // little-endian microsecond PCAP magic
  gh.writeUInt16LE(2, 4);
  gh.writeUInt16LE(4, 6);
  gh.writeUInt32LE(65535, 16);
  gh.writeUInt32LE(1, 20); // Ethernet

  const parts: Buffer[] = [gh];
  for (const f of frames) {
    const ph = Buffer.alloc(16);
    ph.writeUInt32LE(f.sec, 0);
    ph.writeUInt32LE(f.usec, 4);
    ph.writeUInt32LE(f.data.length, 8);
    ph.writeUInt32LE(f.data.length, 12);
    parts.push(ph, f.data);
  }
  return Buffer.concat(parts);
}

function buildPcapNgFile(frameData: Buffer): Buffer {
  // SHB: type=0x0a0d0d0a, len=28, byteOrderMagic=0x1a2b3c4d
  const shb = Buffer.alloc(28);
  shb.writeUInt32LE(0x0a0d0d0a, 0);
  shb.writeUInt32LE(28, 4);
  shb.writeUInt32LE(0x1a2b3c4d, 8);
  shb.writeUInt16LE(1, 12);
  shb.writeUInt16LE(0, 14);
  shb.writeBigInt64LE(-1n, 16);
  shb.writeUInt32LE(28, 24);

  // IDB: type=0x00000001, len=20, linkType=1
  const idb = Buffer.alloc(20);
  idb.writeUInt32LE(0x00000001, 0);
  idb.writeUInt32LE(20, 4);
  idb.writeUInt16LE(1, 8);
  idb.writeUInt32LE(65535, 12);
  idb.writeUInt32LE(20, 16);

  // EPB: type=0x00000006, 28 + padded(frameData) + 4
  const paddedLen = Math.ceil(frameData.length / 4) * 4;
  const totalLen = 32 + paddedLen;
  const epb = Buffer.alloc(totalLen);
  epb.writeUInt32LE(0x00000006, 0);
  epb.writeUInt32LE(totalLen, 4);
  epb.writeUInt32LE(0, 8); // interface 0
  epb.writeUInt32LE(0x00000001, 12); // tsHigh
  epb.writeUInt32LE(0x00000000, 16); // tsLow
  epb.writeUInt32LE(frameData.length, 20);
  epb.writeUInt32LE(frameData.length, 24);
  frameData.copy(epb, 28);
  epb.writeUInt32LE(totalLen, totalLen - 4);

  return Buffer.concat([shb, idb, epb]);
}

describe('Offline PCAP & PCAPNG Binary Dissector', () => {
  it('parses .pcap captures extracting DNS queries, TLS SNI, HTTP Basic auth anomalies, and flows', () => {
    const dnsFrame = buildEthIpv4Packet(
      '10.0.0.2',
      '8.8.8.8',
      17,
      buildUdpSegment(51500, 53, buildDnsQueryPayload('api.example.org'))
    );
    const synFrame = buildEthIpv4Packet('10.0.0.2', '93.184.216.34', 6, buildTcpSegment(51501, 80, 0x02, Buffer.alloc(0)));
    const httpFrame = buildEthIpv4Packet(
      '10.0.0.2',
      '93.184.216.34',
      6,
      buildTcpSegment(
        51501,
        80,
        0x18,
        Buffer.from('GET /admin HTTP/1.1\r\nHost: portal.example.org\r\nAuthorization: Basic dXNlcjpwYXNz\r\n\r\n')
      )
    );
    const tlsFrame = buildEthIpv4Packet(
      '10.0.0.2',
      '1.1.1.1',
      6,
      buildTcpSegment(51502, 443, 0x18, buildTlsClientHelloWithSni('secure.example.net'))
    );

    const pcapBuf = buildPcapFile([
      { sec: 1700000000, usec: 1000, data: dnsFrame },
      { sec: 1700000001, usec: 2000, data: synFrame },
      { sec: 1700000001, usec: 500000, data: httpFrame },
      { sec: 1700000002, usec: 250000, data: tlsFrame },
    ]);

    const parsed = parsePcapBuffer(pcapBuf);
    assert.equal(parsed.format, 'pcap');
    assert.equal(parsed.summary.packetCount, 4);
    assert.ok(parsed.summary.durationSec >= 2);
    assert.ok(parsed.summary.dnsQueries.some((q) => q.query === 'api.example.org'));
    assert.ok(parsed.summary.tlsSniHosts.some((s) => s.serverName === 'secure.example.net'));
    assert.ok(parsed.summary.httpRequests.some((h) => h.method === 'GET' && h.host === 'portal.example.org'));
    assert.ok(parsed.summary.anomalies.some((a) => /Cleartext HTTP Credential Indicator/i.test(a.type)));
  });

  it('parses .pcapng section and enhanced packet blocks cleanly', () => {
    const frame = buildEthIpv4Packet(
      '192.168.50.10',
      '93.184.216.34',
      6,
      buildTcpSegment(40000, 443, 0x18, buildTlsClientHelloWithSni('ng.example.org'))
    );
    const ngBuf = buildPcapNgFile(frame);
    const parsed = parsePcapBuffer(ngBuf);
    assert.equal(parsed.format, 'pcapng');
    assert.equal(parsed.summary.packetCount, 1);
    assert.equal(parsed.packets[0].srcIp, '192.168.50.10');
    assert.equal(parsed.packets[0].tlsSni, 'ng.example.org');
  });

  it('rejects malformed non-capture buffers', () => {
    assert.throws(() => parsePcapBuffer(Buffer.from('NOT_A_PCAP_BUFFER_CONTENT')), /Unsupported capture magic header/i);
  });
});
