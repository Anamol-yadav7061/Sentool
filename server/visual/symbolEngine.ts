import sharp from 'sharp';
import jsQR from 'jsqr';
import ZXing from '@zxing/library';
import type { BoundingBox, DetectedSymbol, OcrResult } from '../../src/types/visual.ts';

interface ReferenceTemplate {
  name: string;
  category: string;
  aspectMin: number;
  aspectMax: number;
  fillMin: number;
  fillMax: number;
  topHeavyRatio: number; // ratio of foreground pixels in top half vs bottom half
  description: string;
}

const LOCAL_REFERENCE_SYMBOLS: ReferenceTemplate[] = [
  {
    name: 'Warning / Hazard Triangle',
    category: 'Safety & Warning Sign',
    aspectMin: 0.75,
    aspectMax: 1.35,
    fillMin: 0.18,
    fillMax: 0.65,
    topHeavyRatio: 0.62,
    description: 'Triangular outline or caution marker with wider base than apex.',
  },
  {
    name: 'Circular Badge / Seal / Prohibition Mark',
    category: 'Safety Sign / Document Stamp',
    aspectMin: 0.8,
    aspectMax: 1.25,
    fillMin: 0.25,
    fillMax: 0.82,
    topHeavyRatio: 1.0,
    description: 'Symmetric circular frame typical of official stamps, seals, or prohibition signs.',
  },
  {
    name: 'Directional Arrow / Connector',
    category: 'Diagram / Arrow',
    aspectMin: 1.4,
    aspectMax: 5.0,
    fillMin: 0.15,
    fillMax: 0.55,
    topHeavyRatio: 1.0,
    description: 'Elongated directional indicator or diagram flow connector.',
  },
  {
    name: 'Document Stamp / Rectangular Box / Frame',
    category: 'Document Stamp / Diagram',
    aspectMin: 1.2,
    aspectMax: 4.5,
    fillMin: 0.1,
    fillMax: 0.45,
    topHeavyRatio: 1.0,
    description: 'Framed rectangular region typical of stamps, tables, or UI containers.',
  },
  {
    name: 'Dense Matrix / QR-like Block',
    category: 'Matrix / Barcode Candidate',
    aspectMin: 0.82,
    aspectMax: 1.22,
    fillMin: 0.35,
    fillMax: 0.7,
    topHeavyRatio: 1.0,
    description: 'Square high-density alternating dark/light pattern.',
  },
];

const SYMBOL_CATEGORY_MAP: Record<string, string> = {
  '₹': 'Currency',
  '$': 'Currency',
  '€': 'Currency',
  '£': 'Currency',
  '¥': 'Currency',
  '±': 'Mathematical',
  '×': 'Mathematical',
  '÷': 'Mathematical',
  '√': 'Mathematical',
  '∑': 'Mathematical',
  '∏': 'Mathematical',
  '∫': 'Mathematical',
  '∞': 'Mathematical',
  '≈': 'Mathematical',
  '≠': 'Mathematical',
  '≤': 'Mathematical',
  '≥': 'Mathematical',
  'π': 'Scientific / Mathematical',
  'Ω': 'Electrical / Scientific',
  'µ': 'Scientific',
  'α': 'Scientific',
  'β': 'Scientific',
  'λ': 'Scientific',
  '°': 'Scientific / Unit',
  '→': 'Arrow / Diagram',
  '←': 'Arrow / Diagram',
  '↑': 'Arrow / Diagram',
  '↓': 'Arrow / Diagram',
  '↔': 'Arrow / Diagram',
  '⚠': 'Warning',
  '⚡': 'Electrical / Warning',
  '☢': 'Safety / Hazard',
  '☣': 'Safety / Hazard',
  '©': 'Legal / Watermark',
  '®': 'Legal / Trademark',
  '™': 'Legal / Trademark',
  '✓': 'Interface Icon',
  '✔': 'Interface Icon',
  '✕': 'Interface Icon',
};

async function decodeBarcodesAndQr(pngBuffer: Buffer): Promise<DetectedSymbol[]> {
  const results: DetectedSymbol[] = [];
  const seenValues = new Set<string>();

  const { data, info } = await sharp(pngBuffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  // 1. jsQR fast QR detector
  try {
    const qr = jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), info.width, info.height, {
      inversionAttempts: 'attemptBoth',
    });
    if (qr && qr.data) {
      const xs = [
        qr.location.topLeftCorner.x,
        qr.location.topRightCorner.x,
        qr.location.bottomLeftCorner.x,
        qr.location.bottomRightCorner.x,
      ];
      const ys = [
        qr.location.topLeftCorner.y,
        qr.location.topRightCorner.y,
        qr.location.bottomLeftCorner.y,
        qr.location.bottomRightCorner.y,
      ];
      const bbox: BoundingBox = {
        x0: Math.max(0, Math.round(Math.min(...xs))),
        y0: Math.max(0, Math.round(Math.min(...ys))),
        x1: Math.min(info.width, Math.round(Math.max(...xs))),
        y1: Math.min(info.height, Math.round(Math.max(...ys))),
      };
      const preview = await cropPreviewDataUrl(pngBuffer, bbox);
      seenValues.add(`QR:${qr.data}`);
      results.push({
        id: `sym-qr-0`,
        kind: 'qr',
        name: 'QR Code',
        category: '2D Matrix Code',
        value: qr.data,
        unicode: null,
        confidence: 99,
        bbox,
        previewDataUrl: preview,
        relatedInfo: `Decoded QR payload (${qr.data.length} chars) via jsQR.`,
      });
    }
  } catch {
    // No QR found via jsQR
  }

  // 2. ZXing MultiFormatReader (Code 128, EAN-13, UPC, DataMatrix, Aztec, PDF417, QR)
  try {
    const len = info.width * info.height;
    const luminances = new Uint8ClampedArray(len);
    for (let i = 0; i < len; i++) {
      const idx = i * 4;
      luminances[i] = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
    }
    const source = new ZXing.RGBLuminanceSource(luminances, info.width, info.height);
    const bitmap = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source));
    const reader = new ZXing.MultiFormatReader();
    const hints = new Map();
    hints.set(ZXing.DecodeHintType.TRY_HARDER, true);
    reader.setHints(hints);
    const decoded = reader.decode(bitmap);
    const text = decoded.getText();
    const formatName = String(ZXing.BarcodeFormat[decoded.getBarcodeFormat()] || 'BARCODE');
    if (text && !seenValues.has(`QR:${text}`)) {
      const pts = decoded.getResultPoints() ?? [];
      let bbox: BoundingBox | null = null;
      if (pts.length >= 2) {
        const xs = pts.map((p) => p.getX());
        const ys = pts.map((p) => p.getY());
        bbox = {
          x0: Math.max(0, Math.round(Math.min(...xs)) - 12),
          y0: Math.max(0, Math.round(Math.min(...ys)) - 12),
          x1: Math.min(info.width, Math.round(Math.max(...xs)) + 12),
          y1: Math.min(info.height, Math.round(Math.max(...ys)) + 12),
        };
      }
      const preview = bbox ? await cropPreviewDataUrl(pngBuffer, bbox) : null;
      results.push({
        id: `sym-zx-${results.length}`,
        kind: formatName.includes('QR') ? 'qr' : 'barcode',
        name: formatName,
        category: 'Barcode / Matrix Symbology',
        value: text,
        unicode: null,
        confidence: 96,
        bbox,
        previewDataUrl: preview,
        relatedInfo: `Decoded ${formatName} symbology via ZXing.`,
      });
    }
  } catch {
    // No additional ZXing barcode detected
  }

  return results;
}

async function detectGeometricComponents(
  pngBuffer: Buffer,
  existingBoxes: BoundingBox[]
): Promise<DetectedSymbol[]> {
  // Downscale to max 240px wide for connected-component shape analysis
  const { data, info } = await sharp(pngBuffer)
    .grayscale()
    .resize(240, 240, { fit: 'inside' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const origMeta = await sharp(pngBuffer).metadata();
  const origW = origMeta.width ?? info.width;
  const origH = origMeta.height ?? info.height;
  const sx = origW / info.width;
  const sy = origH / info.height;

  const w = info.width;
  const h = info.height;

  // Estimate background polarity from border pixels
  let borderSum = 0;
  let borderCount = 0;
  for (let x = 0; x < w; x++) {
    borderSum += data[x] + data[(h - 1) * w + x];
    borderCount += 2;
  }
  const avgBorder = borderSum / Math.max(1, borderCount);
  const darkForeground = avgBorder > 127;

  const fg = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    fg[i] = darkForeground ? (data[i] < avgBorder - 45 ? 1 : 0) : data[i] > avgBorder + 45 ? 1 : 0;
  }

  const visited = new Uint8Array(w * h);
  const components: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    area: number;
    topArea: number;
    bottomArea: number;
  }[] = [];

  const queue = new Int32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const startIdx = y * w + x;
      if (!fg[startIdx] || visited[startIdx]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      const pts: number[] = [];

      while (head < tail) {
        const cur = queue[head++];
        pts.push(cur);
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx < w - 1 ? cur + 1 : -1,
          cy > 0 ? cur - w : -1,
          cy < h - 1 ? cur + w : -1,
        ];
        for (const n of neighbors) {
          if (n >= 0 && fg[n] && !visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      // Only consider non-tiny, non-full-frame structural marks
      if (pts.length >= 45 && bw >= 12 && bh >= 12 && bw < w * 0.92 && bh < h * 0.92) {
        const midY = (minY + maxY) / 2;
        let topArea = 0;
        let bottomArea = 0;
        for (const p of pts) {
          const py = Math.floor(p / w);
          if (py <= midY) topArea++;
          else bottomArea++;
        }
        components.push({ minX, minY, maxX, maxY, area: pts.length, topArea, bottomArea });
      }
    }
  }

  components.sort((a, b) => b.area - a.area);
  const topMarks = components.slice(0, 6);
  const out: DetectedSymbol[] = [];

  for (let i = 0; i < topMarks.length; i++) {
    const c = topMarks[i];
    const bbox: BoundingBox = {
      x0: Math.round(c.minX * sx),
      y0: Math.round(c.minY * sy),
      x1: Math.round((c.maxX + 1) * sx),
      y1: Math.round((c.maxY + 1) * sy),
    };

    // Skip if heavily overlapping a known barcode/QR
    const overlapsExisting = existingBoxes.some((b) => {
      const ix = Math.max(0, Math.min(b.x1, bbox.x1) - Math.max(b.x0, bbox.x0));
      const iy = Math.max(0, Math.min(b.y1, bbox.y1) - Math.max(b.y0, bbox.y0));
      const inter = ix * iy;
      const area = Math.max(1, (bbox.x1 - bbox.x0) * (bbox.y1 - bbox.y0));
      return inter / area > 0.6;
    });
    if (overlapsExisting) continue;

    const bw = c.maxX - c.minX + 1;
    const bh = c.maxY - c.minY + 1;
    const aspect = bw / bh;
    const fill = c.area / (bw * bh);
    const topRatio = c.topArea / Math.max(1, c.bottomArea);

    const similarityMatches = LOCAL_REFERENCE_SYMBOLS.map((tmpl) => {
      let score = 100;
      if (aspect < tmpl.aspectMin) score -= Math.min(45, (tmpl.aspectMin - aspect) * 45);
      if (aspect > tmpl.aspectMax) score -= Math.min(45, (aspect - tmpl.aspectMax) * 20);
      if (fill < tmpl.fillMin) score -= Math.min(35, (tmpl.fillMin - fill) * 90);
      if (fill > tmpl.fillMax) score -= Math.min(35, (fill - tmpl.fillMax) * 90);
      score -= Math.min(25, Math.abs(topRatio - tmpl.topHeavyRatio) * 30);
      return {
        referenceName: tmpl.name,
        category: tmpl.category,
        score: Math.max(10, Math.round(score)),
      };
    })
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    const best = similarityMatches[0];
    const previewDataUrl = await cropPreviewDataUrl(pngBuffer, bbox);

    out.push({
      id: `sym-geo-${i}`,
      kind: 'geometric-mark',
      name: best && best.score >= 70 ? `Probable ${best.referenceName}` : 'Unidentified Visual Mark',
      category: best?.category || 'Geometric Mark / Icon',
      value: `${bbox.x1 - bbox.x0}×${bbox.y1 - bbox.y0}px (fill ${Math.round(fill * 100)}%)`,
      unicode: null,
      confidence: best?.score ?? 50,
      bbox,
      previewDataUrl,
      relatedInfo:
        'Matched heuristically by aspect ratio, fill density, and symmetry against the local reference library. Unknown marks/logos require manual verification or external search.',
      similarityMatches,
    });
  }

  return out;
}

async function cropPreviewDataUrl(pngBuffer: Buffer, bbox: BoundingBox): Promise<string | null> {
  try {
    const meta = await sharp(pngBuffer).metadata();
    const w = meta.width ?? 1;
    const h = meta.height ?? 1;
    const left = Math.max(0, Math.min(w - 1, bbox.x0));
    const top = Math.max(0, Math.min(h - 1, bbox.y0));
    const width = Math.max(1, Math.min(w - left, bbox.x1 - left));
    const height = Math.max(1, Math.min(h - top, bbox.y1 - top));
    const cropped = await sharp(pngBuffer)
      .extract({ left, top, width, height })
      .resize(96, 96, { fit: 'inside' })
      .png()
      .toBuffer();
    return `data:image/png;base64,${cropped.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function detectVisualSymbols(
  pngBuffer: Buffer,
  ocrResult: OcrResult | null
): Promise<DetectedSymbol[]> {
  const symbols: DetectedSymbol[] = [];

  // 1. Real QR & Barcode decoding
  const codes = await decodeBarcodesAndQr(pngBuffer);
  symbols.push(...codes);

  // 2. Unicode & textual symbols from OCR output with word bounding boxes
  if (ocrResult) {
    const seen = new Set<string>();
    for (const sym of ocrResult.entities.unicodeSymbols) {
      if (seen.has(sym.char)) continue;
      seen.add(sym.char);
      const matchingWord = ocrResult.words.find((w) => w.text.includes(sym.char));
      const preview = matchingWord ? await cropPreviewDataUrl(pngBuffer, matchingWord.bbox) : null;
      symbols.push({
        id: `sym-uni-${symbols.length}`,
        kind: 'unicode',
        name: sym.name,
        category: SYMBOL_CATEGORY_MAP[sym.char] || 'Unicode Symbol',
        value: sym.char,
        unicode: sym.codepoint,
        confidence: matchingWord?.confidence ?? ocrResult.meanConfidence,
        bbox: matchingWord?.bbox ?? null,
        previewDataUrl: preview,
        relatedInfo: `Detected in OCR text (${sym.codepoint}).`,
      });
    }
  }

  // 3. Geometric / visual mark connected components + local reference similarity
  const knownBoxes = symbols.map((s) => s.bbox).filter((b): b is BoundingBox => b !== null);
  const geo = await detectGeometricComponents(pngBuffer, knownBoxes);
  symbols.push(...geo);

  return symbols;
}
