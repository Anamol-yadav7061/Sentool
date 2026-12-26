import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Flag,
  LayoutDashboard,
  Package,
  Search,
  Share2,
  Shield,
  ShieldAlert,
  Store,
  Trash2,
} from 'lucide-react';
import { apkHubApi, getApkHubToken } from '@/src/services/apkHubApi';
import { resolveApiUrl } from '@/src/core/apiConfig';
import type { ApkAppDetail, ApkAppSummary } from '@/src/types/apkHub';
import { apkStatusMeta, formatApkBytes, formatApkDate } from './apk/apkFormat';
import { ApkDashboardTab } from './apk/ApkDashboardTab';
import { ReportModal } from './apk/ReportModal';
import { ShareModal } from './apk/ShareModal';

interface ApkHubViewProps {
  initialSlug?: string | null;
  standalone?: boolean;
  onSlugChange?: (slug: string | null) => void;
  onExitStandalone?: () => void;
  onNotify: (title: string, tone?: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
}

type HubTab = 'marketplace' | 'detail' | 'dashboard';

export function ApkHubView({
  initialSlug = null,
  standalone = false,
  onSlugChange,
  onExitStandalone,
  onNotify,
}: ApkHubViewProps) {
  const [tab, setTab] = useState<HubTab>(initialSlug ? 'detail' : 'marketplace');
  const [apps, setApps] = useState<ApkAppSummary[]>([]);
  const [categories, setCategories] = useState<string[]>([
    'Utilities',
    'Security',
    'Productivity',
    'Developer Tools',
    'Education',
    'Media',
    'Other',
  ]);
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [sortBy, setSortBy] = useState('recent');
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [activeSlug, setActiveSlug] = useState<string | null>(initialSlug);
  const [detail, setDetail] = useState<ApkAppDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [shareTarget, setShareTarget] = useState<{
    name: string;
    slug: string;
    versionName?: string | null;
  } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);
  const [confirmDeleteVersionId, setConfirmDeleteVersionId] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  const refreshMarketplace = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const res = await apkHubApi.listApps(query.trim(), selectedCategory, sortBy);
      setApps(res.apps);
      if (res.categories.length > 0) setCategories(res.categories);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Unable to load App Hub.');
    } finally {
      setLoadingList(false);
    }
  }, [query, selectedCategory, sortBy]);

  const loadDetail = useCallback(async (slug: string) => {
    setLoadingDetail(true);
    setDetailError(null);
    try {
      const res = await apkHubApi.getApp(slug);
      setDetail(res.app);
    } catch (err) {
      setDetail(null);
      setDetailError(err instanceof Error ? err.message : 'Application not found.');
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void refreshMarketplace();
  }, [refreshMarketplace]);

  useEffect(() => {
    if (initialSlug) {
      setActiveSlug(initialSlug);
      setTab('detail');
      void loadDetail(initialSlug);
    }
  }, [initialSlug, loadDetail]);

  useEffect(() => {
    if (tab === 'detail' && activeSlug) {
      void loadDetail(activeSlug);
    }
    if (getApkHubToken()) {
      apkHubApi
        .me()
        .then((res) => setCurrentUserId(res.user.id))
        .catch(() => setCurrentUserId(null));
    } else {
      setCurrentUserId(null);
    }
  }, [tab, activeSlug, loadDetail]);

  const openPublicApp = (slug: string) => {
    setActiveSlug(slug);
    setTab('detail');
    onSlugChange?.(slug);
  };

  const backToMarketplace = () => {
    setActiveSlug(null);
    setDetail(null);
    setTab('marketplace');
    onSlugChange?.(null);
  };

  const copyChecksum = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(hash);
      onNotify('Checksum copied', 'success');
      window.setTimeout(() => setCopiedHash(null), 1800);
    } catch {
      onNotify('Copy failed', 'error');
    }
  };

  const handleDeleteVersion = async (appId: string, versionId: string) => {
    try {
      await apkHubApi.deleteVersion(appId, versionId);
      setConfirmDeleteVersionId(null);
      onNotify('Release deleted', 'info');
      if (activeSlug) await loadDetail(activeSlug);
      void refreshMarketplace();
    } catch (err) {
      onNotify('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const isOwner = Boolean(detail && currentUserId && detail.ownerId === currentUserId);

  return (
    <div className={standalone ? 'min-h-screen bg-[#F4F4F5] dark:bg-[#080808] text-[#18181B] dark:text-[#F5F5F5]' : ''}>
      {standalone ? (
        <header className="sticky top-0 z-20 border-b border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#0D0D0D] px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={backToMarketplace}
            className="flex items-center gap-2 font-semibold text-sm cursor-pointer"
          >
            <span className="flex items-center justify-center w-7 h-7 rounded-md bg-[#18181B] dark:bg-[#171717] border border-[#292929] text-[#38BDF8]">
              <Shield className="w-4 h-4" />
            </span>
            SENTOOL App Hub
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('dashboard')}
              className="px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs font-medium cursor-pointer"
            >
              Developer Dashboard
            </button>
            {onExitStandalone ? (
              <button
                type="button"
                onClick={onExitStandalone}
                className="px-3 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer"
              >
                Open SENTOOL
              </button>
            ) : null}
          </div>
        </header>
      ) : null}

      <div className={standalone ? 'max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6' : 'space-y-6'}>
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
              SENTOOL App Distribution Hub
            </h1>
            <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
              Upload, inspect, manage, share, and download Android APK releases with SHA-256 verification and QR codes.
            </p>
          </div>

          <div className="flex items-center gap-1.5 p-1 rounded-lg border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212]">
            <button
              type="button"
              onClick={backToMarketplace}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                tab === 'marketplace'
                  ? 'bg-[#38BDF8] text-[#080808]'
                  : 'text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
              }`}
            >
              <Store className="w-3.5 h-3.5" />
              Marketplace
            </button>
            {activeSlug ? (
              <button
                type="button"
                onClick={() => setTab('detail')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  tab === 'detail'
                    ? 'bg-[#38BDF8] text-[#080808]'
                    : 'text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
                }`}
              >
                <Package className="w-3.5 h-3.5" />
                App Page
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setTab('dashboard')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                tab === 'dashboard'
                  ? 'bg-[#38BDF8] text-[#080808]'
                  : 'text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              Developer Dashboard
            </button>
          </div>
        </div>

        {/* MARKETPLACE */}
        {tab === 'marketplace' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-[#71717A] dark:text-[#929292] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search apps by name, package, or description…"
                  className="w-full pl-9 pr-3 py-2 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs"
                />
              </div>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                aria-label="Filter by category"
                className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] px-3 py-2 text-xs"
              >
                <option value="All">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                aria-label="Sort applications"
                className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] px-3 py-2 text-xs"
              >
                <option value="recent">Recently Updated</option>
                <option value="downloads">Most Downloaded</option>
                <option value="name">Name (A–Z)</option>
              </select>
            </div>

            {listError ? (
              <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-xs text-[#EF4444]">
                {listError}
              </div>
            ) : loadingList ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-36 rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] animate-pulse"
                  />
                ))}
              </div>
            ) : apps.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-12 text-center space-y-3">
                <Package className="w-9 h-9 mx-auto text-[#71717A] dark:text-[#929292]" />
                <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">No public apps published yet</p>
                <p className="text-xs text-[#71717A] dark:text-[#929292] max-w-md mx-auto">
                  Register in the Developer Dashboard to publish your first APK with checksums, QR code, and a shareable link.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('dashboard')}
                  className="px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer"
                >
                  Open Developer Dashboard
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {apps.map((app) => {
                  const status = apkStatusMeta(app.latestVersion?.securityStatus || 'warning');
                  return (
                    <div
                      key={app.id}
                      className="rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-4 flex flex-col justify-between gap-4 hover:border-[#38BDF8]/60 transition-colors"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start gap-3">
                          <div className="w-12 h-12 rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] overflow-hidden flex items-center justify-center shrink-0">
                            {app.iconUrl ? (
                              <img src={resolveApiUrl(app.iconUrl)} alt={`${app.name} icon`} className="w-full h-full object-cover" />
                            ) : (
                              <Package className="w-6 h-6 text-[#38BDF8]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5] truncate">
                              {app.name}
                            </h2>
                            <p className="text-[11px] font-mono text-[#71717A] dark:text-[#929292] truncate">
                              {app.packageName}
                            </p>
                            <p className="text-[11px] text-[#71717A] dark:text-[#929292] mt-0.5">
                              by {app.ownerName} · {app.category}
                            </p>
                          </div>
                        </div>
                        <p className="text-xs text-[#71717A] dark:text-[#929292] line-clamp-2">
                          {app.summary || app.description || 'No description provided.'}
                        </p>
                      </div>

                      <div className="space-y-2.5 pt-2 border-t border-[#E4E4E7] dark:border-[#202020]">
                        <div className="flex items-center justify-between text-[11px] text-[#71717A] dark:text-[#929292] font-mono">
                          <span>
                            {app.latestVersion ? `v${app.latestVersion.versionName}` : 'No release'} ·{' '}
                            {app.latestVersion ? formatApkBytes(app.latestVersion.sizeBytes) : '—'}
                          </span>
                          <span>{app.totalDownloads} DL</span>
                        </div>
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-medium ${status.toneClass}`}
                        >
                          {status.label}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openPublicApp(app.slug)}
                            className="flex-1 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer hover:bg-[#38BDF8]/90"
                          >
                            View & Download
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setShareTarget({
                                name: app.name,
                                slug: app.slug,
                                versionName: app.latestVersion?.versionName,
                              })
                            }
                            aria-label={`Share ${app.name}`}
                            className="p-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* PUBLIC APP DETAIL PAGE */}
        {tab === 'detail' && (
          <div className="space-y-5">
            <button
              type="button"
              onClick={backToMarketplace}
              className="inline-flex items-center gap-1.5 text-xs text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Marketplace
            </button>

            {loadingDetail ? (
              <div className="h-64 rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] animate-pulse" />
            ) : detailError || !detail ? (
              <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-6 text-sm text-[#EF4444]">
                {detailError || 'Application not found.'}
              </div>
            ) : (
              <>
                {/* Hero Card */}
                <div className="rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-4 min-w-0">
                      <div className="w-20 h-20 rounded-2xl border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] overflow-hidden flex items-center justify-center shrink-0">
                        {detail.iconUrl ? (
                          <img src={resolveApiUrl(detail.iconUrl)} alt={`${detail.name} icon`} className="w-full h-full object-cover" />
                        ) : (
                          <Package className="w-9 h-9 text-[#38BDF8]" />
                        )}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <h2 className="text-xl font-semibold text-[#18181B] dark:text-[#F5F5F5]">{detail.name}</h2>
                        <p className="text-xs font-mono text-[#71717A] dark:text-[#929292] break-all">
                          {detail.packageName}
                        </p>
                        <p className="text-xs text-[#71717A] dark:text-[#929292]">
                          Publisher: <span className="text-[#18181B] dark:text-[#F5F5F5]">{detail.ownerName}</span> ·{' '}
                          {detail.category} · {detail.totalDownloads} downloads
                        </p>
                        {detail.latestVersion ? (
                          <span
                            className={`inline-block mt-1 px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${
                              apkStatusMeta(detail.latestVersion.securityStatus).toneClass
                            }`}
                          >
                            {apkStatusMeta(detail.latestVersion.securityStatus).label}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {detail.latestVersion ? (
                        <a
                          href={resolveApiUrl(detail.latestVersion.downloadUrl)}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 transition-colors"
                        >
                          <Download className="w-4 h-4" />
                          Download APK ({formatApkBytes(detail.latestVersion.sizeBytes)})
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() =>
                          setShareTarget({
                            name: detail.name,
                            slug: detail.slug,
                            versionName: detail.latestVersion?.versionName,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md bg-[#22C55E] text-[#080808] text-xs font-semibold cursor-pointer hover:bg-[#22C55E]/90"
                      >
                        <Share2 className="w-4 h-4" />
                        Share / WhatsApp / QR
                      </button>
                      <button
                        type="button"
                        onClick={() => setReportOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs text-[#EF4444] cursor-pointer hover:bg-[#EF4444]/10"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        Report
                      </button>
                    </div>
                  </div>

                  {/* Quick Stats Grid */}
                  {detail.latestVersion ? (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-4 border-t border-[#E4E4E7] dark:border-[#202020] text-xs">
                      <div>
                        <p className="text-[#71717A] dark:text-[#929292]">Latest Version</p>
                        <p className="font-mono font-medium mt-0.5">
                          v{detail.latestVersion.versionName} (code {detail.latestVersion.versionCode})
                        </p>
                      </div>
                      <div>
                        <p className="text-[#71717A] dark:text-[#929292]">File Size</p>
                        <p className="font-mono font-medium mt-0.5">{formatApkBytes(detail.latestVersion.sizeBytes)}</p>
                      </div>
                      <div>
                        <p className="text-[#71717A] dark:text-[#929292]">Uploaded</p>
                        <p className="font-medium mt-0.5">{formatApkDate(detail.latestVersion.createdAt)}</p>
                      </div>
                      <div>
                        <p className="text-[#71717A] dark:text-[#929292]">SHA-256 Checksum</p>
                        <button
                          type="button"
                          onClick={() => void copyChecksum(detail.latestVersion!.sha256)}
                          className="inline-flex items-center gap-1 font-mono mt-0.5 text-[#38BDF8] hover:underline cursor-pointer"
                        >
                          {detail.latestVersion.sha256.slice(0, 12)}…
                          {copiedHash === detail.latestVersion.sha256 ? (
                            <Check className="w-3 h-3 text-[#22C55E]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {/* Description */}
                  <div className="space-y-2 pt-2">
                    <h3 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">About this app</h3>
                    <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#929292] whitespace-pre-line">
                      {detail.description || detail.summary || 'No description provided.'}
                    </p>
                  </div>

                  {/* Full SHA-256 */}
                  {detail.latestVersion ? (
                    <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-[#71717A] dark:text-[#929292]">Full SHA-256 Digest</span>
                        <button
                          type="button"
                          onClick={() => void copyChecksum(detail.latestVersion!.sha256)}
                          className="text-[#38BDF8] hover:underline cursor-pointer"
                        >
                          {copiedHash === detail.latestVersion.sha256 ? 'Copied!' : 'Copy full hash'}
                        </button>
                      </div>
                      <p className="text-xs font-mono break-all text-[#18181B] dark:text-[#F5F5F5]">
                        {detail.latestVersion.sha256}
                      </p>
                    </div>
                  ) : null}
                </div>

                {/* Screenshots */}
                {detail.screenshots.length > 0 ? (
                  <div className="rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">Screenshots</h3>
                    <div className="flex gap-3 overflow-x-auto pb-2">
                      {detail.screenshots.map((shot) => (
                        <img
                          key={shot.id}
                          src={resolveApiUrl(shot.url)}
                          alt={`${detail.name} screenshot`}
                          className="h-72 w-auto rounded-lg border border-[#E4E4E7] dark:border-[#292929] object-cover shrink-0"
                        />
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Security Verification Status */}
                {detail.latestVersion?.securityReport ? (
                  <div className="rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5] flex items-center gap-2">
                        {detail.latestVersion.securityStatus === 'checks-passed-unverified' ? (
                          <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
                        ) : (
                          <ShieldAlert className="w-4 h-4 text-[#EAB308]" />
                        )}
                        Security Verification Report
                      </h3>
                      <span
                        className={`px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${
                          apkStatusMeta(detail.latestVersion.securityStatus).toneClass
                        }`}
                      >
                        {apkStatusMeta(detail.latestVersion.securityStatus).label}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      {[
                        {
                          label: 'AndroidManifest.xml',
                          ok: detail.latestVersion.securityReport.hasAndroidManifest,
                        },
                        {
                          label: 'classes.dex',
                          ok: detail.latestVersion.securityReport.hasClassesDex,
                        },
                        {
                          label: 'v1 JAR Signature',
                          ok: detail.latestVersion.securityReport.signatureV1Present,
                        },
                        {
                          label: 'v2/v3 APK Signature',
                          ok: detail.latestVersion.securityReport.signatureV2PlusPresent,
                        },
                      ].map((row) => (
                        <div
                          key={row.label}
                          className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3"
                        >
                          <p className="text-[#71717A] dark:text-[#929292]">{row.label}</p>
                          <p className={`font-medium mt-1 ${row.ok ? 'text-[#22C55E]' : 'text-[#EAB308]'}`}>
                            {row.ok ? 'Present' : 'Not detected'}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="text-xs text-[#71717A] dark:text-[#929292] space-y-1">
                      <p>
                        <strong className="text-[#18181B] dark:text-[#F5F5F5]">Malware scanner:</strong>{' '}
                        {detail.latestVersion.securityReport.malwareScan.summary}
                      </p>
                      <p>
                        <strong className="text-[#18181B] dark:text-[#F5F5F5]">Archive entries:</strong>{' '}
                        {detail.latestVersion.securityReport.entryCount}
                      </p>
                    </div>

                    {detail.latestVersion.securityReport.warnings.length > 0 ? (
                      <ul className="space-y-1.5 rounded-lg border border-[#EAB308]/40 bg-[#EAB308]/10 p-3 text-xs text-[#A16207] dark:text-[#FACC15]">
                        {detail.latestVersion.securityReport.warnings.map((w) => (
                          <li key={w} className="flex items-start gap-2">
                            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                            <span>{w}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    <p className="text-[11px] text-[#71717A] dark:text-[#929292] border-t border-[#E4E4E7] dark:border-[#202020] pt-3">
                      {detail.latestVersion.securityReport.disclaimer}
                    </p>
                  </div>
                ) : null}

                {/* Release History */}
                <div className="rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
                  <div className="px-5 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
                    <h3 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">Release History</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F4F4F5] dark:bg-[#0D0D0D] text-[#71717A] dark:text-[#929292]">
                        <tr>
                          <th className="px-5 py-2.5 font-medium">Version</th>
                          <th className="px-5 py-2.5 font-medium">Date</th>
                          <th className="px-5 py-2.5 font-medium">Size</th>
                          <th className="px-5 py-2.5 font-medium">SHA-256</th>
                          <th className="px-5 py-2.5 font-medium">Downloads</th>
                          <th className="px-5 py-2.5 font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                        {detail.versions.map((ver) => (
                          <tr key={ver.id}>
                            <td className="px-5 py-3">
                              <div className="font-mono font-medium text-[#18181B] dark:text-[#F5F5F5]">
                                v{ver.versionName}{' '}
                                <span className="text-[#71717A] dark:text-[#929292]">(#{ver.versionCode})</span>
                              </div>
                              {ver.changelog ? (
                                <p className="text-[11px] text-[#71717A] dark:text-[#929292] mt-0.5 max-w-xs">
                                  {ver.changelog}
                                </p>
                              ) : null}
                            </td>
                            <td className="px-5 py-3 text-[#71717A] dark:text-[#929292]">
                              {formatApkDate(ver.createdAt)}
                            </td>
                            <td className="px-5 py-3 font-mono">{formatApkBytes(ver.sizeBytes)}</td>
                            <td className="px-5 py-3 font-mono">
                              <button
                                type="button"
                                onClick={() => void copyChecksum(ver.sha256)}
                                className="text-[#38BDF8] hover:underline cursor-pointer"
                              >
                                {ver.sha256.slice(0, 10)}…
                              </button>
                            </td>
                            <td className="px-5 py-3 font-mono tabular-nums">{ver.downloadCount}</td>
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-2">
                                <a
                                  href={resolveApiUrl(ver.downloadUrl)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] font-medium"
                                >
                                  <Download className="w-3 h-3" />
                                  APK
                                </a>
                                {isOwner ? (
                                  confirmDeleteVersionId === ver.id ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteVersion(detail.id, ver.id)}
                                      className="px-2 py-1 rounded bg-[#EF4444] text-white text-[11px] cursor-pointer"
                                    >
                                      Confirm
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteVersionId(ver.id)}
                                      aria-label={`Delete v${ver.versionName}`}
                                      className="p-1 text-[#EF4444] cursor-pointer hover:bg-[#EF4444]/10 rounded"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* DEVELOPER DASHBOARD */}
        {tab === 'dashboard' && (
          <ApkDashboardTab
            categories={categories}
            onOpenPublicApp={openPublicApp}
            onShareApp={(app) =>
              setShareTarget({
                name: app.name,
                slug: app.slug,
                versionName: app.latestVersion?.versionName,
              })
            }
            onMarketplaceChanged={() => void refreshMarketplace()}
            onNotify={onNotify}
          />
        )}
      </div>

      <ShareModal
        open={Boolean(shareTarget)}
        appName={shareTarget?.name || ''}
        slug={shareTarget?.slug || ''}
        versionName={shareTarget?.versionName}
        onClose={() => setShareTarget(null)}
        onNotify={onNotify}
      />

      {detail ? (
        <ReportModal
          open={reportOpen}
          appName={detail.name}
          slug={detail.slug}
          onClose={() => setReportOpen(false)}
          onSubmitted={() => void loadDetail(detail.slug)}
          onNotify={onNotify}
        />
      ) : null}
    </div>
  );
}
