import type {
  DetectedSymbol,
  EnhancementOptions,
  EnhancementPreset,
  OcrComparisonEntry,
  OcrResult,
  PixelRegion,
  RegionAnalysisResult,
  VisualImageRecord,
  VisualTextSearchResponse,
} from '@/src/types/visual';
import { getAuthHeaders, notifyIfAuthRequired } from './authToken';

async function vRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  notifyIfAuthRequired(res.status, data);
  if (!res.ok) {
    const msg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: string }).error)
        : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const visualApi = {
  status: () =>
    vRequest<{
      engine: string;
      ocrEngine: string;
      installedLanguages: string[];
      supportedFormats: string[];
      libraries: Record<string, boolean>;
    }>('/api/visual/status'),

  listImages: () => vRequest<{ images: VisualImageRecord[] }>('/api/visual/images'),

  getImage: (id: string) => vRequest<{ image: VisualImageRecord }>(`/api/visual/images/${encodeURIComponent(id)}`),

  uploadImages: (files: { name: string; mimeType: string; contentBase64: string }[]) =>
    vRequest<{ images: VisualImageRecord[] }>('/api/visual/images/upload', {
      method: 'POST',
      body: JSON.stringify({ files }),
    }),

  deleteImage: (id: string) =>
    vRequest<{ deleted: boolean; id: string }>(`/api/visual/images/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  revealGps: (id: string) =>
    vRequest<{ gps: { present: boolean; latitude: number | null; longitude: number | null; altitude: number | null } }>(
      `/api/visual/images/${encodeURIComponent(id)}/reveal-gps`,
      { method: 'POST' }
    ),

  enhancePreview: (id: string, preset: EnhancementPreset, options?: Partial<EnhancementOptions>) =>
    vRequest<{
      preset: EnhancementPreset;
      width: number;
      height: number;
      scaleFactor: number;
      dataUrl: string;
    }>(`/api/visual/images/${encodeURIComponent(id)}/enhance`, {
      method: 'POST',
      body: JSON.stringify({ preset, options }),
    }),

  runOcr: (
    id: string,
    params: {
      language: string;
      psm?: number;
      preset: EnhancementPreset;
      options?: Partial<EnhancementOptions>;
      region?: PixelRegion;
    }
  ) =>
    vRequest<{ ocr: OcrResult; enhancedDataUrl: string; taskId: string }>(
      `/api/visual/images/${encodeURIComponent(id)}/ocr`,
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    ),

  compareOcr: (id: string, language: string, psm = 3) =>
    vRequest<{ comparisons: OcrComparisonEntry[]; taskId: string }>(
      `/api/visual/images/${encodeURIComponent(id)}/ocr-compare`,
      {
        method: 'POST',
        body: JSON.stringify({ language, psm }),
      }
    ),

  detectSymbols: (id: string) =>
    vRequest<{ symbols: DetectedSymbol[] }>(`/api/visual/images/${encodeURIComponent(id)}/symbols`, {
      method: 'POST',
    }),

  analyzeRegion: (
    id: string,
    params: {
      region: PixelRegion;
      language?: string;
      preset?: EnhancementPreset;
      runOcr?: boolean;
      runSymbols?: boolean;
      label?: string;
    }
  ) =>
    vRequest<RegionAnalysisResult>(`/api/visual/images/${encodeURIComponent(id)}/region`, {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  visualDiff: (id: string, params: { compareImageId?: string; preset?: EnhancementPreset }) =>
    vRequest<{
      dataUrl: string;
      meanDifference: number;
      changedPixelPct: number;
      width: number;
      height: number;
      targetLabel: string;
    }>(`/api/visual/images/${encodeURIComponent(id)}/diff`, {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  history: (id: string) =>
    vRequest<{
      analyses: Array<{
        id: string;
        analysis_type: string;
        variant: string;
        summary: string;
        created_at: string;
      }>;
      regions: Array<{
        id: string;
        x: number;
        y: number;
        width: number;
        height: number;
        label: string;
        summary: {
          meanLuminance: number;
          ocrText: string;
          symbolCount: number;
        };
        createdAt: string;
      }>;
    }>(`/api/visual/images/${encodeURIComponent(id)}/history`),

  searchText: (params: {
    query: string;
    mode: string;
    scope: 'local' | 'online' | 'hybrid';
    siteFilter?: string;
    language?: string;
    consentToExternalSearch: boolean;
  }) =>
    vRequest<VisualTextSearchResponse>('/api/visual/search-text', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  saveReport: (id: string, title?: string, includeGps = false) =>
    vRequest<{ reportId: string }>(`/api/visual/images/${encodeURIComponent(id)}/save-report`, {
      method: 'POST',
      body: JSON.stringify({ title, includeGps }),
    }),
};
