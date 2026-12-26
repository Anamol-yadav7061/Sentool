import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

export const DATA_ROOT = path.resolve(process.cwd(), 'data');
export const VAULT_DIR = path.resolve(DATA_ROOT, 'vault');
export const MEDIA_DIR = path.resolve(DATA_ROOT, 'media');
export const PCAP_DIR = path.resolve(DATA_ROOT, 'pcap');
export const FORENSICS_DIR = path.resolve(DATA_ROOT, 'forensics');
export const TMP_DIR = path.resolve(DATA_ROOT, 'tmp');
const PROVIDER_KEY_FILE = path.resolve(DATA_ROOT, '.provider.key');

export function ensureDataDirectories(): void {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  fs.mkdirSync(VAULT_DIR, { recursive: true });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  fs.mkdirSync(PCAP_DIR, { recursive: true });
  fs.mkdirSync(FORENSICS_DIR, { recursive: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });
}

export function cleanupStaleTempFiles(maxAgeMs = 30 * 60 * 1000): number {
  ensureDataDirectories();
  let removed = 0;
  const now = Date.now();
  try {
    for (const entry of fs.readdirSync(TMP_DIR)) {
      const p = resolveInsideDir(TMP_DIR, entry);
      const stat = fs.statSync(p);
      if (now - stat.mtimeMs >= maxAgeMs) {
        fs.rmSync(p, { recursive: true, force: true });
        removed++;
      }
    }
  } catch {
    // ignore cleanup edge cases
  }
  return removed;
}

export function setFileReadOnly(filePath: string): boolean {
  try {
    fs.chmodSync(filePath, 0o444);
    return true;
  } catch {
    return false;
  }
}

export function unlinkReadOnlyFile(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  try {
    fs.chmodSync(filePath, 0o644);
  } catch {
    // ignore chmod failure on unsupported filesystems
  }
  fs.unlinkSync(filePath);
}

function getProviderCipherKey(): Buffer {
  const envSecret = process.env.SENTOOL_PROVIDER_SECRET;
  if (envSecret && envSecret.trim().length > 0) {
    return crypto.createHash('sha256').update(envSecret.trim()).digest();
  }
  ensureDataDirectories();
  if (fs.existsSync(PROVIDER_KEY_FILE)) {
    const hex = fs.readFileSync(PROVIDER_KEY_FILE, 'utf8').trim();
    if (/^[a-fA-F0-9]{64}$/.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
  }
  const fresh = crypto.randomBytes(32);
  fs.writeFileSync(PROVIDER_KEY_FILE, fresh.toString('hex'), { mode: 0o600 });
  return fresh;
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscode(passcode: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  try {
    const salt = parts[0];
    const expected = Buffer.from(parts[1], 'hex');
    const actual = crypto.scryptSync(passcode, salt, 64);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function isLoopbackAddress(rawAddress: string | undefined): boolean {
  if (!rawAddress) return false;
  const normalized = rawAddress.trim().toLowerCase();
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1' ||
    normalized === 'localhost'
  );
}

export function encryptSecret(plainText: string): string {
  const clean = plainText.trim();
  if (!clean) return '';
  const key = getProviderCipherKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(stored: string): string {
  if (!stored) return '';
  const parts = stored.split(':');
  if (parts.length !== 3) return '';
  try {
    const key = getProviderCipherKey();
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const payload = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(payload), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecretHint(plainText: string): string {
  const clean = plainText.trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

export function isLoopbackHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function resolveInsideDir(baseDir: string, targetName: string): string {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, targetName);
  if (!resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error('Access denied: resolved path escapes storage directory.');
  }
  return resolved;
}

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(String(rawName || 'file'));
  const cleaned = base
    .replace(/[^\w.\- ()]/g, '_')
    .replace(/\.{2,}/g, '.')
    .trim()
    .slice(0, 120);
  return cleaned.length > 0 ? cleaned : 'unnamed_file';
}

export function sha256Buffer(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export async function hashFileReadOnly(filePath: string): Promise<{ sha256: string; sha512: string; sizeBytes: number }> {
  return await new Promise((resolve, reject) => {
    const h256 = crypto.createHash('sha256');
    const h512 = crypto.createHash('sha512');
    let sizeBytes = 0;
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      sizeBytes += buf.byteLength;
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

export function computeDigests(input: string) {
  const buf = Buffer.from(input, 'utf8');
  return {
    bytes: buf.byteLength,
    md5: crypto.createHash('md5').update(buf).digest('hex'),
    sha1: crypto.createHash('sha1').update(buf).digest('hex'),
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    sha512: crypto.createHash('sha512').update(buf).digest('hex'),
  };
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  const ver = net.isIP(ip);
  if (ver === 4) {
    const oct = ip.split('.').map(Number);
    if (oct.length !== 4 || oct.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = oct;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT RFC 6598
    if (a === 169 && b === 254) return true; // Link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918
    if (a === 192 && b === 168) return true; // RFC 1918
    if (a === 192 && b === 0 && oct[2] === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmark
    return false;
  }
  if (ver === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIp(mapped);
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
          return isPrivateOrReservedIp(ipv4);
        }
      }
      return true;
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
    if (/^fe[89ab]/.test(ip)) return true; // Link-local fe80::/10
    if (ip.startsWith('ff')) return true; // Multicast
    return false;
  }
  return true;
}

export function isValidOutboundHttpUrl(rawUrl: string): { valid: boolean; reason?: string } {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, reason: 'Only http and https schemes are allowed.' };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, reason: 'Embedded credentials in outbound URLs are blocked.' };
    }
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal' ||
      host === '0.0.0.0' ||
      host === '::1'
    ) {
      return { valid: false, reason: 'Private, loopback, and metadata addresses are blocked.' };
    }
    if (net.isIP(host) && isPrivateOrReservedIp(host)) {
      return { valid: false, reason: 'Private, loopback, CGNAT, or reserved IP targets are blocked.' };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'Invalid URL syntax.' };
  }
}

export async function assertSafeOutboundUrl(
  rawUrl: string,
  options?: { allowLoopback?: boolean }
): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Blocked unsafe URL scheme (only http/https permitted).');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded URL credentials are blocked.');
  }
  if (options?.allowLoopback && isLoopbackHttpUrl(rawUrl)) {
    return parsed;
  }
  const syntax = isValidOutboundHttpUrl(rawUrl);
  if (!syntax.valid) {
    throw new Error(syntax.reason || 'Blocked outbound target.');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error(`Blocked direct private/reserved IP (${host}).`);
    }
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true }).catch(() => {
    throw new Error(`DNS resolution failed for ${host}.`);
  });
  if (resolved.length === 0) {
    throw new Error(`No DNS records resolved for ${host}.`);
  }
  for (const rec of resolved) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(`SSRF blocked: ${host} resolved to private/reserved IP (${rec.address}).`);
    }
  }
  return parsed;
}

export async function safeFetch(
  rawUrl: string,
  init?: RequestInit & { timeoutMs?: number; maxBytes?: number; allowLoopback?: boolean }
): Promise<globalThis.Response> {
  const timeoutMs = init?.timeoutMs ?? 6000;
  const maxRedirects = 3;
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertSafeOutboundUrl(currentUrl, { allowLoopback: init?.allowLoopback });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Outbound request timed out.')), timeoutMs);
    try {
      const resp = await fetch(currentUrl, {
        ...init,
        redirect: 'manual',
        signal: init?.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal,
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) return resp;
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }
      const cl = Number(resp.headers.get('content-length') || 0);
      const maxBytes = init?.maxBytes ?? 5 * 1024 * 1024;
      if (Number.isFinite(cl) && cl > maxBytes) {
        throw new Error(`Remote response exceeded max limit (${maxBytes} bytes).`);
      }
      return resp;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Exceeded maximum safe HTTP redirect hops.');
}

export function parseIpv4Cidr(cidr: string) {
  const trimmed = cidr.trim();
  const parts = trimmed.split('/');
  if (parts.length !== 2) {
    throw new Error('Expected CIDR format such as 192.168.1.0/24');
  }
  const ipStr = parts[0].trim();
  const prefix = Number(parts[1].trim());
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    throw new Error('CIDR prefix length must be an integer between 0 and 32.');
  }
  const octets = ipStr.split('.').map((o) => Number(o));
  if (
    octets.length !== 4 ||
    octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255 || Number.isNaN(o))
  ) {
    throw new Error('IPv4 address must contain four octets between 0 and 255.');
  }

  const ipInt =
    (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0);
  const mask = prefix === 0 ? 0 : ((0xffffffff << (32 - prefix)) >>> 0);
  const network = (ipInt & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const totalAddresses = Math.pow(2, 32 - prefix);
  const usableHosts =
    prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(0, totalAddresses - 2);
  const firstUsable = prefix >= 31 ? network : (network + 1) >>> 0;
  const lastUsable = prefix >= 31 ? broadcast : (broadcast - 1) >>> 0;

  const toIp = (n: number) =>
    [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');

  const isPrivate =
    octets[0] === 10 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168);
  const isLoopback = octets[0] === 127;

  return {
    input: trimmed,
    networkAddress: toIp(network),
    broadcastAddress: toIp(broadcast),
    subnetMask: toIp(mask),
    wildcardMask: toIp(~mask >>> 0),
    firstUsable: toIp(firstUsable),
    lastUsable: toIp(lastUsable),
    totalAddresses,
    usableHosts,
    prefix,
    scope: isLoopback ? 'Loopback' : isPrivate ? 'Private (RFC 1918)' : 'Public / Special',
  };
}

export function decodeJwtUnverified(token: string) {
  const clean = token.trim().replace(/^Bearer\s+/i, '');
  const parts = clean.split('.');
  if (parts.length < 2 || parts.length > 3) {
    throw new Error('Token does not match JWT 2- or 3-segment dot-separated format.');
  }
  const decodeSegment = (segment: string) => {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLength);
    return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
  };

  const header = decodeSegment(parts[0]);
  const payload = decodeSegment(parts[1]);
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === 'number' ? payload.exp : null;
  const iat = typeof payload.iat === 'number' ? payload.iat : null;

  return {
    header,
    payload,
    signaturePresent: parts.length === 3 && parts[2].length > 0,
    signatureVerified: false,
    issuedAtIso: iat ? new Date(iat * 1000).toISOString() : null,
    expiresAtIso: exp ? new Date(exp * 1000).toISOString() : null,
    isExpired: exp ? exp < nowSec : null,
    notice: 'Structural decode only. Signature verification is not performed without a trusted key.',
  };
}

export function analyzePasswordEntropy(password: string) {
  const len = password.length;
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^a-zA-Z0-9]/.test(password);
  let pool = 0;
  if (hasLower) pool += 26;
  if (hasUpper) pool += 26;
  if (hasDigit) pool += 10;
  if (hasSymbol) pool += 32;
  const entropyBits = len > 0 && pool > 0 ? Math.round(len * Math.log2(pool) * 10) / 10 : 0;
  const uniqueChars = new Set(password.split('')).size;
  const hasRepeatRun = /(.)\1{2,}/.test(password);

  let classification = 'Weak';
  if (entropyBits >= 80 && len >= 14) classification = 'Strong';
  else if (entropyBits >= 56 && len >= 10) classification = 'Moderate';
  else if (entropyBits >= 36) classification = 'Fair';

  const recommendations: string[] = [];
  if (len < 12) recommendations.push('Use at least 12 characters.');
  if (!hasUpper) recommendations.push('Add uppercase letters.');
  if (!hasLower) recommendations.push('Add lowercase letters.');
  if (!hasDigit) recommendations.push('Add numeric digits.');
  if (!hasSymbol) recommendations.push('Add punctuation or symbols.');
  if (hasRepeatRun) recommendations.push('Avoid three or more repeated characters in sequence.');

  return {
    length: len,
    uniqueCharacters: uniqueChars,
    characterPoolSize: pool,
    entropyBits,
    classification,
    classes: { lower: hasLower, upper: hasUpper, digits: hasDigit, symbols: hasSymbol },
    recommendations,
    note: 'Password is evaluated in memory and never stored in logs or task output.',
  };
}

export function extractIocs(text: string) {
  const ipv4Regex = /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g;
  const urlRegex = /https?:\/\/[^\s"'<>)\]]+/gi;
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const sha256Regex = /\b[a-fA-F0-9]{64}\b/g;
  const sha1Regex = /\b[a-fA-F0-9]{40}\b/g;
  const md5Regex = /\b[a-fA-F0-9]{32}\b/g;
  const domainRegex = /\b(?:[a-zA-Z0-9-]+\.)+(?:com|net|org|io|dev|edu|gov|info|co|uk|de|ru|cn|xyz|app|ai)\b/gi;

  const unique = (matches: string[] | null) =>
    Array.from(new Set((matches ?? []).map((m) => m.trim()))).slice(0, 100);

  const ipv4 = unique(text.match(ipv4Regex));
  const urls = unique(text.match(urlRegex));
  const emails = unique(text.match(emailRegex));
  const sha256 = unique(text.match(sha256Regex));
  const sha1 = unique(text.match(sha1Regex));
  const md5 = unique(text.match(md5Regex));
  const domains = unique(text.match(domainRegex)).filter(
    (d) => !emails.some((e) => e.toLowerCase().endsWith(`@${d.toLowerCase()}`))
  );

  return {
    totalIndicators:
      ipv4.length + urls.length + emails.length + sha256.length + sha1.length + md5.length + domains.length,
    ipv4,
    domains,
    urls,
    emails,
    hashes: { md5, sha1, sha256 },
  };
}
