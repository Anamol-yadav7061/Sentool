import type {
  AudioWaveformData,
  DatasetCorrelationMatch,
  DomainIntelResult,
  EmailOrgIntelResult,
  EnrichedProvider,
  HybridSearchResponse,
  ImportedDatasetRecord,
  InvestigationItem,
  InvestigationProject,
  IpIntelResult,
  MediaFrameRecord,
  MediaVideoRecord,
  MergedVideoOcrSegment,
  ParsedPacket,
  PcapCaptureRecord,
  SocialSearchResult,
  SubtitleCue,
  TranscriptionProgressJob,
  UsernameIntelResult,
  WhisperServiceStatus,
} from '@/src/types/mediaOsint';
import type { DetectedSymbol } from '@/src/types/visual';
import { getAuthHeaders, notifyIfAuthRequired } from './authToken';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { error: text };
    }
  }
  notifyIfAuthRequired(res.status, parsed);
  if (!res.ok) {
    const msg =
      typeof parsed === 'object' && parsed !== null && 'error' in parsed
        ? String((parsed as { error: string }).error)
        : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return parsed as T;
}

export const mediaOsintApi = {
  // Video & Audio Intelligence
  mediaStatus: () =>
    apiJson<{ engine: string; ffmpeg: { ffmpeg: boolean; ffprobe: boolean; version: string | null }; maxVideoMb: number; whisper: WhisperServiceStatus }>(
      '/api/media/status'
    ),
  listVideos: () => apiJson<{ videos: MediaVideoRecord[] }>('/api/media/videos'),
  getVideo: (id: string) => apiJson<{ video: MediaVideoRecord }>(`/api/media/videos/${encodeURIComponent(id)}`),
  uploadVideoFile: async (file: File): Promise<{ video: MediaVideoRecord }> => {
    const res = await fetch('/api/media/videos/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name),
        'X-Mime-Type': file.type || 'video/mp4',
        ...getAuthHeaders(),
      },
      body: file,
    });
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as { video?: MediaVideoRecord; error?: string }) : {};
    notifyIfAuthRequired(res.status, parsed);
    if (!res.ok || !parsed.video) {
      throw new Error(parsed.error || `Upload failed (${res.status})`);
    }
    return { video: parsed.video };
  },
  deleteVideo: (id: string) =>
    apiJson<{ deleted: boolean; id: string }>(`/api/media/videos/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  extractFrames: (
    videoId: string,
    payload: {
      mode: 'manual' | 'keyframe' | 'scene' | 'range';
      timestampMs?: number;
      startMs?: number;
      endMs?: number;
      fps?: number;
      maxFrames?: number;
    }
  ) =>
    apiJson<{ extractedCount: number; frames: MediaFrameRecord[] }>(
      `/api/media/videos/${encodeURIComponent(videoId)}/extract-frames`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  ocrFrames: (
    videoId: string,
    payload: { language: string; frameIds?: string[]; startMs?: number; endMs?: number }
  ) =>
    apiJson<{ scannedFrames: number; mergedSegments: MergedVideoOcrSegment[]; frames: MediaFrameRecord[] }>(
      `/api/media/videos/${encodeURIComponent(videoId)}/ocr-frames`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  frameSymbols: (frameId: string) =>
    apiJson<{ frameId: string; symbols: DetectedSymbol[] }>(
      `/api/media/frames/${encodeURIComponent(frameId)}/symbols`,
      { method: 'POST' }
    ),
  frameDiff: (videoId: string, frameAId: string, frameBId: string) =>
    apiJson<{ dataUrl: string; meanDifference: number; changedPixelPct: number }>(
      `/api/media/videos/${encodeURIComponent(videoId)}/frame-diff`,
      { method: 'POST', body: JSON.stringify({ frameAId, frameBId }) }
    ),
  promoteFrameToVisual: (frameId: string) =>
    apiJson<{ visualImageId: string; alreadyPromoted: boolean }>(
      `/api/media/frames/${encodeURIComponent(frameId)}/promote`,
      { method: 'POST' }
    ),
  analyzeAudio: (videoId: string) =>
    apiJson<{ waveform: AudioWaveformData; subtitles: SubtitleCue[] }>(
      `/api/media/videos/${encodeURIComponent(videoId)}/audio-analyze`,
      { method: 'POST' }
    ),
  whisperStatus: () => apiJson<{ whisper: WhisperServiceStatus }>('/api/media/whisper/status'),
  saveWhisperConfig: (patch: {
    configuredUrl?: string;
    model?: string;
    serverKind?: string;
    allowCloudWhisper?: boolean;
    apiKey?: string;
    clearApiKey?: boolean;
  }) =>
    apiJson<{ whisper: WhisperServiceStatus }>('/api/media/whisper/config', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  testWhisper: () => apiJson<{ whisper: WhisperServiceStatus }>('/api/media/whisper/test', { method: 'POST' }),
  startTranscription: (videoId: string, payload: { language: 'auto' | 'en' | 'hi'; consentRemoteUpload?: boolean }) =>
    apiJson<{ job: TranscriptionProgressJob }>(`/api/media/videos/${encodeURIComponent(videoId)}/transcribe`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  transcriptionProgress: (taskId: string) =>
    apiJson<{ job: TranscriptionProgressJob }>(`/api/media/transcribe/${encodeURIComponent(taskId)}`),
  cancelTranscription: (taskId: string) =>
    apiJson<{ cancelled: boolean; job: TranscriptionProgressJob | null }>(
      `/api/media/transcribe/${encodeURIComponent(taskId)}/cancel`,
      { method: 'POST' }
    ),

  // OSINT & Providers
  lookupDomain: (domain: string) =>
    apiJson<{ lookupId: string; result: DomainIntelResult }>('/api/osint/domain', {
      method: 'POST',
      body: JSON.stringify({ domain }),
    }),
  lookupIp: (ip: string) =>
    apiJson<{ lookupId: string; result: IpIntelResult }>('/api/osint/ip', {
      method: 'POST',
      body: JSON.stringify({ ip }),
    }),
  lookupUsername: (username: string) =>
    apiJson<{ lookupId: string; result: UsernameIntelResult }>('/api/osint/username', {
      method: 'POST',
      body: JSON.stringify({ username }),
    }),
  lookupEmail: (email: string) =>
    apiJson<{ lookupId: string; result: EmailOrgIntelResult }>('/api/osint/email', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  lookupSocial: (query: string) =>
    apiJson<{ lookupId: string; result: SocialSearchResult }>('/api/osint/social', {
      method: 'POST',
      body: JSON.stringify({ query }),
    }),
  osintHistory: () =>
    apiJson<{ history: Array<{ id: string; kind: string; target: string; result: Record<string, unknown>; createdAt: string }> }>(
      '/api/osint/history'
    ),
  deleteOsintHistory: (id: string) =>
    apiJson<{ deleted: boolean }>(`/api/osint/history/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listProviders: () => apiJson<{ providers: EnrichedProvider[] }>('/api/osint/providers'),
  createProvider: (payload: {
    name: string;
    modality: string;
    endpointUrl: string;
    apiKey?: string;
    authMethod?: string;
    authHeader?: string;
    tier?: string;
    rateLimitRpm?: number;
    docsNote?: string;
  }) =>
    apiJson<{ providers: EnrichedProvider[]; createdId: string }>('/api/osint/providers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateProvider: (
    id: string,
    patch: {
      enabled?: boolean;
      endpointUrl?: string;
      apiKey?: string;
      clearApiKey?: boolean;
      authMethod?: string;
      authHeader?: string;
      tier?: string;
      rateLimitRpm?: number;
      docsNote?: string;
    }
  ) =>
    apiJson<{ provider: EnrichedProvider }>(`/api/osint/providers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  testProvider: (id: string) =>
    apiJson<{ ok: boolean; statusMsg: string; testedAt: string; provider: EnrichedProvider }>(
      `/api/osint/providers/${encodeURIComponent(id)}/test`,
      { method: 'POST' }
    ),
  deleteProvider: (id: string) =>
    apiJson<{ deleted: boolean }>(`/api/osint/providers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Hybrid Search & Datasets
  hybridSearch: (payload: {
    query: string;
    scope: 'local' | 'online' | 'hybrid';
    category?: string;
    deduplicate?: boolean;
    sortBy?: 'relevance' | 'newest' | 'source';
    page?: number;
    pageSize?: number;
  }) =>
    apiJson<HybridSearchResponse>('/api/osint/search/hybrid', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listDatasets: () => apiJson<{ datasets: ImportedDatasetRecord[] }>('/api/osint/datasets'),
  getDatasetDetail: (
    id: string,
    params?: { search?: string; sortCol?: string; sortDir?: 'asc' | 'desc'; page?: number; pageSize?: number }
  ) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.sortCol) qs.set('sortCol', params.sortCol);
    if (params?.sortDir) qs.set('sortDir', params.sortDir);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiJson<{
      dataset: Omit<ImportedDatasetRecord, 'preview'>;
      rows: { rowIndex: number; data: Record<string, unknown> }[];
      totalFiltered: number;
      page: number;
      pageSize: number;
    }>(`/api/osint/datasets/${encodeURIComponent(id)}${suffix}`);
  },
  correlateDataset: (id: string) =>
    apiJson<{
      datasetId: string;
      scannedRows: number;
      uniqueValuesChecked: number;
      matches: DatasetCorrelationMatch[];
    }>(`/api/osint/datasets/${encodeURIComponent(id)}/correlate`, { method: 'POST' }),
  importDataset: (name: string, content: string) =>
    apiJson<{ dataset: ImportedDatasetRecord }>('/api/osint/datasets', {
      method: 'POST',
      body: JSON.stringify({ name, content }),
    }),
  deleteDataset: (id: string) =>
    apiJson<{ deleted: boolean }>(`/api/osint/datasets/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Network & PCAP Intelligence
  listPcaps: () => apiJson<{ captures: PcapCaptureRecord[] }>('/api/pcap/captures'),
  getPcap: (
    id: string,
    params?: { protocol?: string; search?: string; page?: number; pageSize?: number }
  ) => {
    const qs = new URLSearchParams();
    if (params?.protocol) qs.set('protocol', params.protocol);
    if (params?.search) qs.set('search', params.search);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiJson<{
      capture: PcapCaptureRecord;
      packets: ParsedPacket[];
      totalFiltered: number;
      page: number;
      pageSize: number;
    }>(`/api/pcap/captures/${encodeURIComponent(id)}${suffix}`);
  },
  uploadPcap: async (file: File): Promise<{ capture: PcapCaptureRecord }> => {
    const res = await fetch('/api/pcap/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name),
        ...getAuthHeaders(),
      },
      body: file,
    });
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as { capture?: PcapCaptureRecord; error?: string }) : {};
    notifyIfAuthRequired(res.status, parsed);
    if (!res.ok || !parsed.capture) {
      throw new Error(parsed.error || `PCAP upload failed (${res.status})`);
    }
    return { capture: parsed.capture };
  },
  deletePcap: (id: string) =>
    apiJson<{ deleted: boolean; id: string }>(`/api/pcap/captures/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Investigation Projects
  listProjects: () => apiJson<{ projects: InvestigationProject[] }>('/api/investigations'),
  createProject: (title: string, scopeNote: string) =>
    apiJson<{ project: InvestigationProject }>('/api/investigations', {
      method: 'POST',
      body: JSON.stringify({ title, scopeNote }),
    }),
  getProject: (id: string) =>
    apiJson<{ project: InvestigationProject; items: InvestigationItem[] }>(
      `/api/investigations/${encodeURIComponent(id)}`
    ),
  updateProject: (id: string, patch: { title?: string; scopeNote?: string; status?: 'active' | 'archived' }) =>
    apiJson<{ ok: boolean }>(`/api/investigations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteProject: (id: string) =>
    apiJson<{ deleted: boolean }>(`/api/investigations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  addProjectItem: (
    projectId: string,
    payload: {
      itemType: InvestigationItem['itemType'];
      title: string;
      sourceName: string;
      sourceUrl?: string;
      collectedAt?: string;
      noteText?: string;
      payload?: Record<string, unknown>;
    }
  ) =>
    apiJson<{ item: InvestigationItem }>(`/api/investigations/${encodeURIComponent(projectId)}/items`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateProjectItem: (itemId: string, patch: { noteText?: string; linkedItemIds?: string[] }) =>
    apiJson<{ ok: boolean }>(`/api/investigations/items/${encodeURIComponent(itemId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteProjectItem: (itemId: string) =>
    apiJson<{ deleted: boolean }>(`/api/investigations/items/${encodeURIComponent(itemId)}`, { method: 'DELETE' }),
  saveInvestigationReport: (projectId: string) =>
    apiJson<{ reportId: string }>(`/api/investigations/${encodeURIComponent(projectId)}/save-report`, {
      method: 'POST',
    }),
};
