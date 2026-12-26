export type ToolCategory =
  | 'OSINT'
  | 'Cybersecurity'
  | 'Digital Forensics'
  | 'Network'
  | 'Media & OCR'
  | 'Developer'
  | 'System';

export type ToolStatus = 'ready' | 'planned' | 'adapter-required';

export type ToolRuntime =
  | 'local-node'
  | 'browser-local'
  | 'tauri-rust'
  | 'python-fastapi'
  | 'ffmpeg'
  | 'local-ocr'
  | 'external-provider';

export type PlatformId =
  | 'windows'
  | 'macos'
  | 'linux'
  | 'android'
  | 'ios'
  | 'web'
  | 'localhost';

export type PermissionId =
  | 'filesystem:read'
  | 'filesystem:write'
  | 'network:outbound'
  | 'network:passive'
  | 'process:exec'
  | 'clipboard:read'
  | 'media:decode'
  | 'ocr:local'
  | 'system:info';

export type SearchScope = 'local' | 'online' | 'hybrid';

export type SearchModality =
  | 'all'
  | 'tool'
  | 'report'
  | 'activity'
  | 'file'
  | 'image'
  | 'video'
  | 'domain'
  | 'ip'
  | 'username'
  | 'website'
  | 'document'
  | 'dataset';

export type NavSection =
  | 'dashboard'
  | 'visual'
  | 'media'
  | 'osint'
  | 'network'
  | 'forensics'
  | 'devtools'
  | 'system'
  | 'investigations'
  | 'apkhub'
  | 'search'
  | 'tools'
  | 'terminal'
  | 'favorites'
  | 'activity'
  | 'reports'
  | 'vault'
  | 'plugins'
  | 'notifications'
  | 'settings'
  | 'docs';

export interface ToolInputField {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'password';
  placeholder?: string;
  required?: boolean;
  defaultValue?: string;
  options?: { label: string; value: string }[];
  helpText?: string;
}

export interface SentoolTool {
  id: string;
  name: string;
  category: ToolCategory;
  version: string;
  description: string;
  status: ToolStatus;
  runtime: ToolRuntime;
  isFavorite: boolean;
  platforms: PlatformId[];
  permissions: PermissionId[];
  executionCount: number;
  lastUsedAt: string | null;
  requiresNetwork: boolean;
  docSummary: string;
  inputSchema: ToolInputField[];
}

export type TaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface SentoolTask {
  id: string;
  toolId: string;
  toolName: string;
  title: string;
  status: TaskStatus;
  progress: number;
  mode: string;
  input: Record<string, string>;
  output: Record<string, unknown> | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface SentoolReport {
  id: string;
  title: string;
  summary: string;
  category: string;
  toolId: string | null;
  taskId: string | null;
  projectId?: string | null;
  sourceRefs?: string[];
  technicalNotes?: string;
  privacyWarning?: string;
  content: Record<string, unknown>;
  format: 'json' | 'markdown' | 'html' | 'csv' | 'txt' | 'pdf';
  createdAt: string;
}

export interface PluginManifest {
  kind: 'builtin' | 'local-transform' | 'local-http-worker';
  transform?: 'extract-iocs' | 'hash-bundle' | 'base64-encode' | 'base64-decode' | 'cidr-summary' | 'regex-filter';
  workerUrl?: string;
  inputHint?: string;
}

export interface SentoolPlugin {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  enabled: boolean;
  permissions: PermissionId[];
  runtime: ToolRuntime;
  manifest?: PluginManifest;
  minVersion?: string;
  dependencies?: string[];
  changelog?: string;
  compatible?: boolean;
  installedAt: string;
}

export interface SentoolNotification {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  isRead: boolean;
  createdAt: string;
}

export interface ActivityLog {
  id: number;
  level: 'info' | 'warning' | 'error';
  category: string;
  event: string;
  detail: string;
  toolId: string | null;
  createdAt: string;
}

export interface SearchProvider {
  id: string;
  name: string;
  modality: Exclude<SearchModality, 'all' | 'tool' | 'report' | 'activity' | 'file'>;
  scope: 'online' | 'local';
  enabled: boolean;
  endpointUrl: string;
  requiresApiKey: boolean;
  status: 'unconfigured' | 'ready' | 'disabled';
  note: string;
}

export interface LocalSearchResult {
  id: string;
  sourceType: 'tool' | 'report' | 'activity' | 'file' | 'doc' | 'dataset';
  sourceId: string;
  title: string;
  snippet: string;
  category: string;
  updatedAt: string;
}

export interface SearchResponse {
  query: string;
  scope: SearchScope;
  modality: SearchModality;
  localResults: LocalSearchResult[];
  onlineStatus: {
    executed: boolean;
    message: string;
    configuredProviders: SearchProvider[];
    unconfiguredProviders: SearchProvider[];
  };
}

export interface VaultFile {
  id: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
}

export interface HealthInfo {
  status: 'ok' | 'degraded';
  app: string;
  version: string;
  uptimeSeconds: number;
  nodeVersion: string;
  platform: string;
  arch: string;
  boundHost: string;
  boundPort: number;
  database: {
    engine: string;
    file: string;
    ok: boolean;
    tableCount: number;
  };
  memory: {
    rssBytes: number;
    heapUsedBytes: number;
    heapTotalBytes: number;
  };
  adapters: {
    id: string;
    name: string;
    available: boolean;
    mode: string;
    note: string;
  }[];
  timestamp: string;
}

export interface OverviewData {
  health: HealthInfo;
  counts: {
    toolsTotal: number;
    toolsReady: number;
    toolsPlanned: number;
    favorites: number;
    activeTasks: number;
    totalTasks: number;
    reports: number;
    pluginsEnabled: number;
    pluginsTotal: number;
    unreadNotifications: number;
    vaultFiles: number;
  };
  recentTools: SentoolTool[];
  favoriteTools: SentoolTool[];
  activeTasks: SentoolTask[];
  recentTasks: SentoolTask[];
  recentReports: SentoolReport[];
  plugins: SentoolPlugin[];
  recentActivity: ActivityLog[];
}

export interface TerminalResponse {
  command: string;
  output: string;
  level: 'normal' | 'error' | 'info';
  timestamp: string;
}

export interface CacheStats {
  sqliteBytes: number;
  vaultBytes: number;
  vaultFiles: number;
  activityRows: number;
  taskRows: number;
  indexRows: number;
}

export interface AuthStatusResponse {
  envTokenConfigured: boolean;
  passcodeConfigured: boolean;
  activeDbTokens: number;
  protected: boolean;
  isLoopback: boolean;
  authenticated: boolean;
  enforceLocalAuth: boolean;
  tempFilesCleanedOnBoot: boolean;
}

export interface RemoteAccessToken {
  id: string;
  label: string;
  tokenPrefix: string;
  scope: 'operator' | 'readonly';
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  expired?: boolean;
  active: boolean;
}

export interface PluginSdkInfo {
  sdkVersion: string;
  platformVersion: string;
  supportedKinds: string[];
  declarativeTransforms: string[];
  allowedPermissions: string[];
  isolationModel: string[];
  manifestExample: Record<string, unknown>;
}

export interface ForensicRecord {
  id: string;
  vaultFileId: string | null;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  sha512: string;
  md5: string;
  sha1: string;
  signatureType: string;
  mimeGuess: string;
  detection: {
    signatureType: string;
    mimeGuess: string;
    extensionHint: string;
    magicHex: string;
    extensionMatchesSignature: boolean;
    isTextReadable: boolean;
    entropyBitsPerByte: number;
  };
  metadata: {
    exif: Record<string, unknown> | null;
    pdf: Record<string, unknown> | null;
    structured: Record<string, unknown> | null;
    textPreview: string;
  };
  archive: {
    entries: {
      fileName: string;
      compressionMethod: number;
      compressedSize: number;
      uncompressedSize: number;
      crc32: string;
      encrypted: boolean;
    }[];
    totalEntries: number;
    totalCompressed: number;
    totalUncompressed: number;
    suspiciousRatioWarning: boolean;
    ooxmlDocumentType: string | null;
    ooxmlCoreMeta: Record<string, string> | null;
  } | null;
  logSummary: {
    totalLines: number;
    analyzedLines: number;
    severities: { errors: number; warnings: number; info: number };
    topIps: { ip: string; count: number }[];
    httpStatuses: { status: string; count: number }[];
    firstTimestamp: string | null;
    lastTimestamp: string | null;
  } | null;
  timeline: { timestamp: string; source: string; detail: string }[];
  integrityStatus: string;
  custodyNote: string;
  readOnlyPreserved: boolean;
  createdAt: string;
}

export interface HostNetworkInterface {
  name: string;
  addresses: {
    address: string;
    family: 'IPv4' | 'IPv6';
    netmask: string;
    cidr: string | null;
    internal: boolean;
    mac: string;
  }[];
  rxBytes: number | null;
  txBytes: number | null;
  rxPackets: number | null;
  txPackets: number | null;
  rxErrors: number | null;
  txErrors: number | null;
}

export interface DiagnosticHistoryEntry {
  id: string;
  kind: string;
  target: string;
  summary: string;
  latencyMs: number | null;
  createdAt: string;
}

export interface SystemSnapshotResponse {
  host: {
    platform: string;
    arch: string;
    hostname: string;
    distroName: string;
    kernelRelease: string;
    uptimeSeconds: number;
    nodeVersion: string;
    loadAvg: number[];
    cpuModel: string;
    cpuCores: number;
    memory: { totalBytes: number; freeBytes: number; usedBytes: number; usedPct: number };
    storage: { filesystem: string; mount: string; totalKb: number; usedKb: number; availableKb: number; usePct: string }[];
    interfaces: { name: string; addresses: string[]; rxBytes: number | null; txBytes: number | null }[];
    processes: { pid: number; command: string; cpuPct: string; memPct: string }[];
    services: { available: boolean; entries: string[]; note: string };
    packages: { available: boolean; countSampled: number; entries: string[]; note: string };
  };
  platformProfiles: {
    id: string;
    name: string;
    activeOnThisHost: boolean;
    supportedModules: string[];
    permissionsRequired: string[];
    notes: string;
  }[];
  collectedAt: string;
}

