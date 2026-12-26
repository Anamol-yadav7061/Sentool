import type { DetectedSymbol, OcrResult } from './visual';

export interface VideoStreamInfo {
  index: number;
  codecName: string;
  codecLongName: string;
  width: number;
  height: number;
  fps: number;
  bitRate: number | null;
  pixFmt: string | null;
}

export interface AudioStreamInfo {
  index: number;
  codecName: string;
  codecLongName: string;
  sampleRate: number | null;
  channels: number | null;
  channelLayout: string | null;
  bitRate: number | null;
  language: string | null;
}

export interface SubtitleStreamInfo {
  index: number;
  codecName: string;
  language: string | null;
  title: string | null;
}

export interface VideoMetadata {
  containerFormat: string;
  containerLongName: string;
  durationSec: number;
  sizeBytes: number;
  overallBitRate: number | null;
  creationTime: string | null;
  encoder: string | null;
  tags: Record<string, string>;
  videoStreams: VideoStreamInfo[];
  audioStreams: AudioStreamInfo[];
  subtitleStreams: SubtitleStreamInfo[];
}

export interface VideoIntegrityCheck {
  ok: boolean;
  ffprobeErrors: string[];
  hasVideoStream: boolean;
  hasAudioStream: boolean;
  hasEmbeddedSubtitles: boolean;
  notes: string[];
}

export interface SubtitleCue {
  id: string;
  streamIndex: number;
  language: string;
  startMs: number;
  endMs: number;
  text: string;
}

export interface AudioWaveformData {
  hasAudio: boolean;
  sampleRate: number;
  channels: number;
  codec: string | null;
  durationSec: number;
  peaks: number[]; // 120 normalized 0..100 amplitude bars
  extractedAudioAvailable: boolean;
}

export interface TranscriptSegment {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  confidence: number | null;
  language: string;
  source: 'embedded-subtitle' | 'local-whisper' | 'remote-whisper-consented';
}

export interface TranscriptResult {
  engine: string;
  model: string;
  language: string;
  source: 'embedded-subtitle' | 'local-whisper' | 'remote-whisper-consented';
  generatedAt: string;
  segmentCount: number;
  segments: TranscriptSegment[];
  fullText: string;
  warnings: string[];
}

export interface MediaFrameRecord {
  id: string;
  videoId: string;
  timestampMs: number;
  mode: 'manual' | 'keyframe' | 'scene' | 'range';
  dhash: string;
  duplicateOfId: string | null;
  ocr: OcrResult | null;
  symbols: DetectedSymbol[];
  promotedVisualId: string | null;
  createdAt: string;
}

export interface MergedVideoOcrSegment {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  frameIds: string[];
  meanConfidence: number;
  uncertain: boolean;
  repeatCount: number;
}

export interface MediaVideoRecord {
  id: string;
  fileName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  codecSummary: string;
  sha256: string;
  sha512: string;
  metadata: VideoMetadata | null;
  integrity: VideoIntegrityCheck | null;
  subtitles: SubtitleCue[];
  waveform: AudioWaveformData | null;
  transcript: TranscriptResult | null;
  frames: MediaFrameRecord[];
  createdAt: string;
}

export interface WhisperServiceStatus {
  configuredUrl: string;
  model: string;
  serverKind: string;
  isLoopback: boolean;
  allowCloudWhisper: boolean;
  hasApiKey: boolean;
  available: boolean;
  detectedBackend: string;
  installedModels: string[];
  latencyMs: number | null;
  error: string | null;
  setupGuide: {
    summary: string;
    privacyRule: string;
    recommendedModels: { name: string; languages: string; ramNote: string }[];
    commands: { title: string; command: string }[];
  };
}

export interface TranscriptionProgressJob {
  taskId: string;
  videoId: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  stage: string;
  progress: number;
  chunksCompleted: number;
  totalChunks: number;
  language: string;
  error: string | null;
}

// OSINT & Providers
export interface DomainIntelResult {
  domain: string;
  collectedAt: string;
  dns: {
    a: string[];
    aaaa: string[];
    mx: { exchange: string; priority: number }[];
    ns: string[];
    txt: string[];
    cname: string[];
    soa: Record<string, string | number> | null;
  };
  emailSecurity: {
    spfRecord: string | null;
    spfValid: boolean;
    dmarcRecord: string | null;
    dmarcPolicy: string | null;
    dkimSelectorsFound: { selector: string; host: string; record: string }[];
  };
  tls: {
    available: boolean;
    subjectCN: string | null;
    issuerOrg: string | null;
    validFrom: string | null;
    validTo: string | null;
    daysRemaining: number | null;
    fingerprint256: string | null;
    sanCount: number;
    sanSample: string[];
    error: string | null;
  };
  http: {
    reachable: boolean;
    finalUrl: string | null;
    statusCode: number | null;
    serverHeader: string | null;
    poweredBy: string | null;
    title: string | null;
    technologies: string[];
    securityHeaders: { name: string; value: string | null; present: boolean }[];
    error: string | null;
  };
  rdap: {
    available: boolean;
    registrar: string | null;
    status: string[];
    events: { action: string; date: string }[];
    nameservers: string[];
    rawHandle: string | null;
    error: string | null;
  };
  certTransparency: {
    available: boolean;
    subdomains: string[];
    issuers: string[];
    certCount: number;
    error: string | null;
  };
  availabilityHint: string;
  publicThreatIntel?: {
    source: string;
    status: 'queried' | 'unavailable' | 'rate-limited' | 'error';
    summary: string;
    referenceUrl: string;
    urlCount?: number;
  }[];
  limitations: string[];
}

export interface IpIntelResult {
  ip: string;
  ipVersion: 4 | 6;
  scope: 'public' | 'private-or-reserved';
  collectedAt: string;
  reversePtr: string[];
  asn: {
    number: string | null;
    bgpPrefix: string | null;
    countryCode: string | null;
    registry: string | null;
    allocatedDate: string | null;
    asName: string | null;
    source: string;
  };
  rdap: {
    available: boolean;
    networkName: string | null;
    handle: string | null;
    cidr: string | null;
    country: string | null;
    orgName: string | null;
    error: string | null;
  };
  shodanInternetDb?: {
    available: boolean;
    ports: number[];
    cpes: string[];
    hostnames: string[];
    tags: string[];
    vulns: string[];
    error: string | null;
  };
  ripeStat?: {
    available: boolean;
    asns: string[];
    prefix: string | null;
    error: string | null;
  };
  approximateLocation: {
    available: boolean;
    country: string | null;
    region: string | null;
    city: string | null;
    isp: string | null;
    org: string | null;
    latitude: number | null;
    longitude: number | null;
    source: string;
    accuracyNotice: string;
  };
  reputation: {
    provider: string;
    status: 'queried' | 'unconfigured' | 'error' | 'skipped-private';
    summary: string;
    score: number | null;
    details: Record<string, unknown> | null;
  }[];
  limitations: string[];
}

export interface UsernameIntelResult {
  username: string;
  collectedAt: string;
  variations: string[];
  github: {
    found: boolean;
    login: string | null;
    name: string | null;
    bio: string | null;
    company: string | null;
    location: string | null;
    blog: string | null;
    publicRepos: number;
    followers: number;
    following: number;
    createdAt: string | null;
    avatarUrl: string | null;
    htmlUrl: string | null;
    repositories: {
      name: string;
      fullName: string;
      description: string | null;
      language: string | null;
      stars: number;
      url: string;
      updatedAt: string;
    }[];
    error: string | null;
  };
  platformChecks: {
    platform: string;
    profileUrl: string;
    status: 'exists' | 'available-or-not-found' | 'rate-limited' | 'error';
    httpStatus: number | null;
    method: string;
    note: string;
  }[];
  externalToolHandoffs?: {
    name: string;
    url: string;
    note: string;
  }[];
  limitations: string[];
}

export interface EmailOrgIntelResult {
  email: string;
  syntaxValid: boolean;
  localPart: string;
  domain: string;
  disposableHint: boolean;
  collectedAt: string;
  mxRecords: { exchange: string; priority: number }[];
  spfRecord: string | null;
  dmarcRecord: string | null;
  dkimSelectorsFound?: { selector: string; host: string; record: string }[];
  organization: {
    rdapHandle: string | null;
    registrar: string | null;
    websiteTitle: string | null;
    tlsOrg: string | null;
    tlsSubjectCN: string | null;
  };
  breachCheck: {
    status: 'configured-ok' | 'unconfigured' | 'not-found' | 'error';
    provider: string;
    breaches: { name: string; title: string; breachDate: string; dataClasses: string[] }[];
    note: string;
  };
  officialHandoffs?: {
    name: string;
    url: string;
    note: string;
  }[];
  limitations: string[];
}

export interface SocialPlatformHandoff {
  platform: string;
  handleOrQuery: string;
  profileUrl: string;
  searchUrl: string;
  mode: 'public-api-verified' | 'browser-handoff';
  status: 'found' | 'not-found' | 'handoff-only' | 'rate-limited' | 'error';
  summary: string;
  checkedAt: string;
}

export interface SocialSearchResult {
  query: string;
  collectedAt: string;
  platforms: SocialPlatformHandoff[];
  limitations: string[];
}

export interface EnrichedProvider {
  id: string;
  name: string;
  modality: string;
  scope: 'online' | 'local';
  enabled: boolean;
  endpointUrl: string;
  requiresApiKey: boolean;
  status: string;
  note: string;
  authMethod: 'none' | 'bearer' | 'header' | 'query';
  authHeader: string;
  hasApiKey: boolean;
  keyHint: string;
  tier: 'free' | 'paid' | 'freemium';
  rateLimitRpm: number;
  supportedTypes: string[];
  lastTestedAt: string | null;
  lastTestStatus: string | null;
  docsNote: string;
}

export interface HybridSearchItem {
  id: string;
  title: string;
  description: string;
  source: string;
  sourceScope: 'local' | 'online';
  category: string;
  url: string | null;
  localRef: { section: string; id: string } | null;
  timestamp: string;
  matchType: 'exact' | 'partial' | 'related';
  confidence: number | null;
  provider: string;
  dedupKey: string;
}

export interface HybridSearchResponse {
  query: string;
  scope: 'local' | 'online' | 'hybrid';
  category: string;
  totalBeforeDedup: number;
  totalAfterDedup: number;
  page: number;
  pageSize: number;
  items: HybridSearchItem[];
  providerSummaries: {
    providerId: string;
    name: string;
    scope: 'local' | 'online';
    status: 'ok' | 'skipped' | 'unconfigured' | 'error';
    count: number;
    note: string;
  }[];
  imageShortcuts: { name: string; url: string; note: string }[];
  limitations: string[];
}

export interface DatasetColumnProfile {
  name: string;
  detectedType: 'ipv4' | 'domain' | 'email' | 'url' | 'hash' | 'number' | 'date' | 'string';
  nonEmptyCount: number;
  uniqueCount: number;
  sampleValues: string[];
}

export interface DatasetCorrelationMatch {
  value: string;
  column: string;
  rowIndex: number;
  matchedSourceType: string;
  matchedId: string;
  matchedTitle: string;
  detail: string;
}

export interface ImportedDatasetRecord {
  id: string;
  name: string;
  format: 'json' | 'csv';
  rowCount: number;
  preview: Record<string, unknown>[];
  schema?: DatasetColumnProfile[];
  sha256?: string;
  createdAt: string;
}

export interface ParsedPacket {
  index: number;
  timestampSec: number;
  length: number;
  capturedLength: number;
  protocol: string;
  srcIp: string;
  dstIp: string;
  srcPort: number | null;
  dstPort: number | null;
  tcpFlags: string[];
  info: string;
  dnsQuery?: string;
  tlsSni?: string;
  httpSummary?: string;
}

export interface PcapSummary {
  format: 'pcap' | 'pcapng';
  endianness: 'little' | 'big';
  linkType: number;
  linkLayerName: string;
  packetCount: number;
  totalParsedPackets: number;
  truncated: boolean;
  totalBytes: number;
  durationSec: number;
  startTimeIso: string | null;
  endTimeIso: string | null;
  protocols: { protocol: string; count: number; bytes: number; sharePct: number }[];
  topTalkers: { ip: string; packets: number; bytes: number; role: 'source' | 'destination' | 'both' }[];
  flows: {
    key: string;
    srcIp: string;
    srcPort: number | null;
    dstIp: string;
    dstPort: number | null;
    protocol: string;
    packets: number;
    bytes: number;
    appHint: string;
  }[];
  dnsQueries: { query: string; qtype: string; srcIp: string; count: number }[];
  tlsSniHosts: { serverName: string; dstIp: string; count: number }[];
  httpRequests: { method: string; host: string; path: string; srcIp: string; dstIp: string }[];
  timelineBuckets?: { label: string; startOffsetSec: number; endOffsetSec: number; packets: number; bytes: number }[];
  anomalies: { severity: 'low' | 'medium' | 'high'; type: string; detail: string }[];
}

export interface PcapCaptureRecord {
  id: string;
  fileName: string;
  sizeBytes: number;
  format: 'pcap' | 'pcapng';
  packetCount: number;
  durationSec: number;
  sha256: string;
  sha512: string;
  summary: PcapSummary;
  createdAt: string;
}

export interface CustodyLedgerEntry {
  seq: number;
  evidenceType: 'vault' | 'visual' | 'media' | 'pcap' | 'dataset' | 'forensic';
  evidenceId: string;
  fileName: string;
  action: 'ingested' | 'analyzed' | 'verified' | 'exported' | 'deleted';
  sha256: string;
  actor: string;
  detail: string;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

export interface CustodyChainVerification {
  chainValid: boolean;
  totalEntries: number;
  brokenAtSeq: number | null;
  reason: string | null;
}

export interface EvidenceVerifyResponse {
  verified: boolean;
  evidenceType: string;
  evidenceId: string;
  fileName: string;
  expectedSha256: string;
  actualSha256: string | null;
  fileExists: boolean;
  byteSize: number;
  checkedAt: string;
  ledgerEntry: CustodyLedgerEntry;
}

export interface JobsMetricsResponse {
  running: number;
  queued: number;
  maxConcurrent: number;
  maxQueueDepth: number;
  taskTimeoutMs: number;
  whisper: {
    running: number;
    maxConcurrent: number;
    activeTaskIds: string[];
  };
}

export interface InvestigationProject {
  id: string;
  title: string;
  scopeNote: string;
  status: 'active' | 'archived';
  itemCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface InvestigationItem {
  id: string;
  projectId: string;
  itemType: 'search' | 'domain' | 'ip' | 'username' | 'email' | 'video' | 'image' | 'note' | 'file';
  title: string;
  sourceName: string;
  sourceUrl: string;
  collectedAt: string;
  payload: Record<string, unknown>;
  noteText: string;
  linkedItemIds: string[];
}
