/**
 * Centralized API Base URL & Response Validation for the entire SENTOOL Ecosystem.
 *
 * Production architecture:
 * - Static hosting (e.g., GitHub Pages) only serves HTML/CSS/JS; it CANNOT run Node.js/Express.
 * - Set VITE_API_BASE_URL at build time (e.g. https://api.yourdomain.com) when Frontend and Backend
 *   are hosted on separate origins.
 * - When left unset on localhost / self-hosted Node.js / AI Studio, requests stay same-origin ("").
 */

function normalizeBaseUrl(raw: string | undefined): string {
  const cleaned = (raw || '').trim().replace(/\/+$/, '');
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return cleaned;
  } catch {
    return '';
  }
}

const CONFIGURED_API_BASE = normalizeBaseUrl(
  typeof import.meta !== 'undefined'
    ? (import.meta.env?.VITE_API_BASE_URL as string | undefined)
    : undefined
);

export function getApiBaseUrl(): string {
  return CONFIGURED_API_BASE;
}

export function getAppBasePath(): string {
  const raw =
    typeof import.meta !== 'undefined'
      ? String(import.meta.env?.BASE_URL || '/')
      : '/';
  if (!raw || raw === '/') return '/';
  return `/${raw.replace(/^\/+|\/+$/g, '')}/`;
}

export function isGitHubPagesHost(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.toLowerCase().endsWith('.github.io');
}

export function isStaticHostWithoutBackend(): boolean {
  return isGitHubPagesHost() && !CONFIGURED_API_BASE;
}

export function resolveApiUrl(path: string): string {
  if (!path) return CONFIGURED_API_BASE || '';
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return CONFIGURED_API_BASE ? `${CONFIGURED_API_BASE}${normalizedPath}` : normalizedPath;
}

export function buildPublicRouteUrl(subPath: string): string {
  const basePath = getAppBasePath();
  const cleanSub = subPath.replace(/^\/+/, '');
  const fullPath = `${basePath}${cleanSub}`;
  if (typeof window === 'undefined') return fullPath;
  return `${window.location.origin}${fullPath}`;
}

export function isHtmlLikeResponse(contentType: string, bodyText: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) return true;
  const sample = bodyText.trimStart().slice(0, 320).toLowerCase();
  return (
    sample.startsWith('<!doctype html') ||
    sample.startsWith('<html') ||
    sample.includes("there isn't a github pages site here") ||
    sample.includes('<title>404')
  );
}

export function isGitHubPagesNotFoundBody(bodyText: string): boolean {
  const lower = bodyText.slice(0, 2000).toLowerCase();
  return (
    lower.includes("there isn't a github pages site here") ||
    lower.includes('github pages')
  );
}

/**
 * Unified fetch + JSON/HTML validation wrapper for every SENTOOL API client.
 * Never surfaces raw HTML 404 pages into the UI; logs technical details to console.
 */
export async function sentoolFetch(path: string, init?: RequestInit): Promise<Response> {
  const targetUrl = resolveApiUrl(path);

  if (isStaticHostWithoutBackend() && path.startsWith('/api')) {
    const err = new Error(
      'यह वेबसाइट GitHub Pages (Static Hosting) पर चल रही है और कोई Backend API URL (VITE_API_BASE_URL) कॉन्फ़िगर नहीं है। Node.js Backend अलग से Deploy करके VITE_API_BASE_URL सेट करें।'
    );
    console.error('[SENTOOL API] GitHub Pages static host detected without VITE_API_BASE_URL:', targetUrl);
    throw err;
  }

  try {
    return await fetch(targetUrl, init);
  } catch (networkErr) {
    console.error('[SENTOOL API] Network/CORS request failed:', targetUrl, networkErr);
    throw new Error(
      CONFIGURED_API_BASE
        ? `Backend सर्वर (${CONFIGURED_API_BASE}) तक पहुंचा नहीं जा सका। कृपया जांचें कि Backend चल रहा है और CORS में यह डोमेन अनुमत है।`
        : 'Backend सर्वर से कनेक्शन नहीं हो सका। कृपया जांचें कि SENTOOL Node.js सर्वर चल रहा है।'
    );
  }
}

export async function parseJsonOrThrow<T>(
  res: Response,
  path: string,
  onAuthRequired?: (status: number, body: unknown) => void
): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();

  if (isHtmlLikeResponse(contentType, text)) {
    const ghPages = isGitHubPagesNotFoundBody(text) || isGitHubPagesHost();
    console.error('[SENTOOL API] Expected JSON but received HTML:', {
      url: resolveApiUrl(path),
      status: res.status,
      contentType,
      preview: text.slice(0, 200),
    });
    if (ghPages) {
      throw new Error(
        'Backend API के बजाय GitHub Pages का HTML 404 पेज मिला। GitHub Pages Node.js Backend नहीं चलाता — कृपया असली Backend Deploy करें और Frontend build में VITE_API_BASE_URL सेट करें।'
      );
    }
    throw new Error(
      `Backend API (${res.status}) से JSON के बजाय HTML पेज मिला। कृपया API URL (VITE_API_BASE_URL) और Hosting Rewrite Rules जांचें।`
    );
  }

  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      console.error('[SENTOOL API] Invalid JSON response:', {
        url: resolveApiUrl(path),
        status: res.status,
        preview: text.slice(0, 200),
      });
      throw new Error(`Backend से अमान्य डेटा मिला (HTTP ${res.status})।`);
    }
  }

  onAuthRequired?.(res.status, data);

  if (!res.ok) {
    const msg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: string }).error)
        : `API अनुरोध विफल हुआ (HTTP ${res.status})।`;
    throw new Error(msg);
  }

  return data as T;
}
