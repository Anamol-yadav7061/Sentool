import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createWorker, PSM } from 'tesseract.js';
import { TESSDATA_DIR, ensureVisualDirs } from './imageUtils.ts';
import type {
  ExtractedEntities,
  OcrLine,
  OcrParagraph,
  OcrResult,
  OcrWord,
} from '../../src/types/visual.ts';

const require = createRequire(import.meta.url);

const UNICODE_SYMBOL_NAMES: Record<string, string> = {
  '₹': 'Indian Rupee Sign',
  '$': 'Dollar Sign',
  '€': 'Euro Sign',
  '£': 'Pound Sign',
  '¥': 'Yen Sign',
  '©': 'Copyright Sign',
  '®': 'Registered Sign',
  '™': 'Trade Mark Sign',
  '°': 'Degree Sign',
  '±': 'Plus-Minus Sign',
  '×': 'Multiplication Sign',
  '÷': 'Division Sign',
  '√': 'Square Root',
  '∑': 'N-Ary Summation',
  '∏': 'N-Ary Product',
  '∫': 'Integral',
  '∞': 'Infinity',
  '≈': 'Almost Equal To',
  '≠': 'Not Equal To',
  '≤': 'Less-Than Or Equal To',
  '≥': 'Greater-Than Or Equal To',
  'π': 'Greek Small Letter Pi',
  'Ω': 'Greek Capital Letter Omega',
  'µ': 'Micro Sign',
  'α': 'Greek Small Letter Alpha',
  'β': 'Greek Small Letter Beta',
  'λ': 'Greek Small Letter Lambda',
  '→': 'Rightwards Arrow',
  '←': 'Leftwards Arrow',
  '↑': 'Upwards Arrow',
  '↓': 'Downwards Arrow',
  '↔': 'Left Right Arrow',
  '⚠': 'Warning Sign',
  '⚡': 'High Voltage Sign',
  '☢': 'Radioactive Sign',
  '☣': 'Biohazard Sign',
  '✓': 'Check Mark',
  '✔': 'Heavy Check Mark',
  '✕': 'Multiplication X',
  '★': 'Black Star',
  '§': 'Section Sign',
  '¶': 'Pilcrow Sign',
};

export function ensureLocalTessdata(): string[] {
  ensureVisualDirs();
  const candidates: Array<{ pkg: string; code: string }> = [
    { pkg: '@tesseract.js-data/eng', code: 'eng' },
    { pkg: '@tesseract.js-data/hin', code: 'hin' },
  ];

  for (const item of candidates) {
    try {
      const mod = require(item.pkg) as { langPath?: string };
      if (mod?.langPath) {
        const srcGz = path.join(mod.langPath, `${item.code}.traineddata.gz`);
        const dstGz = path.join(TESSDATA_DIR, `${item.code}.traineddata.gz`);
        if (fs.existsSync(srcGz) && !fs.existsSync(dstGz)) {
          fs.copyFileSync(srcGz, dstGz);
        }
      }
    } catch {
      // Optional language pack not installed
    }
  }

  return getInstalledLanguages();
}

export function getInstalledLanguages(): string[] {
  ensureVisualDirs();
  try {
    const files = fs.readdirSync(TESSDATA_DIR);
    return files
      .filter((f) => f.endsWith('.traineddata.gz') || f.endsWith('.traineddata'))
      .map((f) => f.replace(/\.traineddata(\.gz)?$/, ''))
      .sort();
  } catch {
    return [];
  }
}

export function extractEntitiesFromText(text: string): ExtractedEntities {
  const unique = (arr: string[] | null) =>
    Array.from(new Set((arr ?? []).map((s) => s.trim()).filter(Boolean))).slice(0, 80);

  const urls = unique(text.match(/https?:\/\/[^\s"'<>)\]]+/gi));
  const emails = unique(text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g));
  const dates = unique(
    text.match(
      /\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{2,4})\b/gi
    )
  );
  const phones = unique(text.match(/(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}/g));
  const identifiers = unique(
    text.match(
      /\b(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Z]{2,6}-\d{3,8}|[0-9a-fA-F]{32,64})\b/g
    )
  );
  const numbers = unique(text.match(/(?<!\w)[+-]?\d+(?:[.,]\d+)?%?(?!\w)/g));

  const specialCharSet = new Set<string>();
  const unicodeSymbols: { char: string; codepoint: string; name: string }[] = [];
  const seenSymbol = new Set<string>();

  for (const ch of Array.from(text)) {
    const cp = ch.codePointAt(0) ?? 0;
    const isAsciiAlphaNumSpace =
      (cp >= 48 && cp <= 57) ||
      (cp >= 65 && cp <= 90) ||
      (cp >= 97 && cp <= 122) ||
      cp === 32 ||
      cp === 10 ||
      cp === 13 ||
      cp === 9;
    const isDevanagari = cp >= 0x0900 && cp <= 0x097f;
    if (isAsciiAlphaNumSpace || isDevanagari) continue;

    if (/[^\w\s]/.test(ch)) {
      specialCharSet.add(ch);
    }

    if (cp > 127 || UNICODE_SYMBOL_NAMES[ch]) {
      if (!seenSymbol.has(ch)) {
        seenSymbol.add(ch);
        const hex = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
        unicodeSymbols.push({
          char: ch,
          codepoint: hex,
          name: UNICODE_SYMBOL_NAMES[ch] || `Unicode Character (${hex})`,
        });
      }
    }
  }

  return {
    numbers,
    dates,
    urls,
    emails,
    phones,
    identifiers,
    specialChars: Array.from(specialCharSet).slice(0, 40),
    unicodeSymbols: unicodeSymbols.slice(0, 50),
  };
}

export async function runLocalOcr(params: {
  imageBuffer: Buffer;
  language: string;
  psm?: number;
  variant?: string;
  scaleFactor?: number;
  originalWidth: number;
  originalHeight: number;
  offsetX?: number;
  offsetY?: number;
}): Promise<OcrResult> {
  const start = Date.now();
  const installed = ensureLocalTessdata();

  // Validate requested languages against locally installed traineddata
  const requestedParts = params.language
    .split('+')
    .map((s) => s.trim())
    .filter(Boolean);
  const validParts = requestedParts.filter((code) => installed.includes(code));
  const effectiveLang = validParts.length > 0 ? validParts.join('+') : installed[0] || 'eng';

  const psmValue = typeof params.psm === 'number' ? params.psm : PSM.AUTO;
  const scale = params.scaleFactor && params.scaleFactor > 0 ? params.scaleFactor : 1;
  const offX = params.offsetX ?? 0;
  const offY = params.offsetY ?? 0;

  const worker = await createWorker(effectiveLang, 1, {
    langPath: TESSDATA_DIR,
    gzip: true,
    cachePath: TESSDATA_DIR,
  });

  try {
    await worker.setParameters({
      tessedit_pageseg_mode: psmValue as unknown as PSM,
      preserve_interword_spaces: '1',
    });

    const result = await worker.recognize(params.imageBuffer, {}, { blocks: true });
    const data = result.data;

    const words: OcrWord[] = [];
    const lines: OcrLine[] = [];
    const paragraphs: OcrParagraph[] = [];

    const blocks = data.blocks ?? [];
    let pIdx = 0;
    let lIdx = 0;
    let wIdx = 0;

    for (const block of blocks) {
      for (const para of block.paragraphs ?? []) {
        const paraText = (para.text || '').trim();
        if (paraText) {
          paragraphs.push({
            id: `para-${pIdx}`,
            text: paraText,
            confidence: Math.round((para.confidence ?? 0) * 10) / 10,
            bbox: {
              x0: Math.round(para.bbox.x0 / scale + offX),
              y0: Math.round(para.bbox.y0 / scale + offY),
              x1: Math.round(para.bbox.x1 / scale + offX),
              y1: Math.round(para.bbox.y1 / scale + offY),
            },
          });
        }

        for (const line of para.lines ?? []) {
          const lineText = (line.text || '').trim();
          const lineWords = line.words ?? [];
          if (lineText) {
            lines.push({
              id: `line-${lIdx}`,
              text: lineText,
              confidence: Math.round((line.confidence ?? 0) * 10) / 10,
              bbox: {
                x0: Math.round(line.bbox.x0 / scale + offX),
                y0: Math.round(line.bbox.y0 / scale + offY),
                x1: Math.round(line.bbox.x1 / scale + offX),
                y1: Math.round(line.bbox.y1 / scale + offY),
              },
              wordCount: lineWords.length,
            });
          }

          for (const w of lineWords) {
            const clean = (w.text || '').trim();
            if (!clean) continue;
            const conf = Math.round((w.confidence ?? 0) * 10) / 10;
            const uncertain = conf < 60;
            words.push({
              id: `word-${wIdx++}`,
              text: clean,
              confidence: conf,
              uncertain,
              bbox: {
                x0: Math.round(w.bbox.x0 / scale + offX),
                y0: Math.round(w.bbox.y0 / scale + offY),
                x1: Math.round(w.bbox.x1 / scale + offX),
                y1: Math.round(w.bbox.y1 / scale + offY),
              },
              language: effectiveLang,
              engine: 'Tesseract OCR (local WASM)',
              status: uncertain ? 'uncertain' : 'detected',
              lineIndex: lIdx,
              paragraphIndex: pIdx,
            });
          }
          lIdx += 1;
        }
        pIdx += 1;
      }
    }

    const fullText = (data.text || '').trim();
    const uncertainWordCount = words.filter((w) => w.uncertain).length;
    const meanConfidence =
      words.length > 0
        ? Math.round((words.reduce((acc, w) => acc + w.confidence, 0) / words.length) * 10) / 10
        : Math.round((data.confidence ?? 0) * 10) / 10;

    return {
      engine: 'Tesseract OCR (tesseract.js v7 local)',
      language: effectiveLang,
      psm: Number(psmValue),
      variant: params.variant || 'original',
      fullText,
      meanConfidence,
      processingMs: Date.now() - start,
      imageWidth: params.originalWidth,
      imageHeight: params.originalHeight,
      wordCount: words.length,
      uncertainWordCount,
      words,
      lines,
      paragraphs,
      entities: extractEntitiesFromText(fullText),
      limitationNotice:
        'OCR reflects readable pixel patterns only. Words below 60% confidence are flagged as uncertain; permanently redacted, blurred beyond legibility, or nonexistent text cannot be recovered.',
    };
  } finally {
    await worker.terminate();
  }
}
