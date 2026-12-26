import { jsPDF } from 'jspdf';
import type { VisualImageRecord } from '../../src/types/visual.ts';

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildVisualReportJson(img: VisualImageRecord, includeGps: boolean) {
  const safeMeta = img.metadata
    ? {
        ...img.metadata,
        gps: includeGps
          ? img.metadata.gps
          : {
              present: img.metadata.gps.present,
              latitude: null,
              longitude: null,
              altitude: null,
              redacted: img.metadata.gps.present ? 'Hidden by default privacy policy' : null,
            },
      }
    : null;

  return {
    generatedAt: new Date().toISOString(),
    generator: 'SENTOOL Visual Intelligence Engine',
    file: {
      id: img.id,
      fileName: img.fileName,
      mimeType: img.mimeType,
      extension: img.extension,
      sizeBytes: img.sizeBytes,
      dimensions: `${img.width}x${img.height}`,
      createdAt: img.createdAt,
    },
    hashes: {
      sha256: img.sha256,
      sha512: img.sha512,
      dhash: img.dhash,
      phash: img.phash,
    },
    ocr: img.lastOcr,
    symbols: img.lastSymbols.map((s) => ({
      ...s,
      previewDataUrl: undefined,
    })),
    metadata: safeMeta,
    forensics: img.forensics
      ? {
          ...img.forensics,
          ela: img.forensics.ela ? { ...img.forensics.ela, dataUrl: '[omitted in JSON summary]' } : null,
        }
      : null,
    limitations: [
      'OCR accuracy depends on image resolution, contrast, lighting, and installed language packs.',
      'Forensic metrics (ELA, perceptual hashes, metadata checks) are investigative indicators, not definitive proof of manipulation.',
      'GPS coordinates are redacted unless explicitly revealed by the operator.',
    ],
  };
}

export function buildVisualReportTxt(img: VisualImageRecord, includeGps: boolean): string {
  const data = buildVisualReportJson(img, includeGps);
  const lines: string[] = [
    'SENTOOL VISUAL INTELLIGENCE REPORT',
    '==================================',
    `Generated : ${data.generatedAt}`,
    `File      : ${img.fileName} (${img.width}x${img.height}, ${img.sizeBytes} bytes)`,
    `MIME      : ${img.mimeType}`,
    `SHA-256   : ${img.sha256}`,
    `SHA-512   : ${img.sha512}`,
    `dHash     : ${img.dhash}`,
    `pHash     : ${img.phash}`,
    '',
    'OCR SUMMARY',
    '-----------',
  ];

  if (img.lastOcr) {
    lines.push(
      `Engine    : ${img.lastOcr.engine}`,
      `Language  : ${img.lastOcr.language}`,
      `Variant   : ${img.lastOcr.variant}`,
      `Confidence: ${img.lastOcr.meanConfidence}% (${img.lastOcr.wordCount} words, ${img.lastOcr.uncertainWordCount} uncertain)`,
      '',
      img.lastOcr.fullText || '(No text detected)',
      ''
    );
  } else {
    lines.push('OCR has not been executed on this image yet.', '');
  }

  lines.push('SYMBOLS & CODES', '---------------');
  if (img.lastSymbols.length === 0) {
    lines.push('No symbols or barcodes recorded.', '');
  } else {
    for (const s of img.lastSymbols) {
      lines.push(
        `- [${s.kind}] ${s.name} (${s.category}) | value="${s.value}" | conf=${s.confidence}%${s.bbox ? ` | bbox=(${s.bbox.x0},${s.bbox.y0})-(${s.bbox.x1},${s.bbox.y1})` : ''}`
      );
    }
    lines.push('');
  }

  lines.push('METADATA & FORENSICS', '--------------------');
  if (img.metadata) {
    for (const f of img.metadata.fields) {
      const val = f.sensitive && !includeGps && f.value ? '[REDACTED]' : f.value || '(missing)';
      lines.push(`- ${f.label}: ${val} [${f.status}]`);
    }
  }
  lines.push('', 'LIMITATIONS', '-----------');
  for (const l of data.limitations) lines.push(`* ${l}`);

  return lines.join('\n');
}

export function buildVisualReportHtml(
  img: VisualImageRecord,
  previewDataUrl: string | null,
  includeGps: boolean
): string {
  const ocr = img.lastOcr;
  const metaFields = img.metadata?.fields ?? [];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>SENTOOL Visual Intelligence Report — ${escapeHtml(img.fileName)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #0d0d0d; color: #f5f5f5; margin: 0; padding: 32px; line-height: 1.5; }
  .wrap { max-width: 960px; margin: 0 auto; }
  h1, h2 { margin: 0 0 12px; }
  h1 { font-size: 24px; }
  h2 { font-size: 16px; margin-top: 28px; border-bottom: 1px solid #292929; padding-bottom: 6px; color: #38bdf8; }
  .card { background: #121212; border: 1px solid #292929; border-radius: 8px; padding: 16px; margin-top: 12px; }
  .mono { font-family: ui-monospace, monospace; font-size: 12px; word-break: break-all; }
  pre { background: #080808; border: 1px solid #202020; padding: 12px; border-radius: 6px; white-space: pre-wrap; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 8px; border-bottom: 1px solid #202020; }
  th { color: #929292; font-weight: 500; }
  img.preview { max-width: 100%; max-height: 360px; border-radius: 6px; border: 1px solid #292929; }
</style>
</head>
<body>
<div class="wrap">
  <h1>SENTOOL Visual Intelligence Report</h1>
  <p class="mono">${escapeHtml(img.fileName)} · ${img.width}×${img.height} · ${img.sizeBytes} bytes · ${escapeHtml(new Date().toISOString())}</p>

  ${previewDataUrl ? `<div class="card"><img class="preview" src="${previewDataUrl}" alt="${escapeHtml(img.fileName)}" /></div>` : ''}

  <h2>Cryptographic &amp; Perceptual Hashes</h2>
  <div class="card mono">
    <div>SHA-256: ${escapeHtml(img.sha256)}</div>
    <div>SHA-512: ${escapeHtml(img.sha512)}</div>
    <div>dHash: ${escapeHtml(img.dhash)} · pHash: ${escapeHtml(img.phash)}</div>
  </div>

  <h2>OCR Extraction</h2>
  <div class="card">
    ${
      ocr
        ? `<p>Engine: ${escapeHtml(ocr.engine)} · Language: ${escapeHtml(ocr.language)} · Mean Confidence: ${ocr.meanConfidence}% (${ocr.wordCount} words, ${ocr.uncertainWordCount} uncertain)</p>
           <pre>${escapeHtml(ocr.fullText || '(No readable text detected)')}</pre>`
        : '<p>OCR has not been executed on this image.</p>'
    }
  </div>

  <h2>Detected Symbols &amp; Codes (${img.lastSymbols.length})</h2>
  <div class="card">
    ${
      img.lastSymbols.length === 0
        ? '<p>No symbols or codes recorded.</p>'
        : `<table><thead><tr><th>Kind</th><th>Name</th><th>Value</th><th>Confidence</th></tr></thead><tbody>
            ${img.lastSymbols
              .map(
                (s) =>
                  `<tr><td>${escapeHtml(s.kind)}</td><td>${escapeHtml(s.name)}</td><td class="mono">${escapeHtml(s.value)}</td><td>${s.confidence}%</td></tr>`
              )
              .join('')}
           </tbody></table>`
    }
  </div>

  <h2>Metadata Summary</h2>
  <div class="card">
    <table>
      <thead><tr><th>Field</th><th>Value</th><th>Status</th></tr></thead>
      <tbody>
        ${metaFields
          .map((f) => {
            const val = f.sensitive && !includeGps && f.value ? '[REDACTED]' : f.value ?? '—';
            return `<tr><td>${escapeHtml(f.label)}</td><td class="mono">${escapeHtml(val)}</td><td>${escapeHtml(f.status)}</td></tr>`;
          })
          .join('')}
      </tbody>
    </table>
  </div>

  <h2>Forensic Limitations</h2>
  <div class="card">
    <p>${escapeHtml(img.forensics?.disclaimer || 'Automated visual indicators require human analyst verification.')}</p>
  </div>
</div>
</body>
</html>`;
}

export function buildVisualReportPdf(img: VisualImageRecord, includeGps: boolean): Buffer {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const text = buildVisualReportTxt(img, includeGps);
  const margin = 40;
  const maxWidth = 515;
  let y = 48;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('SENTOOL Visual Intelligence Report', margin, y);
  y += 22;

  doc.setFont('courier', 'normal');
  doc.setFontSize(9);

  const lines = doc.splitTextToSize(text, maxWidth) as string[];
  for (const line of lines) {
    if (y > 790) {
      doc.addPage();
      y = 48;
    }
    doc.text(line, margin, y);
    y += 12;
  }

  const arrayBuf = doc.output('arraybuffer');
  return Buffer.from(arrayBuf);
}
