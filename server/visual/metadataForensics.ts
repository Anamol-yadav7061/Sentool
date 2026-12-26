import exifr from 'exifr';
import sharp from 'sharp';
import {
  computeDHash,
  detectMagicFormat,
  hammingDistanceHex,
  normalizeToPng,
} from './imageUtils.ts';
import type {
  ImageForensicsResult,
  ImageMetadataResult,
  MetadataFieldStatus,
} from '../../src/types/visual.ts';

function formatAspectRatio(w: number, h: number): string {
  if (!w || !h) return '0:0';
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(w, h);
  const rw = Math.round(w / d);
  const rh = Math.round(h / d);
  if (rw > 40 || rh > 40) {
    return `${(w / h).toFixed(2)}:1`;
  }
  return `${rw}:${rh}`;
}

function safeVal(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export async function extractImageMetadata(params: {
  rawBuffer: Buffer;
  pngBuffer: Buffer;
  fileName: string;
  mimeType: string;
  extension: string;
  width: number;
  height: number;
  channels: number;
  hasAlpha: boolean;
}): Promise<ImageMetadataResult> {
  const { rawBuffer, fileName, mimeType, extension, width, height, channels, hasAlpha } = params;
  const magic = detectMagicFormat(rawBuffer);
  const sharpMeta = await sharp(rawBuffer, { failOn: 'none' }).metadata().catch(() => null);

  let parsed: Record<string, unknown> = {};
  let iptcData: Record<string, unknown> = {};
  let xmpData: Record<string, unknown> = {};
  let iccData: Record<string, unknown> = {};
  let gpsParsed: { latitude?: number; longitude?: number; altitude?: number } | null = null;
  let thumbBuffer: Uint8Array | null = null;
  const warnings: string[] = [];
  const inconsistencies: string[] = [];

  try {
    parsed =
      (await exifr.parse(rawBuffer, {
        tiff: true,
        exif: true,
        gps: true,
        iptc: true,
        xmp: true,
        icc: true,
        jfif: true,
        mergeOutput: false,
      })) ?? {};
  } catch (err) {
    warnings.push(`Metadata parser warning: ${err instanceof Error ? err.message : 'Unable to parse some segments.'}`);
  }

  try {
    gpsParsed = (await exifr.gps(rawBuffer)) ?? null;
  } catch {
    gpsParsed = null;
  }

  try {
    thumbBuffer = (await exifr.thumbnail(rawBuffer)) ?? null;
  } catch {
    thumbBuffer = null;
  }

  const ifd0 = (parsed.ifd0 as Record<string, unknown> | undefined) ?? {};
  const exifBlock = (parsed.exif as Record<string, unknown> | undefined) ?? {};
  iptcData = (parsed.iptc as Record<string, unknown> | undefined) ?? {};
  xmpData = (parsed.xmp as Record<string, unknown> | undefined) ?? {};
  iccData = (parsed.icc as Record<string, unknown> | undefined) ?? {};

  const exifSummary: Record<string, string | number | null> = {
    Make: safeVal(ifd0.Make),
    Model: safeVal(ifd0.Model),
    LensModel: safeVal(exifBlock.LensModel ?? exifBlock.LensInfo),
    ExposureTime: exifBlock.ExposureTime ? `${exifBlock.ExposureTime}s` : null,
    FNumber: exifBlock.FNumber ? `f/${exifBlock.FNumber}` : null,
    ISO: typeof exifBlock.ISO === 'number' ? exifBlock.ISO : null,
    FocalLength: exifBlock.FocalLength ? `${exifBlock.FocalLength}mm` : null,
    Orientation: safeVal(ifd0.Orientation),
    Software: safeVal(ifd0.Software),
    DateTimeOriginal: safeVal(exifBlock.DateTimeOriginal),
    CreateDate: safeVal(exifBlock.CreateDate),
    ModifyDate: safeVal(ifd0.ModifyDate),
    Copyright: safeVal(ifd0.Copyright),
    Artist: safeVal(ifd0.Artist),
  };

  // Detect inconsistencies
  if (magic.format !== 'unknown' && extension && magic.format !== extension && !(magic.format === 'jpeg' && extension === 'jpg') && !(magic.format === 'tiff' && extension === 'tif')) {
    inconsistencies.push(
      `File extension ".${extension}" does not match binary header signature "${magic.format}".`
    );
  }

  const exifW = typeof exifBlock.ExifImageWidth === 'number' ? exifBlock.ExifImageWidth : null;
  const exifH = typeof exifBlock.ExifImageHeight === 'number' ? exifBlock.ExifImageHeight : null;
  if (exifW && exifH && (exifW !== width || exifH !== height)) {
    inconsistencies.push(
      `Pixel dimensions (${width}×${height}) differ from EXIF ExifImageWidth/Height (${exifW}×${exifH}).`
    );
  }

  if (exifSummary.Software) {
    warnings.push(`Software tag present ("${exifSummary.Software}") — image may have been exported or re-saved.`);
  }

  let thumbDataUrl: string | null = null;
  let thumbW: number | null = null;
  let thumbH: number | null = null;
  if (thumbBuffer && thumbBuffer.byteLength > 0) {
    try {
      const tNorm = await normalizeToPng(Buffer.from(thumbBuffer));
      thumbDataUrl = `data:image/png;base64,${tNorm.pngBuffer.toString('base64')}`;
      thumbW = tNorm.width;
      thumbH = tNorm.height;
    } catch {
      warnings.push('Embedded EXIF thumbnail segment present but could not be decoded.');
    }
  }

  const iptcClean: Record<string, string> = {};
  for (const [k, v] of Object.entries(iptcData)) {
    const s = safeVal(v);
    if (s) iptcClean[k] = s;
  }

  const xmpClean: Record<string, string> = {};
  for (const [k, v] of Object.entries(xmpData)) {
    const s = safeVal(v);
    if (s && s.length < 400) xmpClean[k] = s;
  }

  const iccDesc = safeVal(iccData.ProfileDescription ?? iccData.Description);
  const iccColorSpace = safeVal(iccData.ColorSpaceData ?? sharpMeta?.space);

  const hasGps =
    Boolean(gpsParsed && typeof gpsParsed.latitude === 'number' && typeof gpsParsed.longitude === 'number');

  const fields: MetadataFieldStatus[] = [
    { key: 'fileName', label: 'File Name', group: 'basic', value: fileName, status: 'present' },
    { key: 'dimensions', label: 'Dimensions', group: 'basic', value: `${width} × ${height}`, status: 'present' },
    { key: 'format', label: 'Detected Format', group: 'basic', value: magic.format.toUpperCase(), status: magic.format === 'unknown' ? 'invalid' : 'present' },
    { key: 'colorSpace', label: 'Color Mode', group: 'basic', value: sharpMeta?.space ?? 'srgb', status: 'present' },
    { key: 'make', label: 'Camera Make', group: 'exif', value: exifSummary.Make ? String(exifSummary.Make) : null, status: exifSummary.Make ? 'present' : 'missing' },
    { key: 'model', label: 'Camera Model', group: 'exif', value: exifSummary.Model ? String(exifSummary.Model) : null, status: exifSummary.Model ? 'present' : 'missing' },
    { key: 'lens', label: 'Lens Model', group: 'exif', value: exifSummary.LensModel ? String(exifSummary.LensModel) : null, status: exifSummary.LensModel ? 'present' : 'missing' },
    { key: 'exposure', label: 'Exposure Time', group: 'exif', value: exifSummary.ExposureTime ? String(exifSummary.ExposureTime) : null, status: exifSummary.ExposureTime ? 'present' : 'missing' },
    { key: 'iso', label: 'ISO', group: 'exif', value: exifSummary.ISO !== null ? String(exifSummary.ISO) : null, status: exifSummary.ISO !== null ? 'present' : 'missing' },
    { key: 'software', label: 'Software', group: 'exif', value: exifSummary.Software ? String(exifSummary.Software) : null, status: exifSummary.Software ? 'present' : 'missing' },
    { key: 'dateOriginal', label: 'DateTime Original', group: 'exif', value: exifSummary.DateTimeOriginal ? String(exifSummary.DateTimeOriginal) : null, status: exifSummary.DateTimeOriginal ? 'present' : 'missing' },
    { key: 'copyright', label: 'Copyright', group: 'exif', value: exifSummary.Copyright ? String(exifSummary.Copyright) : null, status: exifSummary.Copyright ? 'present' : 'missing' },
    { key: 'author', label: 'Author / Artist', group: 'exif', value: exifSummary.Artist ? String(exifSummary.Artist) : null, status: exifSummary.Artist ? 'present' : 'missing' },
    { key: 'icc', label: 'ICC Profile', group: 'icc', value: iccDesc || iccColorSpace, status: iccDesc || iccColorSpace ? 'present' : 'missing' },
    {
      key: 'gps',
      label: 'GPS Coordinates',
      group: 'gps',
      value: hasGps ? `${gpsParsed!.latitude!.toFixed(6)}, ${gpsParsed!.longitude!.toFixed(6)}` : null,
      status: hasGps ? 'present' : 'missing',
      sensitive: true,
    },
  ];

  const bitDepth =
    sharpMeta?.depth === 'uchar'
      ? 8
      : sharpMeta?.depth === 'ushort'
        ? 16
        : sharpMeta?.depth === 'float'
          ? 32
          : null;

  return {
    basic: {
      fileName,
      fileSizeBytes: rawBuffer.byteLength,
      mimeType,
      extension,
      detectedFormat: magic.format,
      width,
      height,
      aspectRatio: formatAspectRatio(width, height),
      colorMode: sharpMeta?.space ?? 'srgb',
      bitDepth,
      channels,
      compression: sharpMeta?.compression ?? null,
      hasAlpha,
    },
    exif: exifSummary,
    iptc: iptcClean,
    xmp: xmpClean,
    icc: {
      present: Object.keys(iccData).length > 0 || Boolean(sharpMeta?.icc),
      description: iccDesc,
      colorSpace: iccColorSpace,
    },
    gps: {
      present: hasGps,
      latitude: hasGps ? gpsParsed!.latitude! : null,
      longitude: hasGps ? gpsParsed!.longitude! : null,
      altitude: typeof gpsParsed?.altitude === 'number' ? gpsParsed.altitude : null,
    },
    embeddedThumbnail: {
      present: Boolean(thumbDataUrl),
      dataUrl: thumbDataUrl,
      width: thumbW,
      height: thumbH,
    },
    fields,
    inconsistencies,
    warnings,
  };
}

export async function runImageForensics(params: {
  rawBuffer: Buffer;
  pngBuffer: Buffer;
  extension: string;
  sha256: string;
  sha512: string;
  dhash: string;
  phash: string;
  metadata: ImageMetadataResult;
  otherImages: { id: string; fileName: string; dhash: string }[];
}): Promise<ImageForensicsResult> {
  const { rawBuffer, pngBuffer, extension, sha256, sha512, dhash, phash, metadata, otherImages } = params;
  const magic = detectMagicFormat(rawBuffer);
  const sharpMeta = await sharp(rawBuffer, { failOn: 'none' }).metadata().catch(() => null);

  const extNorm = extension.toLowerCase();
  const expectedExtensionMatch =
    magic.format === extNorm ||
    (magic.format === 'jpeg' && (extNorm === 'jpg' || extNorm === 'jpeg')) ||
    (magic.format === 'tiff' && (extNorm === 'tif' || extNorm === 'tiff'));

  const totalPixels = Math.max(1, metadata.basic.width * metadata.basic.height);
  const bytesPerPixel = Math.round((rawBuffer.byteLength / totalPixels) * 1000) / 1000;

  // Experimental Error Level Analysis (ELA): recompress at JPEG Q=90 and amplify difference
  let elaResult: ImageForensicsResult['ela'] = null;
  try {
    const origRaw = await sharp(pngBuffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const recompressedJpg = await sharp(pngBuffer).jpeg({ quality: 90 }).toBuffer();
    const recompRaw = await sharp(recompressedJpg).removeAlpha().raw().toBuffer({ resolveWithObject: true });

    const len = Math.min(origRaw.data.length, recompRaw.data.length);
    const elaPixels = Buffer.allocUnsafe(len);
    let diffSum = 0;
    let maxDiff = 0;
    let highCount = 0;
    const pixelCount = Math.max(1, Math.floor(len / 3));

    for (let i = 0; i < len; i += 3) {
      const dr = Math.abs(origRaw.data[i] - recompRaw.data[i]);
      const dg = Math.abs(origRaw.data[i + 1] - recompRaw.data[i + 1]);
      const db = Math.abs(origRaw.data[i + 2] - recompRaw.data[i + 2]);
      const m = Math.max(dr, dg, db);
      diffSum += (dr + dg + db) / 3;
      if (m > maxDiff) maxDiff = m;
      if (m > 22) highCount += 1;

      elaPixels[i] = Math.min(255, dr * 12);
      elaPixels[i + 1] = Math.min(255, dg * 12);
      elaPixels[i + 2] = Math.min(255, db * 12);
    }

    const elaPng = await sharp(elaPixels, {
      raw: { width: origRaw.info.width, height: origRaw.info.height, channels: 3 },
    })
      .resize(720, 720, { fit: 'inside' })
      .png()
      .toBuffer();

    elaResult = {
      dataUrl: `data:image/png;base64,${elaPng.toString('base64')}`,
      qualityTested: 90,
      meanResidual: Math.round((diffSum / pixelCount) * 100) / 100,
      maxResidual: maxDiff,
      highVariancePct: Math.round((highCount / pixelCount) * 1000) / 10,
      disclaimer:
        'Experimental diagnostic only: ELA highlights JPEG recompression residual variance and does NOT definitively prove image manipulation or authenticity.',
    };
  } catch {
    elaResult = null;
  }

  // Embedded thumbnail vs main image perceptual comparison
  let thumbnailComparison: ImageForensicsResult['thumbnailComparison'] = {
    hasEmbeddedThumbnail: false,
    thumbnailDhash: null,
    similarityPct: null,
    note: 'No embedded EXIF thumbnail found in this file.',
  };
  if (metadata.embeddedThumbnail.present && metadata.embeddedThumbnail.dataUrl) {
    try {
      const b64 = metadata.embeddedThumbnail.dataUrl.split(',')[1];
      const tBuf = Buffer.from(b64, 'base64');
      const thumbDhash = await computeDHash(tBuf);
      const dist = hammingDistanceHex(dhash, thumbDhash);
      const simPct = Math.round(((64 - dist) / 64) * 1000) / 10;
      thumbnailComparison = {
        hasEmbeddedThumbnail: true,
        thumbnailDhash: thumbDhash,
        similarityPct: simPct,
        note:
          simPct >= 80
            ? 'Embedded EXIF thumbnail visually matches the primary image.'
            : 'Embedded EXIF thumbnail differs noticeably from the primary image (could reflect cropping, rotation, or editing).',
      };
    } catch {
      // ignore
    }
  }

  // Similar / duplicate detection across workspace images
  const similarImages = otherImages
    .map((other) => {
      const dist = hammingDistanceHex(dhash, other.dhash);
      const simPct = Math.round(((64 - dist) / 64) * 1000) / 10;
      return {
        imageId: other.id,
        fileName: other.fileName,
        hammingDistance: dist,
        similarityPct: simPct,
        isDuplicate: dist <= 5,
      };
    })
    .filter((s) => s.similarityPct >= 65)
    .sort((a, b) => b.similarityPct - a.similarityPct);

  const checks: ImageForensicsResult['metadataConsistencyChecks'] = [
    {
      check: 'Magic-Byte Header vs File Extension',
      status: expectedExtensionMatch ? 'pass' : 'warning',
      detail: expectedExtensionMatch
        ? `Header signature (${magic.format.toUpperCase()}) matches extension ".${extension}".`
        : `Header signature (${magic.format.toUpperCase()}) does not match extension ".${extension}".`,
    },
    {
      check: 'EXIF Hardware Attribution',
      status: metadata.exif.Make || metadata.exif.Model ? 'pass' : 'info',
      detail:
        metadata.exif.Make || metadata.exif.Model
          ? `Camera metadata present (${metadata.exif.Make ?? ''} ${metadata.exif.Model ?? ''}).`
          : 'Camera Make/Model EXIF fields absent (common in screenshots, web-stripped exports, or generated graphics).',
    },
    {
      check: 'Editing Software Trace',
      status: metadata.exif.Software ? 'warning' : 'pass',
      detail: metadata.exif.Software
        ? `Software tag reports "${metadata.exif.Software}".`
        : 'No editing software tag detected in IFD0.',
    },
  ];

  for (const inc of metadata.inconsistencies) {
    checks.push({ check: 'Metadata Cross-Check', status: 'warning', detail: inc });
  }

  return {
    sha256,
    sha512,
    dhash,
    phash,
    magicBytesHex: magic.magicHex,
    signatureMatch: magic.format !== 'unknown',
    detectedFormat: magic.format,
    expectedExtensionMatch,
    compressionIndicators: {
      format: magic.format,
      bytesPerPixel,
      isProgressive: sharpMeta?.isProgressive ?? null,
      chromaSubsampling: sharpMeta?.chromaSubsampling ?? null,
      note:
        bytesPerPixel < 0.25
          ? 'Low bytes-per-pixel ratio suggests strong lossy compression or uniform graphic content.'
          : 'Moderate to high bytes-per-pixel density.',
    },
    ela: elaResult,
    thumbnailComparison,
    metadataConsistencyChecks: checks,
    similarImages,
    disclaimer:
      'Forensic indicators (ELA, hashes, metadata checks, and compression metrics) provide investigative signals only and never constitute standalone proof of authenticity or tampering.',
  };
}

export async function generateVisualDiffMap(pngA: Buffer, pngB: Buffer): Promise<{
  dataUrl: string;
  meanDifference: number;
  changedPixelPct: number;
  width: number;
  height: number;
}> {
  const metaA = await sharp(pngA).metadata();
  const w = Math.min(720, metaA.width ?? 512);
  const h = Math.min(720, metaA.height ?? 512);

  const rawA = await sharp(pngA).resize(w, h, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const rawB = await sharp(pngB).resize(w, h, { fit: 'fill' }).removeAlpha().raw().toBuffer();

  const out = Buffer.allocUnsafe(w * h * 3);
  let diffSum = 0;
  let changed = 0;
  const pixels = w * h;

  for (let i = 0; i < out.length; i += 3) {
    const dr = Math.abs(rawA[i] - rawB[i]);
    const dg = Math.abs(rawA[i + 1] - rawB[i + 1]);
    const db = Math.abs(rawA[i + 2] - rawB[i + 2]);
    const d = (dr + dg + db) / 3;
    diffSum += d;
    if (d > 12) changed += 1;

    // Highlight differences in sky/red heat scale over dimmed grayscale
    const base = Math.round((rawA[i] + rawA[i + 1] + rawA[i + 2]) / 9);
    out[i] = Math.min(255, base + dr * 3);
    out[i + 1] = Math.min(255, base + Math.round(dg * 1.4));
    out[i + 2] = Math.min(255, base + db * 2);
  }

  const diffPng = await sharp(out, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
  return {
    dataUrl: `data:image/png;base64,${diffPng.toString('base64')}`,
    meanDifference: Math.round((diffSum / pixels) * 100) / 100,
    changedPixelPct: Math.round((changed / pixels) * 1000) / 10,
    width: w,
    height: h,
  };
}
