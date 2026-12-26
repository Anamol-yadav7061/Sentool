import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

export interface ApkInspectionResult {
  validStructure: boolean;
  sizeBytes: number;
  sha256: string;
  sha512: string;
  entryCount: number;
  hasAndroidManifest: boolean;
  hasClassesDex: boolean;
  hasResourcesArsc: boolean;
  signatureV1Present: boolean;
  signatureV2PlusPresent: boolean;
  signatureFiles: string[];
  packageNameHint: string | null;
  malwareScan: {
    scanner: 'clamscan' | 'builtin-static-only';
    status: 'clean' | 'flagged' | 'unavailable';
    summary: string;
  };
  securityStatus: 'checks-passed-unverified' | 'warning' | 'rejected';
  warnings: string[];
  errors: string[];
  disclaimer: string;
}

const MAX_ZIP_ENTRIES = 20_000;
const MAX_COMPRESSION_RATIO = 250;
const APK_SIG_BLOCK_MAGIC = Buffer.from('APK Sig Block 42', 'ascii');

/**
 * Computes streaming SHA-256 and SHA-512 checksums without buffering the whole APK in RAM.
 */
export async function computeFileDigests(filePath: string): Promise<{ sha256: string; sha512: string; sizeBytes: number }> {
  return new Promise((resolve, reject) => {
    const h256 = crypto.createHash('sha256');
    const h512 = crypto.createHash('sha512');
    let sizeBytes = 0;
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      sizeBytes += buf.length;
      h256.update(buf);
      h512.update(buf);
    });
    stream.on('error', reject);
    stream.on('end', () => {
      resolve({
        sha256: h256.digest('hex'),
        sha512: h512.digest('hex'),
        sizeBytes,
      });
    });
  });
}

function detectClamScan(): boolean {
  try {
    execFileSync('clamscan', ['--version'], { stdio: 'ignore', timeout: 1500 });
    return true;
  } catch {
    return false;
  }
}

function runOptionalMalwareScan(filePath: string): ApkInspectionResult['malwareScan'] {
  if (!detectClamScan()) {
    return {
      scanner: 'builtin-static-only',
      status: 'unavailable',
      summary: 'ClamAV (clamscan) is not installed on this server; only built-in APK structure & signature checks ran.',
    };
  }
  try {
    execFileSync('clamscan', ['--no-summary', '--infected', filePath], {
      stdio: 'pipe',
      timeout: 30_000,
    });
    return {
      scanner: 'clamscan',
      status: 'clean',
      summary: 'No known signatures matched by local ClamAV scan (still not a guarantee of safety).',
    };
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status;
    if (status === 1) {
      return {
        scanner: 'clamscan',
        status: 'flagged',
        summary: 'ClamAV flagged a suspicious signature in this APK. Publication blocked.',
      };
    }
    return {
      scanner: 'clamscan',
      status: 'unavailable',
      summary: 'ClamAV scan did not finish cleanly; verify manually before distribution.',
    };
  }
}

function extractPackageHintFromBytes(slice: Buffer): string | null {
  // Best-effort read of UTF-16LE ASCII-like Java package identifiers in binary AXML
  const utf16Text = slice.toString('utf16le');
  const pkgMatch = utf16Text.match(/\b([a-z][a-z0-9_]*\.[a-z][a-z0-9_]*\.[a-z0-9_.]+)\b/);
  if (pkgMatch && !pkgMatch[1].startsWith('android.') && !pkgMatch[1].startsWith('schemas.')) {
    return pkgMatch[1].slice(0, 120);
  }
  const latinText = slice.toString('latin1');
  const asciiMatch = latinText.match(/\b([a-z][a-z0-9_]*\.[a-z][a-z0-9_]*\.[a-z0-9_.]+)\b/);
  if (asciiMatch && !asciiMatch[1].startsWith('android.') && !asciiMatch[1].startsWith('schemas.')) {
    return asciiMatch[1].slice(0, 120);
  }
  return null;
}

/**
 * Inspects an Android APK strictly via binary ZIP central directory parsing,
 * APK Signing Block detection, streaming SHA-256/SHA-512, and optional ClamAV.
 * Never executes uploaded files or labels any APK "100% safe".
 */
export async function inspectApkFile(filePath: string): Promise<ApkInspectionResult> {
  const warnings: string[] = [];
  const errors: string[] = [];
  const signatureFiles: string[] = [];

  const { sha256, sha512, sizeBytes } = await computeFileDigests(filePath);
  const disclaimer =
    'Automated checks verify APK archive structure and signature markers only. SENTOOL never guarantees an APK is completely safe or free of unwanted behavior.';

  if (sizeBytes < 22) {
    return {
      validStructure: false,
      sizeBytes,
      sha256,
      sha512,
      entryCount: 0,
      hasAndroidManifest: false,
      hasClassesDex: false,
      hasResourcesArsc: false,
      signatureV1Present: false,
      signatureV2PlusPresent: false,
      signatureFiles,
      packageNameHint: null,
      malwareScan: { scanner: 'builtin-static-only', status: 'unavailable', summary: 'Skipped malformed file.' },
      securityStatus: 'rejected',
      warnings,
      errors: ['File is too small to be a valid Android APK/ZIP archive.'],
      disclaimer,
    };
  }

  const fd = fs.openSync(filePath, 'r');
  let entryCount = 0;
  let hasAndroidManifest = false;
  let hasClassesDex = false;
  let hasResourcesArsc = false;
  let signatureV1Present = false;
  let signatureV2PlusPresent = false;
  let packageNameHint: string | null = null;
  let unsafePathDetected = false;
  let suspiciousRatio = false;
  let hasCertFile = false;
  let hasSfFile = false;
  let hasManifestMf = false;

  try {
    // 1. Verify ZIP local header magic (PK\x03\x04)
    const head = Buffer.alloc(4);
    fs.readSync(fd, head, 0, 4, 0);
    if (head[0] !== 0x50 || head[1] !== 0x4b || head[2] !== 0x03 || head[3] !== 0x04) {
      errors.push('Invalid file signature: expected ZIP/APK header (PK\\x03\\x04).');
    }

    // 2. Locate End of Central Directory (EOCD) within last 65,557 bytes
    const tailLen = Math.min(sizeBytes, 65_557);
    const tailBuf = Buffer.alloc(tailLen);
    fs.readSync(fd, tailBuf, 0, tailLen, sizeBytes - tailLen);
    let eocdOffsetInTail = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (
        tailBuf[i] === 0x50 &&
        tailBuf[i + 1] === 0x4b &&
        tailBuf[i + 2] === 0x05 &&
        tailBuf[i + 3] === 0x06
      ) {
        eocdOffsetInTail = i;
        break;
      }
    }

    if (eocdOffsetInTail < 0) {
      errors.push('Malformed archive: End of Central Directory (EOCD) record not found.');
    } else {
      const totalEntries = tailBuf.readUInt16LE(eocdOffsetInTail + 10);
      const cdSize = tailBuf.readUInt32LE(eocdOffsetInTail + 12);
      const cdOffset = tailBuf.readUInt32LE(eocdOffsetInTail + 16);

      if (totalEntries > MAX_ZIP_ENTRIES) {
        errors.push(`Archive contains too many entries (${totalEntries} > ${MAX_ZIP_ENTRIES}).`);
      } else if (cdOffset + cdSize > sizeBytes) {
        errors.push('Malformed archive: central directory bounds exceed file size.');
      } else {
        // 3. Check APK Signing Block v2/v3 magic immediately before central directory
        if (cdOffset >= 24) {
          const sigTail = Buffer.alloc(24);
          fs.readSync(fd, sigTail, 0, 24, cdOffset - 24);
          if (sigTail.subarray(8, 24).equals(APK_SIG_BLOCK_MAGIC)) {
            signatureV2PlusPresent = true;
          }
        }

        // 4. Parse central directory headers safely (capped to 16 MB read)
        const readCdLen = Math.min(cdSize, 16 * 1024 * 1024);
        const cdBuf = Buffer.alloc(readCdLen);
        fs.readSync(fd, cdBuf, 0, readCdLen, cdOffset);

        let pos = 0;
        let manifestLocalOffset = -1;
        let manifestCompSize = 0;
        while (pos + 46 <= readCdLen && entryCount < MAX_ZIP_ENTRIES) {
          if (
            cdBuf[pos] !== 0x50 ||
            cdBuf[pos + 1] !== 0x4b ||
            cdBuf[pos + 2] !== 0x01 ||
            cdBuf[pos + 3] !== 0x02
          ) {
            break;
          }
          const compSize = cdBuf.readUInt32LE(pos + 20);
          const uncompSize = cdBuf.readUInt32LE(pos + 24);
          const nameLen = cdBuf.readUInt16LE(pos + 28);
          const extraLen = cdBuf.readUInt16LE(pos + 30);
          const commentLen = cdBuf.readUInt16LE(pos + 32);
          const localHeaderOff = cdBuf.readUInt32LE(pos + 42);
          const nameStart = pos + 46;
          if (nameStart + nameLen > readCdLen) break;

          const name = cdBuf.subarray(nameStart, nameStart + nameLen).toString('utf8');
          entryCount++;

          if (name.includes('..') || name.startsWith('/') || name.includes('\\')) {
            unsafePathDetected = true;
          }
          if (compSize > 0 && uncompSize / compSize > MAX_COMPRESSION_RATIO && uncompSize > 5 * 1024 * 1024) {
            suspiciousRatio = true;
          }

          if (name === 'AndroidManifest.xml') {
            hasAndroidManifest = true;
            manifestLocalOffset = localHeaderOff;
            manifestCompSize = compSize;
          } else if (name === 'classes.dex' || /^classes\d+\.dex$/.test(name)) {
            hasClassesDex = true;
          } else if (name === 'resources.arsc') {
            hasResourcesArsc = true;
          } else if (/^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(name)) {
            hasCertFile = true;
            signatureFiles.push(name);
          } else if (/^META-INF\/[^/]+\.SF$/i.test(name)) {
            hasSfFile = true;
            signatureFiles.push(name);
          } else if (/^META-INF\/MANIFEST\.MF$/i.test(name)) {
            hasManifestMf = true;
          }

          pos = nameStart + nameLen + extraLen + commentLen;
        }

        signatureV1Present = hasCertFile && hasSfFile && hasManifestMf;

        // Best-effort package name hint strictly bounded to the manifest entry payload
        if (hasAndroidManifest && manifestLocalOffset >= 0 && manifestLocalOffset + 30 < sizeBytes) {
          const lh = Buffer.alloc(30);
          fs.readSync(fd, lh, 0, 30, manifestLocalOffset);
          const fnLen = lh.readUInt16LE(26);
          const exLen = lh.readUInt16LE(28);
          const dataOff = manifestLocalOffset + 30 + fnLen + exLen;
          const cap = manifestCompSize > 0 ? manifestCompSize : 4096;
          const readLen = Math.min(4096, cap, Math.max(0, sizeBytes - dataOff));
          if (readLen > 0) {
            const slice = Buffer.alloc(readLen);
            fs.readSync(fd, slice, 0, readLen, dataOff);
            packageNameHint = extractPackageHintFromBytes(slice);
          }
        }
      }
    }
  } finally {
    fs.closeSync(fd);
  }

  if (unsafePathDetected) {
    errors.push('Rejected: archive contains unsafe path traversal entries (../ or absolute paths).');
  }
  if (!hasAndroidManifest) {
    errors.push('Missing AndroidManifest.xml — file does not appear to be a valid Android APK.');
  }
  if (!hasClassesDex) {
    warnings.push('No classes.dex entry found (unusual unless resource-only split APK).');
  }
  if (!hasResourcesArsc) {
    warnings.push('No resources.arsc entry detected.');
  }
  if (suspiciousRatio) {
    warnings.push('High compression ratio detected inside archive (possible zip-bomb anomaly).');
  }
  if (!signatureV1Present && !signatureV2PlusPresent) {
    warnings.push('No APK v1 (JAR) or v2/v3 signing block detected. Android will reject unsigned APKs.');
  }

  const malwareScan = errors.length === 0
    ? runOptionalMalwareScan(filePath)
    : { scanner: 'builtin-static-only' as const, status: 'unavailable' as const, summary: 'Skipped scan due to structural validation failure.' };

  if (malwareScan.status === 'flagged') {
    errors.push(malwareScan.summary);
  }
  if (malwareScan.status === 'unavailable' && errors.length === 0) {
    warnings.push('No server-side antivirus engine (ClamAV) ran; manual verification recommended before installing.');
  }

  const validStructure = errors.length === 0;
  let securityStatus: ApkInspectionResult['securityStatus'] = 'checks-passed-unverified';
  if (!validStructure) {
    securityStatus = 'rejected';
  } else if (warnings.length > 0 && (!signatureV1Present && !signatureV2PlusPresent || suspiciousRatio || !hasClassesDex)) {
    securityStatus = 'warning';
  }

  return {
    validStructure,
    sizeBytes,
    sha256,
    sha512,
    entryCount,
    hasAndroidManifest,
    hasClassesDex,
    hasResourcesArsc,
    signatureV1Present,
    signatureV2PlusPresent,
    signatureFiles: signatureFiles.slice(0, 10),
    packageNameHint,
    malwareScan,
    securityStatus,
    warnings,
    errors,
    disclaimer,
  };
}
