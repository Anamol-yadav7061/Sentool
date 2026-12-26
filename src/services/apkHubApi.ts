import type {
  ApkAppDetail,
  ApkAppSummary,
  ApkHubUser,
  ApkMeOverview,
  ApkSecurityReport,
} from '@/src/types/apkHub';

// Keep custom session token strictly in JS memory (never localStorage/sessionStorage).
let apkHubSessionToken = '';

export function setApkHubToken(token: string) {
  apkHubSessionToken = token.trim();
}

export function getApkHubToken(): string {
  return apkHubSessionToken;
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    ...(init?.body instanceof ArrayBuffer || init?.body instanceof Blob
      ? {}
      : { 'Content-Type': 'application/json' }),
    ...(apkHubSessionToken ? { Authorization: `Bearer ${apkHubSessionToken}` } : {}),
    ...((init?.headers as Record<string, string>) || {}),
  };

  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { error: text };
    }
  }
  if (!res.ok) {
    const msg =
      typeof (parsed as { error?: unknown })?.error === 'string'
        ? (parsed as { error: string }).error
        : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return parsed as T;
}

export const apkHubApi = {
  config: () =>
    reqJson<{
      categories: string[];
      maxUploadBytes: number;
      defaultQuotaBytes: number;
      storageBackend: string;
      storageIsolatedOutsideRepo: boolean;
    }>('/api/apk-hub/config'),

  listApps: (q = '', category = 'All', sort = 'recent') => {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (category && category !== 'All') qs.set('category', category);
    if (sort) qs.set('sort', sort);
    return reqJson<{ apps: ApkAppSummary[]; categories: string[] }>(
      `/api/apk-hub/apps?${qs.toString()}`
    );
  },

  getApp: (slug: string) =>
    reqJson<{ app: ApkAppDetail }>(`/api/apk-hub/apps/${encodeURIComponent(slug)}`),

  reportApp: (slug: string, reason: string, details: string) =>
    reqJson<{ ok: boolean; reportId: string }>(
      `/api/apk-hub/apps/${encodeURIComponent(slug)}/report`,
      { method: 'POST', body: JSON.stringify({ reason, details }) }
    ),

  getQr: (url: string) =>
    reqJson<{ dataUrl: string; url: string }>(
      `/api/apk-hub/qr?url=${encodeURIComponent(url)}`
    ),

  register: (email: string, displayName: string, password: string) =>
    reqJson<{ token: string; user: ApkHubUser }>('/api/apk-hub/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, displayName, password }),
    }),

  login: (email: string, password: string) =>
    reqJson<{ token: string; user: ApkHubUser }>('/api/apk-hub/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  logout: () =>
    reqJson<{ ok: boolean }>('/api/apk-hub/auth/logout', { method: 'POST' }),

  me: () => reqJson<{ user: ApkHubUser }>('/api/apk-hub/auth/me'),

  updateProfile: (displayName: string) =>
    reqJson<{ user: ApkHubUser }>('/api/apk-hub/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ displayName }),
    }),

  overview: () => reqJson<ApkMeOverview>('/api/apk-hub/me/overview'),

  updateApp: (
    appId: string,
    payload: Partial<{ name: string; summary: string; description: string; category: string; isPublic: boolean }>
  ) =>
    reqJson<{ app: ApkAppSummary }>(`/api/apk-hub/apps/${encodeURIComponent(appId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteApp: (appId: string) =>
    reqJson<{ ok: boolean }>(`/api/apk-hub/apps/${encodeURIComponent(appId)}`, {
      method: 'DELETE',
    }),

  deleteVersion: (appId: string, versionId: string) =>
    reqJson<{ ok: boolean }>(
      `/api/apk-hub/apps/${encodeURIComponent(appId)}/versions/${encodeURIComponent(versionId)}`,
      { method: 'DELETE' }
    ),

  uploadMedia: (appId: string, kind: 'icon' | 'screenshot', contentBase64: string) =>
    reqJson<{ url?: string; screenshot?: { id: string; url: string; sortOrder: number } }>(
      `/api/apk-hub/apps/${encodeURIComponent(appId)}/media`,
      { method: 'POST', body: JSON.stringify({ kind, contentBase64 }) }
    ),

  /**
   * Resumable chunked APK upload with live progress callback.
   */
  uploadApkChunked: async (
    file: File,
    meta: {
      targetAppId?: string;
      name?: string;
      packageName?: string;
      summary?: string;
      description?: string;
      category?: string;
      versionName: string;
      versionCode: number;
      changelog: string;
      isPublic?: boolean;
      authorizedDistribution: boolean;
    },
    onProgress: (pct: number, sentBytes: number, totalBytes: number) => void
  ): Promise<{ app: ApkAppSummary; inspection: ApkSecurityReport; publicUrl: string }> => {
    const initRes = await reqJson<{
      uploadId: string;
      receivedBytes: number;
      totalSizeBytes: number;
      recommendedChunkBytes: number;
    }>('/api/apk-hub/uploads/init', {
      method: 'POST',
      body: JSON.stringify({
        fileName: file.name,
        totalSizeBytes: file.size,
        targetAppId: meta.targetAppId,
      }),
    });

    const chunkSize = Math.min(initRes.recommendedChunkBytes || 2 * 1024 * 1024, 4 * 1024 * 1024);
    let offset = initRes.receivedBytes;
    while (offset < file.size) {
      const end = Math.min(offset + chunkSize, file.size);
      const sliceBuf = await file.slice(offset, end).arrayBuffer();
      const patchRes = await reqJson<{ receivedBytes: number }>(
        `/api/apk-hub/uploads/${encodeURIComponent(initRes.uploadId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Upload-Offset': String(offset),
          },
          body: sliceBuf,
        }
      );
      offset = patchRes.receivedBytes;
      onProgress(Math.round((offset / file.size) * 100), offset, file.size);
    }

    return reqJson(`/api/apk-hub/uploads/${encodeURIComponent(initRes.uploadId)}/complete`, {
      method: 'POST',
      body: JSON.stringify(meta),
    });
  },
};
