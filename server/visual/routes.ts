import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { appendCustodyEvent, db, logActivity, upsertLocalIndex } from '../db.ts';
import { safeFetch, sanitizeFilename } from '../security.ts';
import {
  applyImageEnhancement,
  computeDHash,
  computePHash,
  extractRegionAndColors,
  normalizeToPng,
  resolvePresetOptions,
  resolveVisualFile,
} from './imageUtils.ts';
import { ensureLocalTessdata, getInstalledLanguages, runLocalOcr } from './ocrEngine.ts';
import { detectVisualSymbols } from './symbolEngine.ts';
import {
  extractImageMetadata,
  generateVisualDiffMap,
  runImageForensics,
} from './metadataForensics.ts';
import {
  buildVisualReportHtml,
  buildVisualReportJson,
  buildVisualReportPdf,
  buildVisualReportTxt,
} from './reportExporter.ts';
import type {
  DetectedSymbol,
  EnhancementOptions,
  EnhancementPreset,
  ImageForensicsResult,
  ImageMetadataResult,
  OcrComparisonEntry,
  OcrResult,
  PixelRegion,
  VisualImageRecord,
  VisualSearchMatch,
} from '../../src/types/visual.ts';

interface VisualImageRow {
  id: string;
  file_name: string;
  stored_name: string;
  preview_name: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  width: number;
  height: number;
  sha256: string;
  sha512: string;
  dhash: string;
  phash: string;
  metadata_json: string | null;
  forensics_json: string | null;
  last_ocr_json: string | null;
  last_symbols_json: string | null;
  created_at: string;
}

function redactGpsInMetadata(meta: ImageMetadataResult | null): ImageMetadataResult | null {
  if (!meta) return null;
  return {
    ...meta,
    gps: {
      present: meta.gps.present,
      latitude: null,
      longitude: null,
      altitude: null,
    },
    fields: meta.fields.map((f) =>
      f.sensitive && f.value ? { ...f, value: '[Protected — click Reveal GPS]' } : f
    ),
  };
}

function mapVisualRow(row: VisualImageRow, includeGps = false): VisualImageRecord {
  const rawMeta = row.metadata_json ? (JSON.parse(row.metadata_json) as ImageMetadataResult) : null;
  return {
    id: row.id,
    fileName: row.file_name,
    storedName: row.stored_name,
    mimeType: row.mime_type,
    extension: row.extension,
    sizeBytes: row.size_bytes,
    width: row.width,
    height: row.height,
    sha256: row.sha256,
    sha512: row.sha512,
    dhash: row.dhash,
    phash: row.phash,
    previewUrl: `/api/visual/images/${encodeURIComponent(row.id)}/preview`,
    createdAt: row.created_at,
    metadata: includeGps ? rawMeta : redactGpsInMetadata(rawMeta),
    forensics: row.forensics_json ? (JSON.parse(row.forensics_json) as ImageForensicsResult) : null,
    lastOcr: row.last_ocr_json ? (JSON.parse(row.last_ocr_json) as OcrResult) : null,
    lastSymbols: row.last_symbols_json ? (JSON.parse(row.last_symbols_json) as DetectedSymbol[]) : [],
  };
}

function recordVisualAnalysis(
  imageId: string,
  analysisType: string,
  variant: string,
  summary: string,
  result: unknown
): void {
  db.prepare(
    `INSERT INTO visual_analyses (id, image_id, analysis_type, variant, summary, result_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `va-${crypto.randomUUID().slice(0, 8)}`,
    imageId,
    analysisType,
    variant,
    summary,
    JSON.stringify(result),
    new Date().toISOString()
  );
}

function createVisualTaskRecord(toolId: string, toolName: string, title: string, input: Record<string, string>) {
  const taskId = `tsk-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO tasks (id, tool_id, tool_name, title, status, progress, mode, input_json, output_json, error_message, created_at, started_at, completed_at)
     VALUES (?, ?, ?, ?, 'running', 25, 'local-ocr', ?, NULL, NULL, ?, ?, NULL)`
  ).run(taskId, toolId, toolName, title, JSON.stringify(input), now, now);
  return taskId;
}

function finishVisualTaskRecord(taskId: string, output: unknown, errorMessage?: string): void {
  const now = new Date().toISOString();
  if (errorMessage) {
    db.prepare(
      `UPDATE tasks SET status = 'failed', progress = 100, error_message = ?, completed_at = ? WHERE id = ?`
    ).run(errorMessage, now, taskId);
  } else {
    db.prepare(
      `UPDATE tasks SET status = 'completed', progress = 100, output_json = ?, completed_at = ? WHERE id = ?`
    ).run(JSON.stringify(output), now, taskId);
  }
}

export function createVisualRouter(): Router {
  const router = Router();

  // Ensure local English & Hindi traineddata files are ready in data/tessdata/
  ensureLocalTessdata();

  router.get('/status', (_req: Request, res: Response) => {
    const languages = getInstalledLanguages();
    res.json({
      engine: 'SENTOOL Visual Intelligence Engine',
      ocrEngine: 'Tesseract OCR (tesseract.js v7 local WASM)',
      installedLanguages: languages,
      supportedFormats: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tiff', 'gif', 'svg'],
      libraries: {
        tesseract: true,
        sharp: true,
        jimp: true,
        exifr: true,
        zxing: true,
        jsqr: true,
        jspdf: true,
      },
    });
  });

  router.get('/images', (_req: Request, res: Response) => {
    const rows = db
      .prepare(`SELECT * FROM visual_images ORDER BY created_at DESC LIMIT 50`)
      .all() as unknown as VisualImageRow[];
    res.json({ images: rows.map((r) => mapVisualRow(r, false)) });
  });

  router.get('/images/:id', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM visual_images WHERE id = ?`)
      .get(req.params.id) as unknown as VisualImageRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Visual image not found.' });
      return;
    }
    res.json({ image: mapVisualRow(row, false) });
  });

  router.post('/images/:id/reveal-gps', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM visual_images WHERE id = ?`)
      .get(req.params.id) as unknown as VisualImageRow | undefined;
    if (!row || !row.metadata_json) {
      res.status(404).json({ error: 'Image metadata not found.' });
      return;
    }
    const meta = JSON.parse(row.metadata_json) as ImageMetadataResult;
    logActivity('warning', 'visual', `Revealed GPS metadata for ${row.file_name}`, `Explicit operator reveal action.`);
    res.json({ gps: meta.gps });
  });

  router.get('/images/:id/preview', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT preview_name FROM visual_images WHERE id = ?`)
      .get(req.params.id) as { preview_name: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Preview not found.' });
      return;
    }
    const p = resolveVisualFile(row.preview_name);
    if (!fs.existsSync(p)) {
      res.status(404).json({ error: 'Preview file missing.' });
      return;
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(p).pipe(res);
  });

  router.post('/images/upload', async (req: Request, res: Response) => {
    const rawItems: Array<{ name: string; mimeType?: string; contentBase64: string }> = Array.isArray(
      req.body?.files
    )
      ? req.body.files
      : req.body?.contentBase64
        ? [{ name: req.body.name || 'image.png', mimeType: req.body.mimeType, contentBase64: req.body.contentBase64 }]
        : [];

    if (rawItems.length === 0) {
      res.status(400).json({ error: 'Provide at least one image payload.' });
      return;
    }
    if (rawItems.length > 10) {
      res.status(400).json({ error: 'Upload up to 10 images per batch.' });
      return;
    }

    const parsedMax = Number(process.env.SENTOOL_MAX_UPLOAD_BYTES);
    const maxBytes = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 10 * 1024 * 1024;
    const uploaded: VisualImageRecord[] = [];

    for (const item of rawItems) {
      const cleanName = sanitizeFilename(String(item.name || 'image.png'));
      const b64 = String(item.contentBase64 || '').replace(/^data:[^;]+;base64,/, '');
      const rawBuffer = Buffer.from(b64, 'base64');
      if (rawBuffer.byteLength === 0) {
        res.status(400).json({ error: `Image "${cleanName}" is empty.` });
        return;
      }
      if (rawBuffer.byteLength > maxBytes) {
        res.status(413).json({
          error: `Image "${cleanName}" exceeds ${Math.round(maxBytes / 1048576)} MB limit.`,
        });
        return;
      }

      const id = `vis-${crypto.randomUUID().slice(0, 8)}`;
      const ext = path.extname(cleanName).replace('.', '').toLowerCase() || 'png';
      const storedName = `${id}_orig_${cleanName}`;
      const previewName = `${id}_preview.png`;

      const normalized = await normalizeToPng(rawBuffer);
      fs.writeFileSync(resolveVisualFile(storedName), rawBuffer);
      fs.writeFileSync(resolveVisualFile(previewName), normalized.pngBuffer);

      const sha256 = crypto.createHash('sha256').update(rawBuffer).digest('hex');
      const sha512 = crypto.createHash('sha512').update(rawBuffer).digest('hex');
      const dhash = await computeDHash(normalized.pngBuffer);
      const phash = await computePHash(normalized.pngBuffer);

      const metadata = await extractImageMetadata({
        rawBuffer,
        pngBuffer: normalized.pngBuffer,
        fileName: cleanName,
        mimeType: String(item.mimeType || `image/${normalized.sharpFormat}`),
        extension: ext,
        width: normalized.width,
        height: normalized.height,
        channels: normalized.channels,
        hasAlpha: normalized.hasAlpha,
      });

      const otherRows = db
        .prepare(`SELECT id, file_name, dhash FROM visual_images WHERE id != ?`)
        .all(id) as Array<{ id: string; file_name: string; dhash: string }>;

      const forensics = await runImageForensics({
        rawBuffer,
        pngBuffer: normalized.pngBuffer,
        extension: ext,
        sha256,
        sha512,
        dhash,
        phash,
        metadata,
        otherImages: otherRows.map((o) => ({ id: o.id, fileName: o.file_name, dhash: o.dhash })),
      });

      const createdAt = new Date().toISOString();
      db.prepare(
        `INSERT INTO visual_images
          (id, file_name, stored_name, preview_name, mime_type, extension, size_bytes, width, height, sha256, sha512, dhash, phash, metadata_json, forensics_json, last_ocr_json, last_symbols_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
      ).run(
        id,
        cleanName,
        storedName,
        previewName,
        String(item.mimeType || `image/${normalized.sharpFormat}`),
        ext,
        rawBuffer.byteLength,
        normalized.width,
        normalized.height,
        sha256,
        sha512,
        dhash,
        phash,
        JSON.stringify(metadata),
        JSON.stringify(forensics),
        createdAt
      );

      upsertLocalIndex(
        `visual:${id}`,
        'file',
        id,
        cleanName,
        `Visual Intelligence Image (${normalized.width}x${normalized.height}, ${metadata.basic.detectedFormat.toUpperCase()}). SHA-256: ${sha256}`,
        'visual,image'
      );
      logActivity(
        'info',
        'visual',
        `Ingested visual asset: ${cleanName}`,
        `${normalized.width}x${normalized.height}, SHA-256 ${sha256.slice(0, 12)}...`,
        'media.local-ocr'
      );
      appendCustodyEvent({
        evidenceType: 'visual',
        evidenceId: id,
        fileName: cleanName,
        action: 'ingested',
        sha256,
        detail: `${normalized.width}x${normalized.height} ${metadata.basic.detectedFormat.toUpperCase()} (${rawBuffer.byteLength} bytes)`,
      });

      const savedRow = db
        .prepare(`SELECT * FROM visual_images WHERE id = ?`)
        .get(id) as unknown as VisualImageRow;
      uploaded.push(mapVisualRow(savedRow, false));
    }

    res.status(201).json({ images: uploaded });
  });

  router.post('/images/:id/enhance', async (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM visual_images WHERE id = ?`)
      .get(req.params.id) as unknown as VisualImageRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    const pngBuffer = fs.readFileSync(resolveVisualFile(row.preview_name));
    const preset = (req.body?.preset || 'enhanced') as EnhancementPreset;
    const options = resolvePresetOptions(preset, req.body?.options as Partial<EnhancementOptions>);

    const enhanced = await applyImageEnhancement(pngBuffer, options);
    res.json({
      preset,
      options,
      width: enhanced.width,
      height: enhanced.height,
      scaleFactor: enhanced.scaleFactor,
      dataUrl: `data:image/png;base64,${enhanced.buffer.toString('base64')}`,
    });
  });

  router.post('/images/:id/ocr', async (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM visual_images WHERE id = ?`)
      .get(req.params.id) as unknown as VisualImageRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }

    const language = String(req.body?.language || 'eng');
    const psm = typeof req.body?.psm === 'number' ? req.body.psm : 3;
    const preset = (req.body?.preset || 'original') as EnhancementPreset;
    const options = resolvePresetOptions(preset, req.body?.options as Partial<EnhancementOptions>);
    const region = req.body?.region as PixelRegion | undefined;

    const taskId = createVisualTaskRecord('media.local-ocr', 'Visual Intelligence OCR', `OCR (${language}) on ${row.file_name}`, {
      imageId: row.id,
      language,
      preset,
    });

    try {
      let sourceBuf = fs.readFileSync(resolveVisualFile(row.preview_name));
      let offsetX = 0;
      let offsetY = 0;
      if (region && region.width > 4 && region.height > 4) {
        const reg = await extractRegionAndColors(sourceBuf, region);
        sourceBuf = Buffer.from(reg.cropBuffer);
        offsetX = reg.clampedRegion.x;
        offsetY = reg.clampedRegion.y;
      }

      const prepped = await applyImageEnhancement(sourceBuf, options);
      const ocr = await runLocalOcr({
        imageBuffer: prepped.buffer,
        language,
        psm,
        variant: region ? `region:${preset}` : preset,
        scaleFactor: prepped.scaleFactor,
        originalWidth: row.width,
        originalHeight: row.height,
        offsetX,
        offsetY,
      });

      // Update saved last OCR if full-image run
      if (!region) {
        db.prepare(`UPDATE visual_images SET last_ocr_json = ? WHERE id = ?`).run(
          JSON.stringify(ocr),
          row.id
        );
        upsertLocalIndex(
          `visual:${row.id}`,
          'file',
          row.id,
          row.file_name,
          `${row.file_name} OCR (${ocr.language}, ${ocr.meanConfidence}%): ${ocr.fullText.slice(0, 600)}`,
          `visual,image,ocr,${ocr.language}`
        );
      }

      recordVisualAnalysis(
        row.id,
        'ocr',
        ocr.variant,
        `${ocr.language} · ${ocr.wordCount} words · ${ocr.meanConfidence}% avg confidence`,
        {
          language: ocr.language,
          meanConfidence: ocr.meanConfidence,
          wordCount: ocr.wordCount,
          uncertainWordCount: ocr.uncertainWordCount,
          previewText: ocr.fullText.slice(0, 300),
        }
      );
      logActivity(
        'info',
        'visual',
        `OCR completed on ${row.file_name}`,
        `${ocr.wordCount} words (${ocr.meanConfidence}% confidence, variant: ${ocr.variant})`,
        'media.local-ocr'
      );
      appendCustodyEvent({
        evidenceType: 'visual',
        evidenceId: row.id,
        fileName: row.file_name,
        action: 'analyzed',
        sha256: row.sha256,
        detail: `Local OCR (${ocr.language}, ${ocr.wordCount} words, ${ocr.meanConfidence}% conf)`,
      });
      finishVisualTaskRecord(taskId, {
        wordCount: ocr.wordCount,
        meanConfidence: ocr.meanConfidence,
        language: ocr.language,
      });

      res.json({
        ocr,
        enhancedDataUrl: `data:image/png;base64,${prepped.buffer.toString('base64')}`,
        taskId,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OCR execution failed.';
      finishVisualTaskRecord(taskId, null, msg);
      res.status(500).json({ error: msg });
    }
  });

  router.post('/images/:id/ocr-compare', async (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM visual_images WHERE id = ?`)
      .get(req.params.id) as unknown as VisualImageRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }

    const language = String(req.body?.language || 'eng');
    const psm = typeof req.body?.psm === 'number' ? req.body.psm : 3;
    const basePng = fs.readFileSync(resolveVisualFile(row.preview_name));
    const presets: { preset: EnhancementPreset; label: string }[] = [
      { preset: 'original', label: 'Original' },
      { preset: 'enhanced', label: 'Enhanced (Balanced)' },
      { preset: 'grayscale', label: 'Grayscale' },
      { preset: 'high-contrast', label: 'High-Contrast Binarized' },
    ];

    const taskId = createVisualTaskRecord(
      'media.local-ocr',
      'Multi-Variant OCR Comparison',
      `Comparing 4 preprocessing presets on ${row.file_name}`,
      { imageId: row.id, language }
    );

    try {
      const comparisons: OcrComparisonEntry[] = [];
      for (const item of presets) {
        const prepped = await applyImageEnhancement(basePng, resolvePresetOptions(item.preset));
        const resOcr = await runLocalOcr({
          imageBuffer: prepped.buffer,
          language,
          psm,
          variant: item.preset,
          scaleFactor: prepped.scaleFactor,
          originalWidth: row.width,
          originalHeight: row.height,
        });
        comparisons.push({
          variant: item.preset,
          label: item.label,
          meanConfidence: resOcr.meanConfidence,
          wordCount: resOcr.wordCount,
          uncertainWordCount: resOcr.uncertainWordCount,
          fullText: resOcr.fullText,
          processingMs: resOcr.processingMs,
        });
      }

      recordVisualAnalysis(
        row.id,
        'ocr-compare',
        language,
        `Compared 4 image variants (${language})`,
        comparisons
      );
      finishVisualTaskRecord(taskId, { variants: comparisons.length });
      res.json({ comparisons, taskId });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Comparison failed.';
      finishVisualTaskRecord(taskId, null, msg);
      res.status(500).json({ error: msg });
    }
  });

  router.post('/images/:id/symbols', async (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM visual_images WHERE id = ?`)
      .get(req.params.id) as unknown as VisualImageRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    const pngBuffer = fs.readFileSync(resolveVisualFile(row.preview_name));
    const lastOcr = row.last_ocr_json ? (JSON.parse(row.last_ocr_json) as OcrResult) : null;
    const symbols = await detectVisualSymbols(pngBuffer, lastOcr);

    db.prepare(`UPDATE visual_images SET last_symbols_json = ? WHERE id = ?`).run(
      JSON.stringify(symbols),
      row.id
    );
    recordVisualAnalysis(
      row.id,
      'symbols',
      'full',
      `Detected ${symbols.length} barcodes, Unicode symbols, and visual marks`,
      symbols.map((s) => ({ kind: s.kind, name: s.name, value: s.value, confidence: s.confidence }))
    );
    logActivity(
      'info',
      'visual',
      `Symbol detection on ${row.file_name}`,
      `${symbols.length} symbols/marks classified.`,
      'media.local-ocr'
    );
    appendCustodyEvent({
      evidenceType: 'visual',
      evidenceId: row.id,
      fileName: row.file_name,
      action: 'analyzed',
      sha256: row.sha256,
      detail: `Symbol detection (${symbols.length} detected)`,
    });

    res.json({ symbols });
  });

  router.post('/images/:id/region', async (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM visual_images WHERE id = ?`)
      .get(req.params.id) as unknown as VisualImageRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    const region = req.body?.region as PixelRegion | undefined;
    if (!region || region.width < 4 || region.height < 4) {
      res.status(400).json({ error: 'Select a region of at least 4×4 pixels.' });
      return;
    }

    const runOcrFlag = req.body?.runOcr !== false;
    const runSymbolsFlag = req.body?.runSymbols !== false;
    const language = String(req.body?.language || 'eng');
    const preset = (req.body?.preset || 'enhanced') as EnhancementPreset;

    const pngBuffer = fs.readFileSync(resolveVisualFile(row.preview_name));
    const extracted = await extractRegionAndColors(pngBuffer, region);

    let ocr: OcrResult | null = null;
    if (runOcrFlag) {
      const prepped = await applyImageEnhancement(extracted.cropBuffer, resolvePresetOptions(preset));
      ocr = await runLocalOcr({
        imageBuffer: prepped.buffer,
        language,
        variant: `region:${preset}`,
        scaleFactor: prepped.scaleFactor,
        originalWidth: row.width,
        originalHeight: row.height,
        offsetX: extracted.clampedRegion.x,
        offsetY: extracted.clampedRegion.y,
      });
    }

    const symbols = runSymbolsFlag ? await detectVisualSymbols(extracted.cropBuffer, ocr) : [];

    const payload = {
      region: extracted.clampedRegion,
      cropDataUrl: extracted.cropDataUrl,
      meanLuminance: extracted.meanLuminance,
      dominantColors: extracted.dominantColors,
      ocr,
      symbols,
    };

    db.prepare(
      `INSERT INTO visual_regions (id, image_id, x, y, width, height, label, result_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `reg-${crypto.randomUUID().slice(0, 8)}`,
      row.id,
      extracted.clampedRegion.x,
      extracted.clampedRegion.y,
      extracted.clampedRegion.width,
      extracted.clampedRegion.height,
      String(req.body?.label || `Region ${extracted.clampedRegion.width}×${extracted.clampedRegion.height}`),
      JSON.stringify({
        region: extracted.clampedRegion,
        meanLuminance: extracted.meanLuminance,
        dominantColors: extracted.dominantColors,
        ocrText: ocr?.fullText || '',
        symbolCount: symbols.length,
      }),
      new Date().toISOString()
    );

    res.json(payload);
  });

  router.post('/images/:id/diff', async (req: Request, res: Response) => {
    const rowA = db
      .prepare(`SELECT * FROM visual_images WHERE id = ?`)
      .get(req.params.id) as unknown as VisualImageRow | undefined;
    if (!rowA) {
      res.status(404).json({ error: 'Primary image not found.' });
      return;
    }

    const pngA = fs.readFileSync(resolveVisualFile(rowA.preview_name));
    const compareId = typeof req.body?.compareImageId === 'string' ? req.body.compareImageId : '';

    let pngB: Buffer;
    let targetLabel = '';
    if (compareId) {
      const rowB = db
        .prepare(`SELECT * FROM visual_images WHERE id = ?`)
        .get(compareId) as unknown as VisualImageRow | undefined;
      if (!rowB) {
        res.status(404).json({ error: 'Comparison image not found.' });
        return;
      }
      pngB = fs.readFileSync(resolveVisualFile(rowB.preview_name));
      targetLabel = rowB.file_name;
    } else {
      const preset = (req.body?.preset || 'enhanced') as EnhancementPreset;
      const enhanced = await applyImageEnhancement(pngA, resolvePresetOptions(preset));
      pngB = enhanced.buffer;
      targetLabel = `${rowA.file_name} (${preset})`;
    }

    const diff = await generateVisualDiffMap(pngA, pngB);
    res.json({ ...diff, targetLabel });
  });

  router.get('/images/:id/history', (req: Request, res: Response) => {
    const analyses = db
      .prepare(
        `SELECT id, analysis_type, variant, summary, created_at FROM visual_analyses WHERE image_id = ? ORDER BY created_at DESC LIMIT 40`
      )
      .all(req.params.id);
    const regions = db
      .prepare(
        `SELECT id, x, y, width, height, label, result_json, created_at FROM visual_regions WHERE image_id = ? ORDER BY created_at DESC LIMIT 20`
      )
      .all(req.params.id) as Array<{
      id: string;
      x: number;
      y: number;
      width: number;
      height: number;
      label: string;
      result_json: string;
      created_at: string;
    }>;

    res.json({
      analyses,
      regions: regions.map((r) => ({
        id: r.id,
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        label: r.label,
        summary: JSON.parse(r.result_json),
        createdAt: r.created_at,
      })),
    });
  });

  // OCR Text Intelligence Search ("SEARCH THIS TEXT ONLINE" + Local + Hybrid)
  router.post('/search-text', async (req: Request, res: Response) => {
    const rawQuery = String(req.body?.query || '').trim();
    const mode = String(req.body?.mode || 'exact'); // exact | keywords | unicode | site | docs | code | related
    const scope = (['local', 'online', 'hybrid'].includes(String(req.body?.scope))
      ? String(req.body.scope)
      : 'hybrid') as 'local' | 'online' | 'hybrid';
    const siteFilter = String(req.body?.siteFilter || '').trim();
    const language = String(req.body?.language || 'en').trim();
    const consentToExternalSearch = Boolean(req.body?.consentToExternalSearch);

    if (!rawQuery) {
      res.status(400).json({ error: 'Search query cannot be empty.' });
      return;
    }

    let effectiveQuery = rawQuery;
    if (mode === 'exact') {
      effectiveQuery = rawQuery.startsWith('"') ? rawQuery : `"${rawQuery}"`;
    } else if (mode === 'site' && siteFilter) {
      const cleanSite = siteFilter.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
      effectiveQuery = `site:${cleanSite} "${rawQuery}"`;
    } else if (mode === 'unicode') {
      effectiveQuery = `${rawQuery} Unicode character symbol`;
    } else if (mode === 'docs') {
      effectiveQuery = `${rawQuery} documentation specification`;
    } else if (mode === 'code') {
      effectiveQuery = `${rawQuery}`;
    }

    // 1. Local search across SQLite index & visual OCR texts
    const localMatches: Array<{ sourceType: string; title: string; snippet: string; imageId?: string }> = [];
    if (scope === 'local' || scope === 'hybrid') {
      const pattern = `%${rawQuery}%`;
      const idxRows = db
        .prepare(
          `SELECT source_type, source_id, title, content FROM local_index
           WHERE title LIKE ? OR content LIKE ? OR tags LIKE ? LIMIT 20`
        )
        .all(pattern, pattern, pattern) as Array<{
        source_type: string;
        source_id: string;
        title: string;
        content: string;
      }>;
      for (const r of idxRows) {
        localMatches.push({
          sourceType: r.source_type,
          title: r.title,
          snippet: r.content.slice(0, 180),
          imageId: r.source_type === 'file' && r.source_id.startsWith('vis-') ? r.source_id : undefined,
        });
      }
    }

    // External manual launch links (transparent exact query, never fabricated results)
    const encoded = encodeURIComponent(effectiveQuery);
    const externalLinks = [
      {
        name: 'DuckDuckGo',
        url: `https://duckduckgo.com/?q=${encoded}`,
        note: `Search "${effectiveQuery}" on DuckDuckGo`,
      },
      {
        name: 'Google Search',
        url: `https://www.google.com/search?q=${encoded}`,
        note: `Search "${effectiveQuery}" on Google`,
      },
      {
        name: 'Wikipedia',
        url: `https://${language === 'hin' || language === 'hi' ? 'hi' : 'en'}.wikipedia.org/w/index.php?search=${encodeURIComponent(rawQuery)}`,
        note: `Search "${rawQuery}" on Wikipedia`,
      },
      {
        name: 'GitHub Public Code',
        url: `https://github.com/search?q=${encodeURIComponent(rawQuery)}&type=repositories`,
        note: `Search public repositories for "${rawQuery}"`,
      },
    ];

    // 2. Real online query ONLY when explicitly consented and scope != local
    const onlineMatches: VisualSearchMatch[] = [];
    let statusMessage = '';

    if (scope === 'local') {
      statusMessage = 'Local scope selected — no external network requests were issued.';
    } else if (!consentToExternalSearch) {
      statusMessage =
        'External search paused awaiting explicit user consent. Enable "Allow outbound search query" to query configured public endpoints, or open the transparent search links below.';
    } else {
      const providers = db
        .prepare(`SELECT * FROM search_providers WHERE enabled = 1 AND endpoint_url != ''`)
        .all() as Array<{ id: string; name: string; endpoint_url: string }>;

      // Query configured custom HTTPS providers first (DNS-rebinding SSRF-validated)
      for (const prov of providers) {
        try {
          const targetUrl = prov.endpoint_url.includes('{query}')
            ? prov.endpoint_url.replace('{query}', encodeURIComponent(effectiveQuery))
            : `${prov.endpoint_url}${prov.endpoint_url.includes('?') ? '&' : '?'}q=${encodeURIComponent(effectiveQuery)}`;
          const resp = await safeFetch(targetUrl, { timeoutMs: 5000 });
          if (resp.ok) {
            const data = (await resp.json()) as { results?: Array<{ title?: string; url?: string; snippet?: string }> };
            for (const item of (data.results ?? []).slice(0, 6)) {
              if (!item.url || !item.title) continue;
              const isExact = (item.title + ' ' + (item.snippet || '')).toLowerCase().includes(rawQuery.toLowerCase());
              onlineMatches.push({
                title: item.title,
                url: item.url,
                snippet: item.snippet || '',
                source: prov.name,
                matchType: isExact ? 'exact' : 'partial',
              });
            }
          }
        } catch {
          // Skip unreachable or SSRF-blocked provider honestly
        }
      }

      // Also support public Wikipedia Opensearch / GitHub Public Search when user explicitly runs public search
      if (mode === 'code') {
        try {
          const ghRes = await safeFetch(
            `https://api.github.com/search/repositories?q=${encodeURIComponent(rawQuery)}&per_page=5`,
            {
              headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'SENTOOL-Visual-Intelligence' },
              timeoutMs: 5000,
            }
          );
          if (ghRes.ok) {
            const ghData = (await ghRes.json()) as {
              items?: Array<{ full_name: string; html_url: string; description: string | null }>;
            };
            for (const repo of ghData.items ?? []) {
              const combined = `${repo.full_name} ${repo.description || ''}`.toLowerCase();
              onlineMatches.push({
                title: repo.full_name,
                url: repo.html_url,
                snippet: repo.description || 'Public GitHub repository',
                source: 'GitHub Public Repositories API',
                matchType: combined.includes(rawQuery.toLowerCase()) ? 'exact' : 'partial',
              });
            }
          }
        } catch {
          // Offline or rate-limited
        }
      } else {
        try {
          const wikiLang = language === 'hin' || language === 'hi' ? 'hi' : 'en';
          const wikiRes = await safeFetch(
            `https://${wikiLang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(rawQuery)}&limit=6&namespace=0&format=json`,
            {
              headers: { 'User-Agent': 'SENTOOL-Visual-Intelligence/2.0' },
              timeoutMs: 5000,
            }
          );
          if (wikiRes.ok) {
            const tuple = (await wikiRes.json()) as [string, string[], string[], string[]];
            const titles = tuple[1] ?? [];
            const snippets = tuple[2] ?? [];
            const urls = tuple[3] ?? [];
            for (let i = 0; i < titles.length; i++) {
              const t = titles[i] || '';
              const s = snippets[i] || '';
              const u = urls[i] || '';
              if (!u) continue;
              const isExact = t.toLowerCase() === rawQuery.toLowerCase() || s.toLowerCase().includes(rawQuery.toLowerCase());
              onlineMatches.push({
                title: t,
                url: u,
                snippet: s || 'Public encyclopedic entry',
                source: `Wikipedia (${wikiLang})`,
                matchType: isExact ? 'exact' : 'related',
              });
            }
          }
        } catch {
          // Offline or unreachable
        }
      }

      statusMessage =
        onlineMatches.length > 0
          ? `Returned ${onlineMatches.length} verified public result(s) for query: ${effectiveQuery}`
          : `No live matches returned (offline or no matching public entries for ${effectiveQuery}). SENTOOL never fabricates matching websites.`;
    }

    res.json({
      query: rawQuery,
      effectiveQuery,
      mode,
      scope,
      localMatches,
      onlineMatches,
      externalLinks,
      statusMessage,
      aiNote:
        'No external AI vision model is invoked automatically. All extracted text and symbols shown come strictly from local OCR and barcode decoders.',
    });
  });

  router.get('/images/:id/export', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM visual_images WHERE id = ?`)
      .get(req.params.id) as unknown as VisualImageRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }

    const format = String(req.query.format || 'json').toLowerCase();
    const includeGps = req.query.includeGps === 'true';
    const img = mapVisualRow(row, includeGps);
    const base = sanitizeFilename(row.file_name.replace(/\.[^.]+$/, ''));

    appendCustodyEvent({
      evidenceType: 'visual',
      evidenceId: row.id,
      fileName: row.file_name,
      action: 'exported',
      sha256: row.sha256,
      detail: `Exported visual report (${format.toUpperCase()}, includeGps=${includeGps})`,
    });

    if (format === 'txt') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${base}-report.txt"`);
      res.send(buildVisualReportTxt(img, includeGps));
      return;
    }

    if (format === 'html') {
      let previewDataUrl: string | null = null;
      try {
        const p = fs.readFileSync(resolveVisualFile(row.preview_name));
        previewDataUrl = `data:image/png;base64,${p.toString('base64')}`;
      } catch {
        previewDataUrl = null;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${base}-report.html"`);
      res.send(buildVisualReportHtml(img, previewDataUrl, includeGps));
      return;
    }

    if (format === 'pdf') {
      const pdfBuf = buildVisualReportPdf(img, includeGps);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${base}-report.pdf"`);
      res.send(pdfBuf);
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${base}-report.json"`);
    res.send(JSON.stringify(buildVisualReportJson(img, includeGps), null, 2));
  });

  router.post('/images/:id/save-report', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM visual_images WHERE id = ?`)
      .get(req.params.id) as unknown as VisualImageRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    const includeGps = Boolean(req.body?.includeGps);
    const img = mapVisualRow(row, includeGps);
    const payload = buildVisualReportJson(img, includeGps);
    const reportId = `rpt-${crypto.randomUUID().slice(0, 8)}`;
    const title = String(req.body?.title || `Visual Intelligence — ${row.file_name}`).trim();
    const summary = `OCR (${img.lastOcr ? `${img.lastOcr.wordCount} words` : 'pending'}), ${img.lastSymbols.length} symbols, SHA-256 ${row.sha256.slice(0, 12)}…`;
    const createdAt = new Date().toISOString();

    db.prepare(
      `INSERT INTO reports (id, title, summary, category, tool_id, task_id, content_json, format, created_at)
       VALUES (?, ?, ?, 'Media & OCR', 'media.local-ocr', NULL, ?, 'json', ?)`
    ).run(reportId, title, summary, JSON.stringify(payload), createdAt);

    upsertLocalIndex(`report:${reportId}`, 'report', reportId, title, summary, 'Media & OCR,visual,report');
    logActivity('info', 'reports', `Saved Visual Intelligence report: ${title}`, `Report ${reportId} stored.`);
    res.status(201).json({ reportId });
  });

  router.delete('/images/:id', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM visual_images WHERE id = ?`)
      .get(req.params.id) as unknown as VisualImageRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    for (const fname of [row.stored_name, row.preview_name]) {
      try {
        const p = resolveVisualFile(fname);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore missing
      }
    }
    db.prepare(`DELETE FROM visual_images WHERE id = ?`).run(row.id);
    db.prepare(`DELETE FROM visual_analyses WHERE image_id = ?`).run(row.id);
    db.prepare(`DELETE FROM visual_regions WHERE image_id = ?`).run(row.id);
    db.prepare(`DELETE FROM local_index WHERE id = ?`).run(`visual:${row.id}`);
    logActivity('warning', 'visual', `Deleted visual asset: ${row.file_name}`, `Removed from local visual store.`);
    appendCustodyEvent({
      evidenceType: 'visual',
      evidenceId: row.id,
      fileName: row.file_name,
      action: 'deleted',
      sha256: row.sha256,
      detail: `Deleted visual image and stored PNG preview`,
    });
    res.json({ deleted: true, id: row.id });
  });

  return router;
}
