import crypto from 'node:crypto';
import zlib from 'node:zlib';
import path from 'node:path';
import exifr from 'exifr';

export const MAX_FORENSIC_BYTES = 25 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 1500;
const MAX_XML_INFLATE_BYTES = 512 * 1024;

export interface FileSignatureDetection {
  signatureType: string;
  mimeGuess: string;
  extensionHint: string;
  magicHex: string;
  extensionMatchesSignature: boolean;
  isTextReadable: boolean;
  entropyBitsPerByte: number;
}

export function detectFileSignature(buf: Buffer, fileName: string): FileSignatureDetection {
  const magicHex = buf.subarray(0, 16).toString('hex').toUpperCase();
  const ext = path.extname(fileName || '').toLowerCase().replace(/^\./, '');

  let signatureType = 'Unknown Binary';
  let mimeGuess = 'application/octet-stream';
  let extensionHint = 'bin';
  let expectedExts: string[] = [];
  let isTextReadable = false;

  const startsWithHex = (hex: string) => magicHex.startsWith(hex.toUpperCase());
  const asciiHead = buf.subarray(0, 32).toString('ascii');

  if (startsWithHex('25504446')) {
    signatureType = 'PDF Document (%PDF)';
    mimeGuess = 'application/pdf';
    extensionHint = 'pdf';
    expectedExts = ['pdf'];
  } else if (startsWithHex('89504E470D0A1A0A')) {
    signatureType = 'PNG Image';
    mimeGuess = 'image/png';
    extensionHint = 'png';
    expectedExts = ['png'];
  } else if (startsWithHex('FFD8FF')) {
    signatureType = 'JPEG Image';
    mimeGuess = 'image/jpeg';
    extensionHint = 'jpg';
    expectedExts = ['jpg', 'jpeg'];
  } else if (startsWithHex('47494638')) {
    signatureType = 'GIF Image';
    mimeGuess = 'image/gif';
    extensionHint = 'gif';
    expectedExts = ['gif'];
  } else if (asciiHead.startsWith('RIFF') && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    signatureType = 'WEBP Image';
    mimeGuess = 'image/webp';
    extensionHint = 'webp';
    expectedExts = ['webp'];
  } else if (asciiHead.startsWith('RIFF') && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
    signatureType = 'WAV Audio';
    mimeGuess = 'audio/wav';
    extensionHint = 'wav';
    expectedExts = ['wav'];
  } else if (startsWithHex('424D')) {
    signatureType = 'BMP Bitmap Image';
    mimeGuess = 'image/bmp';
    extensionHint = 'bmp';
    expectedExts = ['bmp'];
  } else if (startsWithHex('49492A00') || startsWithHex('4D4D002A')) {
    signatureType = 'TIFF Image';
    mimeGuess = 'image/tiff';
    extensionHint = 'tif';
    expectedExts = ['tif', 'tiff'];
  } else if (startsWithHex('504B0304') || startsWithHex('504B0506')) {
    signatureType = 'ZIP Archive / OOXML Container';
    mimeGuess = 'application/zip';
    extensionHint = 'zip';
    expectedExts = ['zip', 'docx', 'xlsx', 'pptx', 'jar', 'apk', 'odt'];
  } else if (startsWithHex('1F8B08')) {
    signatureType = 'GZIP Compressed Archive';
    mimeGuess = 'application/gzip';
    extensionHint = 'gz';
    expectedExts = ['gz', 'tgz'];
  } else if (startsWithHex('377ABCAF271C')) {
    signatureType = '7-Zip Archive';
    mimeGuess = 'application/x-7z-compressed';
    extensionHint = '7z';
    expectedExts = ['7z'];
  } else if (startsWithHex('7F454C46')) {
    signatureType = 'ELF Executable / Shared Object';
    mimeGuess = 'application/x-elf';
    extensionHint = 'elf';
    expectedExts = ['elf', 'so', 'bin', ''];
  } else if (startsWithHex('4D5A')) {
    signatureType = 'Windows PE / MZ Executable';
    mimeGuess = 'application/vnd.microsoft.portable-executable';
    extensionHint = 'exe';
    expectedExts = ['exe', 'dll', 'sys', 'bin'];
  } else if (asciiHead.startsWith('SQLite format 3')) {
    signatureType = 'SQLite 3 Database';
    mimeGuess = 'application/vnd.sqlite3';
    extensionHint = 'db';
    expectedExts = ['db', 'sqlite', 'sqlite3'];
  } else if (startsWithHex('D4C3B2A1') || startsWithHex('A1B2C3D4') || startsWithHex('4D3CB2A1') || startsWithHex('0A0D0D0A')) {
    signatureType = 'Packet Capture (PCAP / PCAPNG)';
    mimeGuess = 'application/vnd.tcpdump.pcap';
    extensionHint = startsWithHex('0A0D0D0A') ? 'pcapng' : 'pcap';
    expectedExts = ['pcap', 'pcapng', 'cap'];
  } else if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    signatureType = 'ISO Base Media / MP4 Video';
    mimeGuess = 'video/mp4';
    extensionHint = 'mp4';
    expectedExts = ['mp4', 'm4v', 'mov', 'm4a'];
  } else if (startsWithHex('494433')) {
    signatureType = 'MP3 Audio (ID3v2)';
    mimeGuess = 'audio/mpeg';
    extensionHint = 'mp3';
    expectedExts = ['mp3'];
  } else {
    // Check UTF-8 text readability
    const sample = buf.subarray(0, Math.min(buf.byteLength, 4096));
    let nonPrintable = 0;
    for (let i = 0; i < sample.length; i++) {
      const b = sample[i];
      if (b === 0 || (b < 0x20 && b !== 9 && b !== 10 && b !== 13)) nonPrintable++;
    }
    if (sample.length > 0 && nonPrintable / sample.length < 0.03) {
      isTextReadable = true;
      const trimmed = sample.toString('utf8').trimStart();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        signatureType = 'JSON / Structured Text';
        mimeGuess = 'application/json';
        extensionHint = 'json';
        expectedExts = ['json', 'jsonl', 'txt'];
      } else if (trimmed.startsWith('<?xml') || trimmed.startsWith('<svg') || trimmed.startsWith('<html') || trimmed.startsWith('<!doctype')) {
        signatureType = 'XML / HTML Markup';
        mimeGuess = 'text/xml';
        extensionHint = 'xml';
        expectedExts = ['xml', 'html', 'htm', 'svg', 'plist'];
      } else {
        signatureType = 'UTF-8 Plain Text / Log / CSV';
        mimeGuess = 'text/plain';
        extensionHint = 'txt';
        expectedExts = ['txt', 'log', 'csv', 'tsv', 'md', 'yaml', 'yml', 'ini', 'conf', 'js', 'ts', 'py', ''];
      }
    }
  }

  // Shannon entropy bits/byte
  const counts = new Uint32Array(256);
  const sampleLen = Math.min(buf.byteLength, 256 * 1024);
  for (let i = 0; i < sampleLen; i++) counts[buf[i]]++;
  let entropy = 0;
  for (let i = 0; i < 256; i++) {
    if (counts[i] === 0) continue;
    const p = counts[i] / sampleLen;
    entropy -= p * Math.log2(p);
  }

  return {
    signatureType,
    mimeGuess,
    extensionHint,
    magicHex,
    extensionMatchesSignature: expectedExts.length === 0 ? true : expectedExts.includes(ext),
    isTextReadable,
    entropyBitsPerByte: Math.round(entropy * 1000) / 1000,
  };
}

export function extractPdfMetadata(buf: Buffer) {
  const sample = buf.subarray(0, Math.min(buf.byteLength, 2 * 1024 * 1024)).toString('latin1');
  const versionMatch = sample.match(/^%PDF-(\d+\.\d+)/);
  const grab = (key: string) => {
    const m = sample.match(new RegExp(`/${key}\\s*\\(([^)]{1,240})\\)`));
    return m ? m[1].replace(/\\([()\\])/g, '$1').trim() : null;
  };
  const pageMatches = sample.match(/\/Type\s*\/Page\b(?!s)/g);
  return {
    pdfVersion: versionMatch ? versionMatch[1] : null,
    estimatedPages: pageMatches ? pageMatches.length : null,
    encrypted: /\/Encrypt\b/.test(sample),
    javascriptMarkers: /\/JavaScript\b|\/JS\b/.test(sample),
    title: grab('Title'),
    author: grab('Author'),
    creator: grab('Creator'),
    producer: grab('Producer'),
    creationDate: grab('CreationDate'),
    modDate: grab('ModDate'),
  };
}

export interface ZipEntryMeta {
  fileName: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  crc32: string;
  encrypted: boolean;
}

export function inspectZipArchive(buf: Buffer): {
  entries: ZipEntryMeta[];
  totalEntries: number;
  totalCompressed: number;
  totalUncompressed: number;
  suspiciousRatioWarning: boolean;
  ooxmlDocumentType: string | null;
  ooxmlCoreMeta: Record<string, string> | null;
} {
  // Locate End of Central Directory record (0x06054b50) from end of file
  const minPos = Math.max(0, buf.byteLength - 65558);
  let eocdOffset = -1;
  for (let i = buf.byteLength - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Could not find ZIP End-of-Central-Directory record.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries: ZipEntryMeta[] = [];
  let totalCompressed = 0;
  let totalUncompressed = 0;
  let suspiciousRatioWarning = totalEntries > MAX_ZIP_ENTRIES;

  let ptr = cdOffset;
  let count = 0;
  while (ptr + 46 <= buf.byteLength && count < MAX_ZIP_ENTRIES) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const flags = buf.readUInt16LE(ptr + 8);
    const method = buf.readUInt16LE(ptr + 10);
    const crc = buf.readUInt32LE(ptr + 16).toString(16).padStart(8, '0').toUpperCase();
    const compSize = buf.readUInt32LE(ptr + 20);
    const uncompSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);
    const fileName = buf.subarray(ptr + 46, Math.min(buf.byteLength, ptr + 46 + nameLen)).toString('utf8');

    totalCompressed += compSize;
    totalUncompressed += uncompSize;
    if (compSize > 0 && uncompSize / compSize > 100) {
      suspiciousRatioWarning = true;
    }

    entries.push({
      fileName,
      compressionMethod: method,
      compressedSize: compSize,
      uncompressedSize: uncompSize,
      crc32: crc,
      encrypted: Boolean(flags & 0x1),
    });

    ptr += 46 + nameLen + extraLen + commentLen;
    count++;

    // Safely inspect docProps/core.xml metadata if present and small (<512 KB)
    if (
      fileName === 'docProps/core.xml' &&
      uncompSize <= MAX_XML_INFLATE_BYTES &&
      localHeaderOffset + 30 <= buf.byteLength &&
      buf.readUInt32LE(localHeaderOffset) === 0x04034b50
    ) {
      try {
        const lNameLen = buf.readUInt16LE(localHeaderOffset + 26);
        const lExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
        const slice = buf.subarray(dataStart, dataStart + compSize);
        let xmlText = '';
        if (method === 0) xmlText = slice.toString('utf8');
        else if (method === 8) xmlText = zlib.inflateRawSync(slice, { maxOutputLength: MAX_XML_INFLATE_BYTES }).toString('utf8');
        if (xmlText) {
          const readTag = (tag: string) => {
            const m = xmlText.match(new RegExp(`<(?:[a-z]+:)?${tag}[^>]*>([^<]{1,240})</(?:[a-z]+:)?${tag}>`, 'i'));
            return m ? m[1].trim() : '';
          };
          (entries as unknown as { __coreMeta?: Record<string, string> }).__coreMeta = {
            title: readTag('title'),
            creator: readTag('creator'),
            lastModifiedBy: readTag('lastModifiedBy'),
            created: readTag('created'),
            modified: readTag('modified'),
          };
        }
      } catch {
        // skip corrupted XML metadata cleanly
      }
    }
  }

  let ooxmlDocumentType: string | null = null;
  if (entries.some((e) => e.fileName.startsWith('word/'))) ooxmlDocumentType = 'Microsoft Word (.docx)';
  else if (entries.some((e) => e.fileName.startsWith('xl/'))) ooxmlDocumentType = 'Microsoft Excel (.xlsx)';
  else if (entries.some((e) => e.fileName.startsWith('ppt/'))) ooxmlDocumentType = 'Microsoft PowerPoint (.pptx)';
  else if (entries.some((e) => e.fileName === 'AndroidManifest.xml')) ooxmlDocumentType = 'Android Package (.apk)';
  else if (entries.some((e) => e.fileName === 'META-INF/MANIFEST.MF')) ooxmlDocumentType = 'Java Archive (.jar)';

  const ooxmlCoreMeta = (entries as unknown as { __coreMeta?: Record<string, string> }).__coreMeta ?? null;

  return {
    entries: entries.slice(0, 200),
    totalEntries,
    totalCompressed,
    totalUncompressed,
    suspiciousRatioWarning,
    ooxmlDocumentType,
    ooxmlCoreMeta,
  };
}

export function analyzeLogContent(text: string) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const sample = lines.slice(0, 10_000);

  let errors = 0;
  let warnings = 0;
  let info = 0;
  const ipCounts = new Map<string, number>();
  const statusCounts = new Map<string, number>();
  const timestamps: string[] = [];

  const ipv4Rx = /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g;
  const isoTsRx = /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b/;
  const httpStatusRx = /\s([1-5]\d{2})\s/;

  for (const line of sample) {
    const upper = line.toUpperCase();
    if (upper.includes('ERROR') || upper.includes('CRITICAL') || upper.includes('FATAL') || upper.includes('FAIL')) errors++;
    else if (upper.includes('WARN')) warnings++;
    else info++;

    const ips = line.match(ipv4Rx);
    if (ips) {
      for (const ip of ips) ipCounts.set(ip, (ipCounts.get(ip) || 0) + 1);
    }
    const tsMatch = line.match(isoTsRx);
    if (tsMatch && timestamps.length < 25) timestamps.push(tsMatch[0]);
    const stMatch = line.match(httpStatusRx);
    if (stMatch) {
      statusCounts.set(stMatch[1], (statusCounts.get(stMatch[1]) || 0) + 1);
    }
  }

  return {
    totalLines: lines.length,
    analyzedLines: sample.length,
    severities: { errors, warnings, info },
    topIps: Array.from(ipCounts.entries())
      .map(([ip, count]) => ({ ip, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15),
    httpStatuses: Array.from(statusCounts.entries())
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count),
    firstTimestamp: timestamps[0] ?? null,
    lastTimestamp: timestamps[timestamps.length - 1] ?? null,
  };
}

export function analyzeStructuredData(text: string, mimeGuess: string) {
  const trimmed = text.trim();
  if (!trimmed) return null;

  if (mimeGuess === 'application/json' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const isArray = Array.isArray(parsed);
      return {
        kind: 'json',
        valid: true,
        topType: isArray ? 'array' : typeof parsed,
        itemCount: isArray ? parsed.length : parsed && typeof parsed === 'object' ? Object.keys(parsed).length : 1,
        keys:
          !isArray && parsed && typeof parsed === 'object'
            ? Object.keys(parsed).slice(0, 40)
            : isArray && parsed[0] && typeof parsed[0] === 'object'
              ? Object.keys(parsed[0] as object).slice(0, 40)
              : [],
      };
    } catch (err) {
      return {
        kind: 'json',
        valid: false,
        error: err instanceof Error ? err.message : 'Invalid JSON syntax',
      };
    }
  }

  const lines = trimmed.split(/\r?\n/);
  if (lines.length >= 2 && (lines[0].includes(',') || lines[0].includes('\t'))) {
    const delimiter = lines[0].includes(',') ? ',' : '\t';
    const headers = lines[0].split(delimiter).map((h) => h.trim());
    return {
      kind: 'delimited',
      delimiter: delimiter === '\t' ? 'TAB' : 'COMMA',
      columnCount: headers.length,
      headers: headers.slice(0, 30),
      rowCountEstimate: Math.max(0, lines.length - 1),
    };
  }
  return null;
}

export async function analyzeForensicBuffer(buf: Buffer, fileName: string) {
  const signature = detectFileSignature(buf, fileName);
  const digests = {
    md5: crypto.createHash('md5').update(buf).digest('hex'),
    sha1: crypto.createHash('sha1').update(buf).digest('hex'),
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    sha512: crypto.createHash('sha512').update(buf).digest('hex'),
  };

  let exifMetadata: Record<string, unknown> | null = null;
  if (signature.mimeGuess.startsWith('image/')) {
    try {
      const parsed = (await exifr.parse(buf, { tiff: true, exif: true, gps: true })) as Record<string, unknown> | undefined;
      if (parsed) exifMetadata = parsed;
    } catch {
      exifMetadata = null;
    }
  }

  const pdfMetadata = signature.mimeGuess === 'application/pdf' ? extractPdfMetadata(buf) : null;
  const archiveInspection = signature.mimeGuess === 'application/zip' ? inspectZipArchive(buf) : null;

  let textPreview = '';
  let logSummary: ReturnType<typeof analyzeLogContent> | null = null;
  let structuredSummary: ReturnType<typeof analyzeStructuredData> = null;

  if (signature.isTextReadable) {
    const text = buf.subarray(0, Math.min(buf.byteLength, 2 * 1024 * 1024)).toString('utf8');
    textPreview = text.slice(0, 4000);
    logSummary = analyzeLogContent(text);
    structuredSummary = analyzeStructuredData(text, signature.mimeGuess);
  } else {
    // Extract readable ASCII strings for binary triage
    const matches = buf.subarray(0, Math.min(buf.byteLength, 512 * 1024)).toString('latin1').match(/[\x20-\x7e]{6,}/g);
    textPreview = (matches ?? []).slice(0, 80).join('\n').slice(0, 3000);
  }

  const timeline: { timestamp: string; source: string; detail: string }[] = [
    {
      timestamp: new Date().toISOString(),
      source: 'Forensic Ingest',
      detail: `${fileName} (${buf.byteLength} bytes) hashed read-only`,
    },
  ];
  if (pdfMetadata?.creationDate) {
    timeline.push({ timestamp: pdfMetadata.creationDate, source: 'PDF CreationDate', detail: pdfMetadata.title || fileName });
  }
  if (archiveInspection?.ooxmlCoreMeta?.created) {
    timeline.push({ timestamp: archiveInspection.ooxmlCoreMeta.created, source: 'OOXML Created', detail: fileName });
  }
  if (logSummary?.firstTimestamp) {
    timeline.push({ timestamp: logSummary.firstTimestamp, source: 'Log Earliest Entry', detail: 'First timestamped event' });
  }
  if (logSummary?.lastTimestamp && logSummary.lastTimestamp !== logSummary.firstTimestamp) {
    timeline.push({ timestamp: logSummary.lastTimestamp, source: 'Log Latest Entry', detail: 'Last timestamped event' });
  }

  return {
    digests,
    signature,
    metadata: {
      exif: exifMetadata,
      pdf: pdfMetadata,
      structured: structuredSummary,
      textPreview,
    },
    archiveInspection,
    logSummary,
    timeline,
  };
}

export function compareTwoBuffers(bufA: Buffer, nameA: string, bufB: Buffer, nameB: string) {
  const shaA = crypto.createHash('sha256').update(bufA).digest('hex');
  const shaB = crypto.createHash('sha256').update(bufB).digest('hex');
  const identicalBytes = shaA === shaB;

  let firstDiffOffset: number | null = null;
  const minLen = Math.min(bufA.byteLength, bufB.byteLength);
  for (let i = 0; i < minLen; i++) {
    if (bufA[i] !== bufB[i]) {
      firstDiffOffset = i;
      break;
    }
  }
  if (firstDiffOffset === null && bufA.byteLength !== bufB.byteLength) {
    firstDiffOffset = minLen;
  }

  const linesA = bufA.subarray(0, 256 * 1024).toString('utf8').split(/\r?\n/).slice(0, 400);
  const linesB = bufB.subarray(0, 256 * 1024).toString('utf8').split(/\r?\n/).slice(0, 400);
  const setA = new Set(linesA);
  const setB = new Set(linesB);

  const onlyInA = linesA.filter((l) => l.length > 0 && !setB.has(l)).slice(0, 50);
  const onlyInB = linesB.filter((l) => l.length > 0 && !setA.has(l)).slice(0, 50);

  return {
    fileA: { name: nameA, sizeBytes: bufA.byteLength, sha256: shaA },
    fileB: { name: nameB, sizeBytes: bufB.byteLength, sha256: shaB },
    identicalBytes,
    sizeDeltaBytes: bufB.byteLength - bufA.byteLength,
    firstDiffOffset,
    lineSummary: {
      linesA: linesA.length,
      linesB: linesB.length,
      onlyInACount: onlyInA.length,
      onlyInBCount: onlyInB.length,
      onlyInA,
      onlyInB,
    },
  };
}
