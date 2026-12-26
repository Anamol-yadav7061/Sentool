export interface ApkHubUser {
  id: string;
  email: string;
  displayName: string;
  quotaBytes: number;
  usedBytes: number;
  createdAt: string;
}

export interface ApkSecurityReport {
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

export interface ApkVersionItem {
  id: string;
  appId: string;
  versionName: string;
  versionCode: number;
  changelog: string;
  originalFileName: string;
  sizeBytes: number;
  sha256: string;
  sha512: string;
  securityStatus: 'checks-passed-unverified' | 'warning' | 'rejected';
  securityReport: ApkSecurityReport;
  downloadCount: number;
  downloadUrl: string;
  createdAt: string;
}

export interface ApkScreenshotItem {
  id: string;
  url: string;
  sortOrder: number;
}

export interface ApkAppSummary {
  id: string;
  ownerId: string;
  ownerName: string;
  slug: string;
  name: string;
  packageName: string;
  summary: string;
  description: string;
  category: string;
  iconUrl: string | null;
  isPublic: boolean;
  totalDownloads: number;
  openReportsCount: number;
  latestVersion: ApkVersionItem | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApkAppDetail extends ApkAppSummary {
  versions: ApkVersionItem[];
  screenshots: ApkScreenshotItem[];
}

export interface ApkMeOverview {
  user: ApkHubUser;
  limits: {
    maxUploadBytes: number;
    quotaBytes: number;
    storageBackend: string;
  };
  stats: {
    appCount: number;
    versionCount: number;
    totalDownloads: number;
    openReports: number;
    usedBytes: number;
  };
  apps: ApkAppSummary[];
  recentUploads: Array<{
    id: string;
    appSlug: string;
    appName: string;
    versionName: string;
    sizeBytes: number;
    securityStatus: string;
    downloadCount: number;
    createdAt: string;
  }>;
}
