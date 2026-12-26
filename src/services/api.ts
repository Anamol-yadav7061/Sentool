import type {
  ActivityLog,
  AuthStatusResponse,
  CacheStats,
  DiagnosticHistoryEntry,
  ForensicRecord,
  HealthInfo,
  HostNetworkInterface,
  OverviewData,
  PluginSdkInfo,
  RemoteAccessToken,
  SearchModality,
  SearchProvider,
  SearchResponse,
  SearchScope,
  SentoolNotification,
  SentoolPlugin,
  SentoolReport,
  SentoolTask,
  SentoolTool,
  SystemSnapshotResponse,
  TerminalResponse,
  VaultFile,
} from '@/src/types/sentool';
import type {
  CustodyChainVerification,
  CustodyLedgerEntry,
  EvidenceVerifyResponse,
  JobsMetricsResponse,
} from '@/src/types/mediaOsint';
import { getAuthHeaders, notifyIfAuthRequired } from './authToken';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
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

export const sentoolApi = {
  health: () => request<HealthInfo>('/api/health'),
  overview: () => request<OverviewData>('/api/overview'),
  tools: (params?: { q?: string; category?: string; status?: string; favorites?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.category) qs.set('category', params.category);
    if (params?.status) qs.set('status', params.status);
    if (params?.favorites) qs.set('favorites', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ tools: SentoolTool[] }>(`/api/tools${suffix}`);
  },
  toolDetail: (id: string) =>
    request<{ tool: SentoolTool; recentTasks: SentoolTask[] }>(`/api/tools/${encodeURIComponent(id)}`),
  toggleFavorite: (id: string) =>
    request<{ tool: SentoolTool }>(`/api/tools/${encodeURIComponent(id)}/favorite`, { method: 'POST' }),
  executeTool: (id: string, input: Record<string, string>) =>
    request<{ task: SentoolTask }>(`/api/tools/${encodeURIComponent(id)}/execute`, {
      method: 'POST',
      body: JSON.stringify({ input }),
    }),
  tasks: () => request<{ tasks: SentoolTask[] }>('/api/tasks'),
  taskDetail: (id: string) => request<{ task: SentoolTask }>(`/api/tasks/${encodeURIComponent(id)}`),
  cancelTask: (id: string) =>
    request<{ task: SentoolTask }>(`/api/tasks/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  jobsMetrics: () => request<JobsMetricsResponse>('/api/jobs/metrics'),
  search: (q: string, scope: SearchScope, modality: SearchModality) => {
    const qs = new URLSearchParams({ q, scope, modality });
    return request<SearchResponse>(`/api/search?${qs.toString()}`);
  },
  providers: () => request<{ providers: SearchProvider[] }>('/api/providers'),
  updateProvider: (id: string, patch: { enabled?: boolean; endpointUrl?: string }) =>
    request<{ provider: SearchProvider }>(`/api/providers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  plugins: () => request<{ plugins: SentoolPlugin[] }>('/api/plugins'),
  pluginSdk: () => request<PluginSdkInfo>('/api/plugins/sdk'),
  installPlugin: (payload: {
    name: string;
    version?: string;
    minVersion?: string;
    author?: string;
    description: string;
    changelog?: string;
    dependencies?: string[];
    kind: 'local-transform' | 'local-http-worker';
    transform?: string;
    workerUrl?: string;
    permissions?: string[];
    inputHint?: string;
  }) =>
    request<{ plugin: SentoolPlugin }>('/api/plugins', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePlugin: (id: string, payload: { version: string; description?: string; changelog?: string }) =>
    request<{ plugin: SentoolPlugin }>(`/api/plugins/${encodeURIComponent(id)}/update`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  togglePlugin: (id: string, enabled: boolean) =>
    request<{ plugin: SentoolPlugin }>(`/api/plugins/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  executePlugin: (id: string, payload: { input?: string; pattern?: string }) =>
    request<{ pluginId: string; status: string; executedAt: string; result: Record<string, unknown> }>(
      `/api/plugins/${encodeURIComponent(id)}/execute`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  deletePlugin: (id: string) =>
    request<{ deleted: boolean }>(`/api/plugins/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  evidenceLedger: (type = 'all', limit = 120) =>
    request<{ verification: CustodyChainVerification; entries: CustodyLedgerEntry[] }>(
      `/api/evidence/ledger?type=${encodeURIComponent(type)}&limit=${limit}`
    ),
  verifyEvidence: (type: 'vault' | 'visual' | 'media' | 'pcap' | 'forensic', id: string) =>
    request<EvidenceVerifyResponse>(`/api/evidence/${encodeURIComponent(type)}/${encodeURIComponent(id)}/verify`, {
      method: 'POST',
    }),
  reports: (params?: { q?: string; category?: string; projectId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.category && params.category !== 'all') qs.set('category', params.category);
    if (params?.projectId) qs.set('projectId', params.projectId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ reports: SentoolReport[] }>(`/api/reports${suffix}`);
  },
  createReport: (payload: {
    title: string;
    summary: string;
    category: string;
    toolId?: string | null;
    taskId?: string | null;
    projectId?: string | null;
    sourceRefs?: string[];
    technicalNotes?: string;
    privacyWarning?: string;
    content: Record<string, unknown>;
    format?: SentoolReport['format'];
  }) =>
    request<{ report: SentoolReport }>('/api/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteReport: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/reports/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  activity: (level = 'all') =>
    request<{ logs: ActivityLog[] }>(`/api/activity?level=${encodeURIComponent(level)}`),
  clearActivity: () => request<{ cleared: boolean }>('/api/activity/clear', { method: 'POST' }),
  notifications: () => request<{ notifications: SentoolNotification[] }>('/api/notifications'),
  readAllNotifications: () => request<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),
  readNotification: (id: string) =>
    request<{ ok: boolean }>(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
  settings: () => request<{ settings: Record<string, string> }>('/api/settings'),
  saveSettings: (settings: Record<string, string>) =>
    request<{ settings: Record<string, string> }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ settings }),
    }),
  files: () => request<{ files: VaultFile[] }>('/api/files'),
  uploadFile: (payload: { name: string; mimeType: string; contentBase64: string }) =>
    request<{ file: VaultFile }>('/api/files', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteFile: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/files/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  cacheStats: () => request<{ stats: CacheStats }>('/api/cache/stats'),
  clearCache: () => request<{ cleared: boolean }>('/api/cache/clear', { method: 'POST' }),
  terminalExec: (command: string) =>
    request<TerminalResponse>('/api/terminal/exec', {
      method: 'POST',
      body: JSON.stringify({ command }),
    }),
  // Security & Remote Token Management
  authStatus: () => request<AuthStatusResponse>('/api/security/auth-status'),
  configurePasscode: (payload: { passcode?: string; disable?: boolean }) =>
    request<{ configured: boolean; token?: RemoteAccessToken; plainTextToken?: string }>(
      '/api/security/configure-passcode',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  loginRemote: (passcode: string, ttlHours = 24) =>
    request<{ token: RemoteAccessToken; plainTextToken: string }>('/api/security/login', {
      method: 'POST',
      body: JSON.stringify({ passcode, ttlHours }),
    }),
  listTokens: () => request<{ tokens: RemoteAccessToken[] }>('/api/security/tokens'),
  mintToken: (label: string, ttlHours = 24, scope: 'operator' | 'readonly' = 'operator') =>
    request<{ token: RemoteAccessToken; plainTextToken: string }>('/api/security/tokens', {
      method: 'POST',
      body: JSON.stringify({ label, ttlHours, scope }),
    }),
  rotateToken: (id: string, ttlHours = 24) =>
    request<{ token: RemoteAccessToken; plainTextToken: string }>(
      `/api/security/tokens/${encodeURIComponent(id)}/rotate`,
      { method: 'POST', body: JSON.stringify({ ttlHours }) }
    ),
  revokeToken: (id: string) =>
    request<{ revoked: boolean; id: string }>(`/api/security/tokens/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
    }),
  verifyBackup: () =>
    request<{
      sqliteIntegrity: string;
      sqliteHealthy: boolean;
      custody: CustodyChainVerification;
      dbFile: string;
      dbBytes: number;
      checkedAt: string;
    }>('/api/backup/verify', { method: 'POST' }),
  // Network Diagnostics
  networkInterfaces: () =>
    request<{
      interfaces: HostNetworkInterface[];
      procNetDevAvailable: boolean;
      socketsSupported: boolean;
      connections: {
        protocol: 'TCP' | 'UDP';
        localAddress: string;
        localPort: number;
        remoteAddress: string;
        remotePort: number;
        state: string;
      }[];
      socketNote: string;
      monitoringNotice: string;
    }>('/api/network/interfaces'),
  networkHistory: () => request<{ history: DiagnosticHistoryEntry[] }>('/api/network/history'),
  networkIpUtility: (input: string) =>
    request<{ kind: string; detail: Record<string, unknown> }>('/api/network/ip-utility', {
      method: 'POST',
      body: JSON.stringify({ input }),
    }),
  networkDns: (domain: string) =>
    request<{ result: Record<string, unknown> }>('/api/network/dns', {
      method: 'POST',
      body: JSON.stringify({ domain }),
    }),
  networkLatency: (host: string, port = 443) =>
    request<{ result: Record<string, unknown> }>('/api/network/latency', {
      method: 'POST',
      body: JSON.stringify({ host, port }),
    }),
  networkTls: (host: string, port = 443) =>
    request<{ result: Record<string, unknown> }>('/api/network/tls', {
      method: 'POST',
      body: JSON.stringify({ host, port }),
    }),
  networkHttp: (url: string) =>
    request<{ result: Record<string, unknown> }>('/api/network/http', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  networkPublicIp: () =>
    request<{ result: { publicIp: string; source: string; checkedAt: string } }>('/api/network/public-ip', {
      method: 'POST',
    }),
  // Digital Forensics
  forensicRecords: () => request<{ records: ForensicRecord[] }>('/api/forensics/records'),
  analyzeForensic: (payload: { vaultFileId?: string; name?: string; contentBase64?: string; custodyNote?: string }) =>
    request<{
      record: ForensicRecord;
      duplicates: { store: string; id: string; fileName: string; createdAt: string }[];
    }>('/api/forensics/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  forensicDuplicates: (id: string) =>
    request<{ sha256: string; duplicates: { store: string; id: string; fileName: string; createdAt: string }[] }>(
      `/api/forensics/records/${encodeURIComponent(id)}/duplicates`
    ),
  updateForensicNote: (id: string, custodyNote: string) =>
    request<{ record: ForensicRecord }>(`/api/forensics/records/${encodeURIComponent(id)}/note`, {
      method: 'PATCH',
      body: JSON.stringify({ custodyNote }),
    }),
  compareForensics: (payload: {
    recordIdA?: string;
    recordIdB?: string;
    nameA?: string;
    nameB?: string;
    textA?: string;
    textB?: string;
    contentBase64A?: string;
    contentBase64B?: string;
  }) =>
    request<{
      comparison: {
        fileA: { name: string; sizeBytes: number; sha256: string };
        fileB: { name: string; sizeBytes: number; sha256: string };
        identicalBytes: boolean;
        sizeDeltaBytes: number;
        firstDiffOffset: number | null;
        lineSummary: {
          linesA: number;
          linesB: number;
          onlyInACount: number;
          onlyInBCount: number;
          onlyInA: string[];
          onlyInB: string[];
        };
      };
    }>('/api/forensics/compare', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteForensic: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/forensics/records/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  // System Intelligence & Developer Toolbox
  systemInfo: () => request<SystemSnapshotResponse>('/api/system/info'),
  devXml: (xml: string) =>
    request<{ valid: boolean; formatted: string; rootTag: string | null; elementCount: number; error?: string }>(
      '/api/dev/xml',
      { method: 'POST', body: JSON.stringify({ xml }) }
    ),
  devYaml: (yaml: string) =>
    request<{ valid: boolean; parsed: Record<string, unknown> | unknown[]; lineCount: number; error?: string }>(
      '/api/dev/yaml',
      { method: 'POST', body: JSON.stringify({ yaml }) }
    ),
  devRandom: (count = 4, byteLength = 24) =>
    request<{ uuids: string[]; tokensHex: string[]; tokensBase64Url: string[] }>('/api/dev/crypto-random', {
      method: 'POST',
      body: JSON.stringify({ count, byteLength }),
    }),
  devHttpInspect: (url: string) =>
    request<{ result: Record<string, unknown> }>('/api/dev/http-inspect', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  devGithubRepo: (repo: string) =>
    request<{
      repository: {
        fullName: string;
        description: string | null;
        htmlUrl: string;
        language: string | null;
        stars: number;
        forks: number;
        openIssues: number;
        license: string | null;
        defaultBranch: string;
        updatedAt: string;
      };
      releases: { id: number; tagName: string; name: string; publishedAt: string; prerelease: boolean; htmlUrl: string }[];
      commits: { sha: string; message: string; author: string; date: string; htmlUrl: string }[];
    }>(`/api/dev/github/repo?repo=${encodeURIComponent(repo)}`),
};
