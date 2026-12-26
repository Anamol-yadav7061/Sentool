import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { computeDHash, detectMagicFormat, normalizeToPng } from '../server/visual/imageUtils.ts';
import { checkFfmpegAvailable } from '../server/media/ffmpegEngine.ts';
import { getInstalledLanguages } from '../server/visual/ocrEngine.ts';

describe('Visual & Media Local Engine Capabilities', () => {
  it('normalizes image buffers, detects PNG magic headers, and computes 64-bit dHash', async () => {
    const samplePng = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 3,
        background: { r: 24, g: 120, b: 220 },
      },
    })
      .png()
      .toBuffer();

    const magic = detectMagicFormat(samplePng);
    assert.equal(magic.format, 'png');
    assert.equal(magic.mimeGuess, 'image/png');

    const normalized = await normalizeToPng(samplePng);
    assert.equal(normalized.width, 32);
    assert.equal(normalized.height, 32);

    const dhash = await computeDHash(normalized.pngBuffer);
    assert.match(dhash, /^[0-9a-f]{16}$/);
  });

  it('reports local OCR language packs and FFmpeg probe status accurately', async () => {
    const langs = getInstalledLanguages();
    assert.ok(Array.isArray(langs));

    const ff = await checkFfmpegAvailable();
    assert.equal(typeof ff.ffmpeg, 'boolean');
    assert.equal(typeof ff.ffprobe, 'boolean');
  });
});
