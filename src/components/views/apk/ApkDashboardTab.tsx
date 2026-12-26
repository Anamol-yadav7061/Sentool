import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  LogOut,
  Package,
  Plus,
  RefreshCw,
  Share2,
  ShieldAlert,
  Trash2,
  UploadCloud,
  User,
} from 'lucide-react';
import { apkHubApi, getApkHubToken, setApkHubToken } from '@/src/services/apkHubApi';
import { resolveApiUrl } from '@/src/core/apiConfig';
import type { ApkAppSummary, ApkMeOverview, ApkSecurityReport } from '@/src/types/apkHub';
import { apkStatusMeta, formatApkBytes, formatApkDate, readFileAsDataUrl } from './apkFormat';

type DashSubtab = 'apps' | 'upload' | 'stats' | 'account';

interface ApkDashboardTabProps {
  categories: string[];
  onOpenPublicApp: (slug: string) => void;
  onShareApp: (app: ApkAppSummary) => void;
  onMarketplaceChanged: () => void;
  onNotify: (title: string, tone?: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
}

export function ApkDashboardTab({
  categories,
  onOpenPublicApp,
  onShareApp,
  onMarketplaceChanged,
  onNotify,
}: ApkDashboardTabProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [overview, setOverview] = useState<ApkMeOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [subtab, setSubtab] = useState<DashSubtab>('apps');

  // Upload state
  const [targetAppId, setTargetAppId] = useState('');
  const [appName, setAppName] = useState('');
  const [packageName, setPackageName] = useState('');
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(categories[0] || 'Utilities');
  const [versionName, setVersionName] = useState('1.0.0');
  const [versionCode, setVersionCode] = useState('1');
  const [changelog, setChangelog] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [authorizedDist, setAuthorizedDist] = useState(false);
  const [apkFile, setApkFile] = useState<File | null>(null);
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [screenshotFiles, setScreenshotFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadBytesLabel, setUploadBytesLabel] = useState('');
  const [lastResult, setLastResult] = useState<{
    app: ApkAppSummary;
    inspection: ApkSecurityReport;
    publicUrl: string;
  } | null>(null);

  // Edit & Delete states (inline confirm, no window.confirm)
  const [editingAppId, setEditingAppId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCategory, setEditCategory] = useState('Utilities');
  const [editPublic, setEditPublic] = useState(true);
  const [confirmDeleteAppId, setConfirmDeleteAppId] = useState<string | null>(null);

  // Profile edit
  const [profileName, setProfileName] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const loadOverview = useCallback(async () => {
    if (!getApkHubToken()) {
      setOverview(null);
      return;
    }
    setLoadingOverview(true);
    try {
      const data = await apkHubApi.overview();
      setOverview(data);
      setProfileName(data.user.displayName);
    } catch (err) {
      setApkHubToken('');
      setOverview(null);
      onNotify('Session expired', 'warning', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingOverview(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (categories.length > 0 && !categories.includes(category)) {
      setCategory(categories[0]);
    }
  }, [categories, category]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    try {
      const res =
        authMode === 'register'
          ? await apkHubApi.register(email.trim(), displayName.trim(), password)
          : await apkHubApi.login(email.trim(), password);
      setApkHubToken(res.token);
      setPassword('');
      onNotify(
        authMode === 'register' ? 'Publisher account created' : 'Signed in to App Hub',
        'success',
        res.user.email
      );
      await loadOverview();
    } catch (err) {
      onNotify('Authentication failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apkHubApi.logout();
    } catch {
      // ignore
    }
    setApkHubToken('');
    setOverview(null);
    setLastResult(null);
    onNotify('Signed out', 'info');
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.apk')) {
      onNotify('Invalid file type', 'error', 'Please select an Android .apk file.');
      return;
    }
    setApkFile(file);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apkFile) {
      onNotify('Select an APK file', 'warning');
      return;
    }
    if (!authorizedDist) {
      onNotify('Ownership confirmation required', 'warning', 'Confirm you are authorized to distribute this APK.');
      return;
    }
    const vCodeNum = Math.max(1, Number.parseInt(versionCode, 10) || 1);
    setUploading(true);
    setUploadPct(0);
    setUploadBytesLabel('');
    setLastResult(null);
    try {
      const res = await apkHubApi.uploadApkChunked(
        apkFile,
        {
          targetAppId: targetAppId || undefined,
          name: targetAppId ? undefined : appName.trim(),
          packageName: targetAppId ? undefined : packageName.trim(),
          summary: targetAppId ? undefined : summary.trim(),
          description: targetAppId ? undefined : description.trim(),
          category: targetAppId ? undefined : category,
          versionName: versionName.trim(),
          versionCode: vCodeNum,
          changelog: changelog.trim(),
          isPublic,
          authorizedDistribution: true,
        },
        (pct, sent, total) => {
          setUploadPct(pct);
          setUploadBytesLabel(`${formatApkBytes(sent)} / ${formatApkBytes(total)}`);
        }
      );

      // Optional media uploads (icon & screenshots)
      if (iconFile) {
        try {
          const b64 = await readFileAsDataUrl(iconFile);
          await apkHubApi.uploadMedia(res.app.id, 'icon', b64);
        } catch (mediaErr) {
          onNotify('Icon upload skipped', 'warning', mediaErr instanceof Error ? mediaErr.message : undefined);
        }
      }
      for (const shot of screenshotFiles.slice(0, 8)) {
        try {
          const b64 = await readFileAsDataUrl(shot);
          await apkHubApi.uploadMedia(res.app.id, 'screenshot', b64);
        } catch (mediaErr) {
          onNotify('Screenshot upload skipped', 'warning', mediaErr instanceof Error ? mediaErr.message : undefined);
        }
      }

      setLastResult(res);
      setApkFile(null);
      setIconFile(null);
      setScreenshotFiles([]);
      setChangelog('');
      setUploadPct(100);
      if (!targetAppId) {
        setAppName('');
        setPackageName('');
        setSummary('');
        setDescription('');
      }
      onNotify('APK uploaded & inspected', 'success', `${res.app.name} v${versionName}`);
      await loadOverview();
      onMarketplaceChanged();
    } catch (err) {
      onNotify('Upload failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setUploading(false);
    }
  };

  const startEdit = (app: ApkAppSummary) => {
    setEditingAppId(app.id);
    setEditName(app.name);
    setEditSummary(app.summary);
    setEditDesc(app.description);
    setEditCategory(app.category);
    setEditPublic(app.isPublic);
  };

  const handleSaveEdit = async (appId: string) => {
    try {
      await apkHubApi.updateApp(appId, {
        name: editName.trim(),
        summary: editSummary.trim(),
        description: editDesc.trim(),
        category: editCategory,
        isPublic: editPublic,
      });
      setEditingAppId(null);
      onNotify('App updated', 'success');
      await loadOverview();
      onMarketplaceChanged();
    } catch (err) {
      onNotify('Update failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDeleteApp = async (appId: string) => {
    try {
      await apkHubApi.deleteApp(appId);
      setConfirmDeleteAppId(null);
      onNotify('App deleted', 'info');
      await loadOverview();
      onMarketplaceChanged();
    } catch (err) {
      onNotify('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleQuickIconChange = async (appId: string, file: File | undefined) => {
    if (!file) return;
    try {
      const b64 = await readFileAsDataUrl(file);
      await apkHubApi.uploadMedia(appId, 'icon', b64);
      onNotify('Icon updated', 'success');
      await loadOverview();
      onMarketplaceChanged();
    } catch (err) {
      onNotify('Icon update failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleQuickScreenshotAdd = async (appId: string, file: File | undefined) => {
    if (!file) return;
    try {
      const b64 = await readFileAsDataUrl(file);
      await apkHubApi.uploadMedia(appId, 'screenshot', b64);
      onNotify('Screenshot added', 'success');
      await loadOverview();
      onMarketplaceChanged();
    } catch (err) {
      onNotify('Screenshot upload failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await apkHubApi.updateProfile(profileName.trim());
      onNotify('Profile updated', 'success');
      await loadOverview();
    } catch (err) {
      onNotify('Profile update failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingProfile(false);
    }
  };

  // Unauthenticated view: Sign In / Register
  if (!overview) {
    return (
      <div className="max-w-md mx-auto rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-[#18181B] dark:text-[#F5F5F5]">
            {authMode === 'login' ? 'Publisher Sign In' : 'Create Publisher Account'}
          </h2>
          <p className="text-xs text-[#71717A] dark:text-[#929292]">
            Upload, verify, manage versions, and share your own Android APK releases. Your session token stays in JavaScript memory only and clears on page reload.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-md bg-[#F4F4F5] dark:bg-[#0D0D0D] border border-[#E4E4E7] dark:border-[#202020]">
          <button
            type="button"
            onClick={() => setAuthMode('login')}
            className={`py-1.5 rounded text-xs font-medium cursor-pointer transition-colors ${
              authMode === 'login'
                ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                : 'text-[#71717A] dark:text-[#929292]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setAuthMode('register')}
            className={`py-1.5 rounded text-xs font-medium cursor-pointer transition-colors ${
              authMode === 'register'
                ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                : 'text-[#71717A] dark:text-[#929292]'
            }`}
          >
            Register
          </button>
        </div>

        <form onSubmit={handleAuthSubmit} className="space-y-3">
          {authMode === 'register' ? (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">Display Name</span>
              <input
                type="text"
                required
                minLength={2}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Studio Name or Developer"
                className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-sm text-[#18181B] dark:text-[#F5F5F5]"
              />
            </label>
          ) : null}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">Email</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="developer@example.com"
              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-sm text-[#18181B] dark:text-[#F5F5F5]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">Password</span>
            <input
              type="password"
              required
              minLength={authMode === 'register' ? 8 : 1}
              autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={authMode === 'register' ? 'Minimum 8 characters' : 'Your password'}
              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-sm text-[#18181B] dark:text-[#F5F5F5]"
            />
          </label>

          <button
            type="submit"
            disabled={authBusy}
            className="w-full py-2.5 rounded-md bg-[#38BDF8] text-[#080808] text-sm font-semibold hover:bg-[#38BDF8]/90 cursor-pointer disabled:opacity-60"
          >
            {authBusy ? 'Please wait…' : authMode === 'register' ? 'Create Account' : 'Sign In'}
          </button>
        </form>
      </div>
    );
  }

  const quotaPct = Math.min(
    100,
    overview.limits.quotaBytes > 0
      ? Math.round((overview.stats.usedBytes / overview.limits.quotaBytes) * 100)
      : 0
  );

  return (
    <div className="space-y-5">
      {/* Subnav */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] dark:border-[#202020] pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'apps' as const, label: 'My Apps', icon: Package },
            { id: 'upload' as const, label: 'Upload APK', icon: UploadCloud },
            { id: 'stats' as const, label: 'Analytics & History', icon: BarChart3 },
            { id: 'account' as const, label: 'Account', icon: User },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subtab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubtab(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#38BDF8] text-[#080808]'
                    : 'border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loadingOverview}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs text-[#EF4444] cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* My Apps */}
      {subtab === 'apps' && (
        <div className="space-y-4">
          {overview.apps.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E4E4E7] dark:border-[#292929] p-10 text-center space-y-3">
              <Package className="w-8 h-8 mx-auto text-[#71717A] dark:text-[#929292]" />
              <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">No apps uploaded yet</p>
              <p className="text-xs text-[#71717A] dark:text-[#929292]">
                Upload your first Android APK to generate a shareable public download page and QR code.
              </p>
              <button
                type="button"
                onClick={() => {
                  setTargetAppId('');
                  setSubtab('upload');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Upload First APK
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {overview.apps.map((app) => {
                const isEditing = editingAppId === app.id;
                const badge = apkStatusMeta(app.latestVersion?.securityStatus || 'warning');
                return (
                  <div
                    key={app.id}
                    className="rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-12 h-12 rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] overflow-hidden flex items-center justify-center shrink-0">
                          {app.iconUrl ? (
                            <img src={resolveApiUrl(app.iconUrl)} alt={`${app.name} icon`} className="w-full h-full object-cover" />
                          ) : (
                            <Package className="w-6 h-6 text-[#38BDF8]" />
                          )}
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">{app.name}</h3>
                            <span className="text-[11px] font-mono text-[#71717A] dark:text-[#929292]">
                              {app.packageName}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${badge.toneClass}`}
                            >
                              {app.isPublic ? 'Public' : 'Hidden'}
                            </span>
                          </div>
                          <p className="text-xs text-[#71717A] dark:text-[#929292]">
                            Latest: {app.latestVersion ? `v${app.latestVersion.versionName} (${formatApkBytes(app.latestVersion.sizeBytes)})` : 'No releases'} ·{' '}
                            {app.totalDownloads} downloads · {app.category}
                            {app.openReportsCount > 0 ? ` · ${app.openReportsCount} open report(s)` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenPublicApp(app.slug)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs cursor-pointer hover:border-[#38BDF8]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Public Page
                        </button>
                        <button
                          type="button"
                          onClick={() => onShareApp(app)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs cursor-pointer hover:border-[#38BDF8]"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          Share
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTargetAppId(app.id);
                            setVersionName(app.latestVersion ? `${app.latestVersion.versionName}` : '1.0.1');
                            setVersionCode(String((app.latestVersion?.versionCode || 0) + 1));
                            setSubtab('upload');
                          }}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer"
                        >
                          <UploadCloud className="w-3.5 h-3.5" />
                          New Version
                        </button>
                      </div>
                    </div>

                    {/* Media & Edit actions */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E4E4E7] dark:border-[#202020]">
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs cursor-pointer hover:border-[#38BDF8]">
                        <ImagePlus className="w-3.5 h-3.5" />
                        Update Icon
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="sr-only"
                          onChange={(e) => void handleQuickIconChange(app.id, e.target.files?.[0])}
                        />
                      </label>
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs cursor-pointer hover:border-[#38BDF8]">
                        <ImagePlus className="w-3.5 h-3.5" />
                        Add Screenshot
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="sr-only"
                          onChange={(e) => void handleQuickScreenshotAdd(app.id, e.target.files?.[0])}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingAppId(null) : startEdit(app))}
                        className="px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs cursor-pointer"
                      >
                        {isEditing ? 'Close Editor' : 'Edit Details'}
                      </button>

                      {confirmDeleteAppId === app.id ? (
                        <div className="flex items-center gap-1.5 ml-auto">
                          <span className="text-xs text-[#EF4444]">Delete app & all APKs?</span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteApp(app.id)}
                            className="px-2.5 py-1 rounded bg-[#EF4444] text-white text-xs font-medium cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteAppId(null)}
                            className="px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAppId(app.id)}
                          className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#EF4444]/40 text-[#EF4444] text-xs cursor-pointer hover:bg-[#EF4444]/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      )}
                    </div>

                    {isEditing ? (
                      <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-4 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="space-y-1">
                            <span className="text-xs font-medium">App Name</span>
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] px-3 py-1.5 text-xs"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-xs font-medium">Category</span>
                            <select
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value)}
                              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] px-3 py-1.5 text-xs"
                            >
                              {categories.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <label className="block space-y-1">
                          <span className="text-xs font-medium">Short Summary</span>
                          <input
                            type="text"
                            value={editSummary}
                            onChange={(e) => setEditSummary(e.target.value)}
                            className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] px-3 py-1.5 text-xs"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-medium">Full Description</span>
                          <textarea
                            rows={3}
                            value={editDesc}
                            onChange={(e) => setEditDesc(e.target.value)}
                            className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] px-3 py-1.5 text-xs"
                          />
                        </label>
                        <div className="flex items-center justify-between">
                          <label className="flex items-center gap-2 text-xs cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editPublic}
                              onChange={(e) => setEditPublic(e.target.checked)}
                            />
                            Publicly listed on marketplace
                          </label>
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit(app.id)}
                            className="px-4 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer"
                          >
                            Save Changes
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Upload APK */}
      {subtab === 'upload' && (
        <form
          onSubmit={handleUploadSubmit}
          className="rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                {targetAppId ? 'Upload New APK Release' : 'Publish New Android Application'}
              </h3>
              <p className="text-xs text-[#71717A] dark:text-[#929292]">
                Resumable chunked upload · Max file size: {formatApkBytes(overview.limits.maxUploadBytes)} · Stored outside git in {overview.limits.storageBackend}
              </p>
            </div>
            {overview.apps.length > 0 ? (
              <select
                value={targetAppId}
                onChange={(e) => setTargetAppId(e.target.value)}
                aria-label="Target application"
                className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-1.5 text-xs"
              >
                <option value="">+ Create new application</option>
                {overview.apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    New version for: {a.name}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {/* Drag and drop zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
              dragActive
                ? 'border-[#38BDF8] bg-[#38BDF8]/10'
                : 'border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D]'
            }`}
          >
            <UploadCloud className="w-8 h-8 mx-auto text-[#38BDF8] mb-2" />
            <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">
              {apkFile ? `${apkFile.name} (${formatApkBytes(apkFile.size)})` : 'Drag & drop an Android .apk file here'}
            </p>
            <p className="text-xs text-[#71717A] dark:text-[#929292] mt-1">
              Validated for ZIP/APK structure, manifest, DEX, v1/v2/v3 signatures, and SHA-256 checksum
            </p>
            <label className="inline-block mt-3 px-4 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#171717] text-xs font-medium cursor-pointer hover:border-[#38BDF8]">
              Choose .apk File
              <input
                type="file"
                accept=".apk,application/vnd.android.package-archive"
                className="sr-only"
                onChange={(e) => setApkFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          {!targetAppId ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-xs font-medium">Application Name *</span>
                <input
                  type="text"
                  required
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  placeholder="e.g. SENTOOL Mobile"
                  className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium">Android Package Name (optional)</span>
                <input
                  type="text"
                  value={packageName}
                  onChange={(e) => setPackageName(e.target.value)}
                  placeholder="com.example.myapp (auto-detected if omitted)"
                  className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium">Category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs"
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium">Short Summary</span>
                <input
                  type="text"
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="One-line overview shown on marketplace cards"
                  className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs"
                />
              </label>
              <label className="sm:col-span-2 space-y-1">
                <span className="text-xs font-medium">Description</span>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe features, permissions, Android compatibility, and release details…"
                  className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs"
                />
              </label>
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium">Version Name *</span>
              <input
                type="text"
                required
                value={versionName}
                onChange={(e) => setVersionName(e.target.value)}
                placeholder="1.0.0"
                className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium">Version Code *</span>
              <input
                type="number"
                min={1}
                required
                value={versionCode}
                onChange={(e) => setVersionCode(e.target.value)}
                className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs font-mono"
              />
            </label>
            <label className="sm:col-span-2 space-y-1">
              <span className="text-xs font-medium">Changelog / Release Notes</span>
              <textarea
                rows={2}
                value={changelog}
                onChange={(e) => setChangelog(e.target.value)}
                placeholder="What changed in this release?"
                className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium">App Icon (PNG/JPG/WEBP, optional)</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setIconFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-[#71717A] dark:text-[#929292]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Screenshots (up to 8 images, optional)</span>
              <input
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setScreenshotFiles(Array.from(e.target.files || []).slice(0, 8))}
                className="w-full text-xs text-[#71717A] dark:text-[#929292]"
              />
            </label>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
              Make this application publicly discoverable and shareable
            </label>
            <label className="flex items-start gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={authorizedDist}
                onChange={(e) => setAuthorizedDist(e.target.checked)}
                className="mt-0.5"
              />
              <span className="text-[#71717A] dark:text-[#929292]">
                I confirm that I own this APK or hold permission from the copyright owner to distribute it, and that it contains no malware or unauthorized modifications.
              </span>
            </label>
          </div>

          {uploading ? (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono text-[#71717A] dark:text-[#929292]">
                <span>Uploading chunks & verifying APK…</span>
                <span>
                  {uploadPct}% {uploadBytesLabel ? `(${uploadBytesLabel})` : ''}
                </span>
              </div>
              <progress value={uploadPct} max={100} className="w-full h-2 accent-[#38BDF8] rounded overflow-hidden" />
            </div>
          ) : null}

          <button
            type="submit"
            disabled={uploading || !apkFile}
            className="px-5 py-2.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer disabled:opacity-50"
          >
            {uploading ? 'Uploading & Inspecting…' : 'Upload & Run Security Checks'}
          </button>

          {lastResult ? (
            <div className="rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-[#15803D] dark:text-[#4ADE80] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  Published {lastResult.app.name}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenPublicApp(lastResult.app.slug)}
                    className="px-2.5 py-1 rounded border border-[#22C55E]/50 font-medium cursor-pointer"
                  >
                    View Public Page
                  </button>
                  <button
                    type="button"
                    onClick={() => onShareApp(lastResult.app)}
                    className="px-2.5 py-1 rounded bg-[#22C55E] text-[#080808] font-semibold cursor-pointer"
                  >
                    Share on WhatsApp / QR
                  </button>
                </div>
              </div>
              <p className="font-mono break-all text-[#18181B] dark:text-[#F5F5F5]">
                SHA-256: {lastResult.inspection.sha256}
              </p>
              <p className="text-[#71717A] dark:text-[#929292]">
                Package: {lastResult.app.packageName} · Status: {apkStatusMeta(lastResult.inspection.securityStatus).label}
              </p>
              {lastResult.inspection.warnings.length > 0 ? (
                <ul className="space-y-1 text-[#A16207] dark:text-[#FACC15]">
                  {lastResult.inspection.warnings.map((w) => (
                    <li key={w} className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </form>
      )}

      {/* Analytics & History */}
      {subtab === 'stats' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Published Apps', value: overview.stats.appCount },
              { label: 'Total Releases', value: overview.stats.versionCount },
              { label: 'Total Downloads', value: overview.stats.totalDownloads },
              { label: 'Open Reports', value: overview.stats.openReports },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-4"
              >
                <p className="text-xs text-[#71717A] dark:text-[#929292]">{card.label}</p>
                <p className="text-2xl font-semibold font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5] mt-1">
                  {card.value}
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
              <h3 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">Recent Upload History</h3>
            </div>
            {overview.recentUploads.length === 0 ? (
              <p className="p-6 text-xs text-[#71717A] dark:text-[#929292] text-center">No upload history yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F4F4F5] dark:bg-[#0D0D0D] text-[#71717A] dark:text-[#929292]">
                    <tr>
                      <th className="px-4 py-2 font-medium">App</th>
                      <th className="px-4 py-2 font-medium">Version</th>
                      <th className="px-4 py-2 font-medium">Size</th>
                      <th className="px-4 py-2 font-medium">Checks</th>
                      <th className="px-4 py-2 font-medium">Downloads</th>
                      <th className="px-4 py-2 font-medium">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                    {overview.recentUploads.map((item) => (
                      <tr key={item.id}>
                        <td className="px-4 py-2.5 font-medium text-[#18181B] dark:text-[#F5F5F5]">{item.appName}</td>
                        <td className="px-4 py-2.5 font-mono">v{item.versionName}</td>
                        <td className="px-4 py-2.5 font-mono">{formatApkBytes(item.sizeBytes)}</td>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex items-center gap-1">
                            {item.securityStatus === 'checks-passed-unverified' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E]" />
                            ) : (
                              <ShieldAlert className="w-3.5 h-3.5 text-[#EAB308]" />
                            )}
                            {apkStatusMeta(item.securityStatus).label}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums">{item.downloadCount}</td>
                        <td className="px-4 py-2.5 text-[#71717A] dark:text-[#929292]">{formatApkDate(item.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Account Settings */}
      {subtab === 'account' && (
        <div className="max-w-lg space-y-4">
          <form
            onSubmit={handleProfileSave}
            className="rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">Publisher Profile</h3>
            <div className="text-xs text-[#71717A] dark:text-[#929292]">
              Email: <span className="font-mono text-[#18181B] dark:text-[#F5F5F5]">{overview.user.email}</span>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Display Name</span>
              <input
                type="text"
                required
                minLength={2}
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs"
              />
            </label>
            <button
              type="submit"
              disabled={savingProfile}
              className="px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingProfile ? 'Saving…' : 'Update Profile'}
            </button>
          </form>

          <div className="rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-2">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-[#18181B] dark:text-[#F5F5F5]">Storage Quota</span>
              <span className="font-mono text-[#71717A] dark:text-[#929292]">
                {formatApkBytes(overview.stats.usedBytes)} / {formatApkBytes(overview.limits.quotaBytes)} ({quotaPct}%)
              </span>
            </div>
            <progress value={quotaPct} max={100} className="w-full h-2 accent-[#38BDF8] rounded overflow-hidden" />
            <p className="text-xs text-[#71717A] dark:text-[#929292]">
              Backend: <span className="font-mono">{overview.limits.storageBackend}</span> · Max single APK:{' '}
              {formatApkBytes(overview.limits.maxUploadBytes)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
