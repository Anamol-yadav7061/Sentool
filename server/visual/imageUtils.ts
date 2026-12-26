import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { Jimp } from 'jimp';
import { DATA_ROOT, resolveInsideDir } from '../security.ts';
import type { EnhancementOptions, EnhancementPreset, PixelRegion, RegionColorSwatch } from '../../src/types/visual.ts';

export const VISUAL_DIR = path.resolve(DATA_ROOT, 'visual');
export const TESSDATA_DIR = path.resolve(DATA_ROOT, 'tessdata');

export function ensureVisualDirs(): void {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  fs.mkdirSync(VISUAL_DIR, { recursive: true });
  fs.mkdirSync(TESSDATA_DIR, { recursive: true });
}

export function resolveVisualFile(fileName: string): string {
  ensureVisualDirs();
  return resolveInsideDir(VISUAL_DIR, fileName);
}

export function detectMagicFormat(buf: Buffer): {
  format: string;
  magicHex: string;
  mimeGuess: string;
} {
  const magicHex = buf.subarray(0, 12).toString('hex').toUpperCase();
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { format: 'jpeg', magicHex, mimeGuess: 'image/jpeg' };
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { format: 'png', magicHex, mimeGuess: 'image/png' };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { format: 'webp', magicHex, mimeGuess: 'image/webp' };
  }
  if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) {
    return { format: 'bmp', magicHex, mimeGuess: 'image/bmp' };
  }
  if (
    buf.length >= 4 &&
    ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
      (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a))
  ) {
    return { format: 'tiff', magicHex, mimeGuess: 'image/tiff' };
  }
  if (buf.length >= 6 && buf.subarray(0, 3).toString('ascii') === 'GIF') {
    return { format: 'gif', magicHex, mimeGuess: 'image/gif' };
  }
  const headText = buf.subarray(0, 256).toString('utf8').trimStart();
  if (headText.startsWith('<svg') || (headText.startsWith('<?xml') && headText.includes('<svg'))) {
    return { format: 'svg', magicHex, mimeGuess: 'image/svg+xml' };
  }
  return { format: 'unknown', magicHex, mimeGuess: 'application/octet-stream' };
}

/**
 * Decodes JPG, JPEG, PNG, WEBP, BMP, TIFF, GIF, SVG into a normalized PNG buffer + dimensions.
 */
export async function normalizeToPng(inputBuffer: Buffer): Promise<{
  pngBuffer: Buffer;
  width: number;
  height: number;
  channels: number;
  sharpFormat: string;
  hasAlpha: boolean;
}> {
  try {
    const img = sharp(inputBuffer, { failOn: 'none' }).rotate();
    const meta = await img.metadata();
    const { data, info } = await img.png().toBuffer({ resolveWithObject: true });
    return {
      pngBuffer: data,
      width: info.width,
      height: info.height,
      channels: meta.channels ?? info.channels,
      sharpFormat: meta.format ?? 'unknown',
      hasAlpha: Boolean(meta.hasAlpha),
    };
  } catch {
    // Fallback to Jimp for BMP / uncommon TIFF subformats
    const jimpImg = await Jimp.fromBuffer(inputBuffer);
    const pngBuffer = await jimpImg.getBuffer('image/png');
    const info = await sharp(pngBuffer).metadata();
    return {
      pngBuffer,
      width: jimpImg.width,
      height: jimpImg.height,
      channels: info.channels ?? 4,
      sharpFormat: detectMagicFormat(inputBuffer).format,
      hasAlpha: Boolean(info.hasAlpha),
    };
  }
}

export async function computeDHash(pngBuffer: Buffer): Promise<string> {
  const { data } = await sharp(pngBuffer)
    .grayscale()
    .resize(9, 8, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = data[y * 9 + x];
      const right = data[y * 9 + x + 1];
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

export async function computePHash(pngBuffer: Buffer): Promise<string> {
  // 32x32 grayscale -> 8x8 low-frequency DCT coefficients
  const size = 32;
  const { data } = await sharp(pngBuffer)
    .grayscale()
    .resize(size, size, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const dctVals: number[] = [];
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      let sum = 0;
      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          sum +=
            data[x * size + y] *
            Math.cos(((2 * x + 1) * u * Math.PI) / (2 * size)) *
            Math.cos(((2 * y + 1) * v * Math.PI) / (2 * size));
        }
      }
      dctVals.push(sum);
    }
  }

  // Exclude DC term dctVals[0] when computing median
  const ac = dctVals.slice(1);
  const sorted = [...ac].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];

  let bits = 0n;
  for (let i = 0; i < 64; i++) {
    bits = (bits << 1n) | (dctVals[i] > median ? 1n : 0n);
  }
  return bits.toString(16).padStart(16, '0');
}

export function hammingDistanceHex(hexA: string, hexB: string): number {
  if (!hexA || !hexB) return 64;
  let xor = BigInt(`0x${hexA}`) ^ BigInt(`0x${hexB}`);
  let dist = 0;
  while (xor > 0n) {
    dist += Number(xor & 1n);
    xor >>= 1n;
  }
  return dist;
}

export function resolvePresetOptions(
  preset: EnhancementPreset,
  overrides?: Partial<EnhancementOptions>
): EnhancementOptions {
  const base: EnhancementOptions = {
    preset,
    brightness: 1.0,
    contrast: 1.0,
    gamma: 1.0,
    sharpen: false,
    grayscale: false,
    adaptiveThreshold: false,
    denoise: false,
    upscale: 1,
    rotateDeg: 0,
    perspectiveSkewX: 0,
    perspectiveSkewY: 0,
  };

  if (preset === 'enhanced') {
    base.contrast = 1.35;
    base.sharpen = true;
    base.denoise = true;
    base.upscale = 2;
  } else if (preset === 'grayscale') {
    base.grayscale = true;
    base.contrast = 1.15;
  } else if (preset === 'high-contrast') {
    base.grayscale = true;
    base.contrast = 1.6;
    base.adaptiveThreshold = true;
    base.sharpen = true;
    base.upscale = 2;
  } else if (preset === 'low-light') {
    base.brightness = 1.45;
    base.gamma = 1.6;
    base.contrast = 1.3;
    base.denoise = true;
    base.sharpen = true;
  } else if (preset === 'small-text') {
    base.upscale = 2;
    base.sharpen = true;
    base.contrast = 1.25;
  }

  if (!overrides) return base;
  return {
    ...base,
    ...overrides,
    preset,
    brightness: clamp(Number(overrides.brightness ?? base.brightness), 0.4, 2.5),
    contrast: clamp(Number(overrides.contrast ?? base.contrast), 0.4, 3.0),
    gamma: clamp(Number(overrides.gamma ?? base.gamma), 1.0, 3.0),
    upscale: [1, 2, 3].includes(Number(overrides.upscale ?? base.upscale))
      ? Number(overrides.upscale ?? base.upscale)
      : base.upscale,
    rotateDeg: clamp(Number(overrides.rotateDeg ?? base.rotateDeg), -180, 180),
    perspectiveSkewX: clamp(Number(overrides.perspectiveSkewX ?? base.perspectiveSkewX), -0.25, 0.25),
    perspectiveSkewY: clamp(Number(overrides.perspectiveSkewY ?? base.perspectiveSkewY), -0.25, 0.25),
  };
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function applyAdaptiveThreshold(gray: Buffer, width: number, height: number): Buffer {
  // Fast integral-image adaptive mean thresholding (window 17x17, offset C=8)
  const integral = new Int32Array((width + 1) * (height + 1));
  const stride = width + 1;
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += gray[y * width + x];
      integral[(y + 1) * stride + (x + 1)] = integral[y * stride + (x + 1)] + rowSum;
    }
  }

  const out = Buffer.allocUnsafe(width * height);
  const r = 8;
  const C = 9;
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height - 1, y + r);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width - 1, x + r);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[(y1 + 1) * stride + (x1 + 1)] -
        integral[y0 * stride + (x1 + 1)] -
        integral[(y1 + 1) * stride + x0] +
        integral[y0 * stride + x0];
      const mean = sum / area;
      out[y * width + x] = gray[y * width + x] > mean - C ? 255 : 0;
    }
  }
  return out;
}

function applyPerspectiveSkewRgba(
  rgba: Buffer,
  width: number,
  height: number,
  skewX: number,
  skewY: number
): Buffer {
  const out = Buffer.alloc(width * height * 4, 255);
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y++) {
    const ny = (y - cy) / Math.max(1, height);
    for (let x = 0; x < width; x++) {
      const nx = (x - cx) / Math.max(1, width);
      const sx = Math.round(x + skewX * ny * width * (1 + Math.abs(nx) * 0.2));
      const sy = Math.round(y + skewY * nx * height * (1 + Math.abs(ny) * 0.2));
      if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
        const srcIdx = (sy * width + sx) * 4;
        const dstIdx = (y * width + x) * 4;
        out[dstIdx] = rgba[srcIdx];
        out[dstIdx + 1] = rgba[srcIdx + 1];
        out[dstIdx + 2] = rgba[srcIdx + 2];
        out[dstIdx + 3] = rgba[srcIdx + 3];
      }
    }
  }
  return out;
}

export async function applyImageEnhancement(
  pngBuffer: Buffer,
  options: EnhancementOptions
): Promise<{ buffer: Buffer; width: number; height: number; scaleFactor: number }> {
  const meta = await sharp(pngBuffer).metadata();
  const baseWidth = meta.width ?? 1;
  const baseHeight = meta.height ?? 1;

  if (
    options.preset === 'original' &&
    options.brightness === 1 &&
    options.contrast === 1 &&
    options.gamma === 1 &&
    !options.sharpen &&
    !options.grayscale &&
    !options.adaptiveThreshold &&
    !options.denoise &&
    options.upscale === 1 &&
    options.rotateDeg === 0 &&
    options.perspectiveSkewX === 0 &&
    options.perspectiveSkewY === 0
  ) {
    return { buffer: pngBuffer, width: baseWidth, height: baseHeight, scaleFactor: 1 };
  }

  let pipeline = sharp(pngBuffer);

  if (options.rotateDeg !== 0) {
    pipeline = pipeline.rotate(options.rotateDeg, { background: { r: 255, g: 255, b: 255, alpha: 1 } });
  }

  // Cap upscaled longest dimension at 4200px to keep memory bounded
  let scale = options.upscale;
  const maxDim = Math.max(baseWidth, baseHeight);
  if (maxDim * scale > 4200) {
    scale = Math.max(1, Math.floor(4200 / maxDim));
  }
  if (scale > 1) {
    pipeline = pipeline.resize({
      width: Math.round(baseWidth * scale),
      kernel: 'lanczos3',
    });
  }

  if (options.denoise) {
    pipeline = pipeline.median(3);
  }
  if (options.grayscale || options.adaptiveThreshold) {
    pipeline = pipeline.grayscale();
  }
  if (options.brightness !== 1) {
    pipeline = pipeline.modulate({ brightness: options.brightness });
  }
  if (options.gamma > 1) {
    pipeline = pipeline.gamma(options.gamma);
  }
  if (options.contrast !== 1) {
    pipeline = pipeline.linear(options.contrast, -(128 * options.contrast) + 128);
  }
  if (options.sharpen) {
    pipeline = pipeline.sharpen({ sigma: 1.1 });
  }

  let currentBuf = await pipeline.png().toBuffer();

  if (options.perspectiveSkewX !== 0 || options.perspectiveSkewY !== 0) {
    const { data, info } = await sharp(currentBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const warped = applyPerspectiveSkewRgba(
      data,
      info.width,
      info.height,
      options.perspectiveSkewX,
      options.perspectiveSkewY
    );
    currentBuf = await sharp(warped, {
      raw: { width: info.width, height: info.height, channels: 4 },
    })
      .png()
      .toBuffer();
  }

  if (options.adaptiveThreshold) {
    const { data, info } = await sharp(currentBuf).grayscale().raw().toBuffer({ resolveWithObject: true });
    const bin = applyAdaptiveThreshold(data, info.width, info.height);
    currentBuf = await sharp(bin, {
      raw: { width: info.width, height: info.height, channels: 1 },
    })
      .png()
      .toBuffer();
  }

  const finalMeta = await sharp(currentBuf).metadata();
  return {
    buffer: currentBuf,
    width: finalMeta.width ?? baseWidth,
    height: finalMeta.height ?? baseHeight,
    scaleFactor: scale,
  };
}

export async function extractRegionAndColors(
  pngBuffer: Buffer,
  region: PixelRegion
): Promise<{
  cropBuffer: Buffer;
  cropDataUrl: string;
  meanLuminance: number;
  dominantColors: RegionColorSwatch[];
  clampedRegion: PixelRegion;
}> {
  const meta = await sharp(pngBuffer).metadata();
  const imgW = meta.width ?? 1;
  const imgH = meta.height ?? 1;

  const left = Math.max(0, Math.min(imgW - 1, Math.round(region.x)));
  const top = Math.max(0, Math.min(imgH - 1, Math.round(region.y)));
  const width = Math.max(1, Math.min(imgW - left, Math.round(region.width)));
  const height = Math.max(1, Math.min(imgH - top, Math.round(region.height)));

  const cropBuffer = await sharp(pngBuffer).extract({ left, top, width, height }).png().toBuffer();

  // Sample down to max 96x96 for fast color quantization & luminance calculation
  const { data, info } = await sharp(cropBuffer)
    .resize(96, 96, { fit: 'inside' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();
  let lumSum = 0;
  const totalPixels = Math.max(1, info.width * info.height);

  for (let i = 0; i < data.length; i += 3) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    lumSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const qr = Math.round(r / 32) * 32;
    const qg = Math.round(g / 32) * 32;
    const qb = Math.round(b / 32) * 32;
    const key = `${qr},${qg},${qb}`;
    const prev = buckets.get(key);
    if (prev) {
      prev.r += r;
      prev.g += g;
      prev.b += b;
      prev.count += 1;
    } else {
      buckets.set(key, { r, g, b, count: 1 });
    }
  }

  const dominantColors: RegionColorSwatch[] = Array.from(buckets.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
    .map((b) => {
      const ar = Math.round(b.r / b.count);
      const ag = Math.round(b.g / b.count);
      const ab = Math.round(b.b / b.count);
      const hex = `#${[ar, ag, ab].map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
      return {
        hex,
        rgb: `rgb(${ar}, ${ag}, ${ab})`,
        percentage: Math.round((b.count / totalPixels) * 1000) / 10,
      };
    });

  return {
    cropBuffer,
    cropDataUrl: `data:image/png;base64,${cropBuffer.toString('base64')}`,
    meanLuminance: Math.round((lumSum / totalPixels) * 10) / 10,
    dominantColors,
    clampedRegion: { x: left, y: top, width, height },
  };
}
