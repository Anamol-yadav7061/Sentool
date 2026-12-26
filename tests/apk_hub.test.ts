import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectApkFile, computeFileDigests } from '../server/apkdist/apkInspector.ts';

function buildSyntheticZip(
  entries: Array<{ name: string; content: Buffer }>,
  options?: { includeApkSigBlockV2?: boolean }
): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const data = entry.content;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); // local header signature
    lh.writeUInt16LE(20, 4); // version needed
    lh.writeUInt16LE(0, 6); // flags
    lh.writeUInt16LE(0, 8); // compression method: store
    lh.writeUInt32LE(0, 14); // crc32
    lh.writeUInt32LE(data.length, 18); // comp size
    lh.writeUInt32LE(data.length, 22); // uncomp size
    lh.writeUInt16LE(nameBuf.length, 26); // name len
    lh.writeUInt16LE(0, 28); // extra len

    const localChunk = Buffer.concat([lh, nameBuf, data]);
    localParts.push(localChunk);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); // central dir signature
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt32LE(0, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt32LE(offset, 42); // local header offset

    cdParts.push(Buffer.concat([cd, nameBuf]));
    offset += localChunk.length;
  }

  let sigBlock = Buffer.alloc(0);
  if (options?.includeApkSigBlockV2) {
    // Minimal 32-byte APK Signing Block ending with "APK Sig Block 42"
    sigBlock = Buffer.alloc(32);
    sigBlock.writeBigUInt64LE(BigInt(24), 0);
    sigBlock.writeBigUInt64LE(BigInt(24), 8);
    Buffer.from('APK Sig Block 42', 'ascii').copy(sigBlock, 16);
  }

  const cdOffset = offset + sigBlock.length;
  const cdBuf = Buffer.concat(cdParts);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, sigBlock, cdBuf, eocd]);
}

function withTempFile(name: string, data: Buffer, fn: (filePath: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentool-apk-test-'));
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, data);
  return fn(filePath).finally(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

test('APK Inspector: rejects invalid non-ZIP file', async () => {
  await withTempFile('fake.apk', Buffer.from('not a real apk file content at all'), async (filePath) => {
    const res = await inspectApkFile(filePath);
    assert.equal(res.validStructure, false);
    assert.equal(res.securityStatus, 'rejected');
    assert.ok(res.errors.length > 0);
    assert.match(res.disclaimer, /never guarantees/i);
  });
});

test('APK Inspector: rejects path traversal entry inside archive', async () => {
  const malicious = buildSyntheticZip([
    { name: 'AndroidManifest.xml', content: Buffer.from('com.example.evil') },
    { name: '../../etc/passwd', content: Buffer.from('root:x:0:0') },
  ]);
  await withTempFile('traversal.apk', malicious, async (filePath) => {
    const res = await inspectApkFile(filePath);
    assert.equal(res.validStructure, false);
    assert.equal(res.securityStatus, 'rejected');
    assert.ok(res.errors.some((e) => e.toLowerCase().includes('path traversal')));
  });
});

test('APK Inspector: warns when valid APK lacks signatures', async () => {
  const unsigned = buildSyntheticZip([
    { name: 'AndroidManifest.xml', content: Buffer.from('com.sentool.unsignedapp') },
    { name: 'classes.dex', content: Buffer.from('dex\n035\0') },
    { name: 'resources.arsc', content: Buffer.from('res') },
  ]);
  await withTempFile('unsigned.apk', unsigned, async (filePath) => {
    const res = await inspectApkFile(filePath);
    assert.equal(res.validStructure, true);
    assert.equal(res.hasAndroidManifest, true);
    assert.equal(res.hasClassesDex, true);
    assert.equal(res.hasResourcesArsc, true);
    assert.equal(res.signatureV1Present, false);
    assert.equal(res.signatureV2PlusPresent, false);
    assert.equal(res.securityStatus, 'warning');
    assert.ok(res.warnings.some((w) => w.toLowerCase().includes('unsigned')));
  });
});

test('APK Inspector: detects v1 + v2/v3 signatures, package hint, and accurate SHA-256/SHA-512', async () => {
  const validApk = buildSyntheticZip(
    [
      { name: 'AndroidManifest.xml', content: Buffer.from('com.sentool.demoapp') },
      { name: 'classes.dex', content: Buffer.from('dex\n035\0mock') },
      { name: 'resources.arsc', content: Buffer.from('arsc') },
      { name: 'META-INF/MANIFEST.MF', content: Buffer.from('Manifest-Version: 1.0\n') },
      { name: 'META-INF/CERT.SF', content: Buffer.from('Signature-Version: 1.0\n') },
      { name: 'META-INF/CERT.RSA', content: Buffer.from('DERCERT') },
    ],
    { includeApkSigBlockV2: true }
  );
  const expectedSha256 = crypto.createHash('sha256').update(validApk).digest('hex');
  const expectedSha512 = crypto.createHash('sha512').update(validApk).digest('hex');

  await withTempFile('demo-signed.apk', validApk, async (filePath) => {
    const digests = await computeFileDigests(filePath);
    assert.equal(digests.sha256, expectedSha256);
    assert.equal(digests.sha512, expectedSha512);
    assert.equal(digests.sizeBytes, validApk.length);

    const res = await inspectApkFile(filePath);
    assert.equal(res.validStructure, true);
    assert.equal(res.signatureV1Present, true);
    assert.equal(res.signatureV2PlusPresent, true);
    assert.equal(res.packageNameHint, 'com.sentool.demoapp');
    assert.equal(res.sha256, expectedSha256);
    assert.equal(res.securityStatus, 'checks-passed-unverified');
    assert.doesNotMatch(res.disclaimer, /100%\s*safe/i);
  });
});

test('APK Hub DB Schema & Auth: initializes isolated SQLite tables cleanly', async () => {
  const tempDbName = `apk-hub-test-${Date.now()}.db`;
  process.env.SENTOOL_DB_FILE = tempDbName;
  const { initDatabase, db } = await import('../server/db.ts');
  const { initApkDistSchema } = await import('../server/apkdist/schema.ts');
  const { DATA_ROOT } = await import('../server/security.ts');

  try {
    initDatabase();
    initApkDistSchema();

    const tables = (
      db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'apk_%'`).all() as Array<{
        name: string;
      }>
    ).map((r) => r.name);

    for (const expected of [
      'apk_users',
      'apk_sessions',
      'apk_apps',
      'apk_versions',
      'apk_screenshots',
      'apk_downloads',
      'apk_reports',
      'apk_chunk_uploads',
    ]) {
      assert.ok(tables.includes(expected), `Missing table ${expected}`);
    }
  } finally {
    try {
      db.close();
    } catch {
      // ignore
    }
    for (const suffix of ['', '-wal', '-shm']) {
      const p = path.join(DATA_ROOT, `${tempDbName}${suffix}`);
      if (fs.existsSync(p)) {
        try {
          fs.unlinkSync(p);
        } catch {
          // ignore
        }
      }
    }
  }
});
