import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeIp,
  analyzeSocialPublic,
} from '../server/osint/reconEngine.ts';
import { OSINT_ECOSYSTEM_CATALOG } from '../src/data/osintEcosystem.ts';

describe('SENTOOL Master OSINT & PWA Verification', () => {
  it('validates social public search rejects short/empty input', async () => {
    await assert.rejects(() => analyzeSocialPublic(''), /2–64 characters/i);
    await assert.rejects(() => analyzeSocialPublic('a'), /2–64 characters/i);
  });

  it('returns 9 platforms with verified API checks and official browser handoffs', async () => {
    const res = await analyzeSocialPublic('octocat');
    assert.equal(res.query, 'octocat');
    assert.equal(res.platforms.length, 9);

    const byName = new Map(res.platforms.map((p) => [p.platform, p]));
    assert.equal(byName.get('GitHub')?.mode, 'public-api-verified');
    assert.equal(byName.get('Reddit')?.mode, 'public-api-verified');

    for (const name of ['YouTube', 'X (Twitter)', 'Instagram', 'Facebook', 'LinkedIn', 'TikTok', 'Telegram (Public Channels)']) {
      const entry = byName.get(name);
      assert.ok(entry, `Missing platform handoff: ${name}`);
      assert.equal(entry.mode, 'browser-handoff');
      assert.equal(entry.status, 'handoff-only');
      assert.ok(entry.profileUrl.startsWith('https://'));
      assert.ok(entry.searchUrl.startsWith('https://'));
    }
  });

  it('skips outbound lookups for loopback/private IPv4 addresses', async () => {
    const res = await analyzeIp('127.0.0.1');
    assert.equal(res.ip, '127.0.0.1');
    assert.equal(res.scope, 'private-or-reserved');
    assert.ok(res.limitations.length > 0);
  });

  it('includes all 10 curated open-source OSINT ecosystem tools', () => {
    const ids = OSINT_ECOSYSTEM_CATALOG.map((t) => t.id);
    const expected = [
      'sherlock',
      'maigret',
      'spiderfoot',
      'recon-ng',
      'theharvester',
      'h8mail',
      'exiftool',
      'tesseract',
      'ffmpeg',
      'wireshark',
    ];
    for (const id of expected) {
      assert.ok(ids.includes(id), `Missing catalog entry: ${id}`);
    }
    for (const tool of OSINT_ECOSYSTEM_CATALOG) {
      assert.ok(tool.officialUrl.startsWith('https://'));
      assert.ok(tool.license.length > 0);
      assert.ok(tool.installCommand.length > 0);
      assert.ok(tool.securityNote.length > 0);
    }
  });

  it('has generated PWA icons and bilingual documentation files', () => {
    const requiredFiles = [
      'public/icon.svg',
      'public/pwa-192x192.png',
      'public/pwa-512x512.png',
      'public/pwa-maskable-512x512.png',
      'public/apple-touch-icon.png',
      'scripts/install-termux.sh',
      '.github/workflows/release-android-termux.yml',
      'README.md',
      'README_EN.md',
      'README_HI.md',
      'INSTALLATION.md',
      'INSTALLATION_EN.md',
      'INSTALLATION_HI.md',
      'USER_GUIDE.md',
      'USER_GUIDE_EN.md',
      'USER_GUIDE_HI.md',
      'API_GUIDE.md',
      'ARCHITECTURE.md',
      'PRIVACY.md',
    ];
    for (const rel of requiredFiles) {
      const full = path.resolve(rel);
      assert.ok(fs.existsSync(full), `Missing expected file: ${rel}`);
      assert.ok(fs.statSync(full).size > 0, `Empty expected file: ${rel}`);
    }
  });
});
