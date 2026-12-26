import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from './components/AppShell';
import { CommandPalette } from './components/CommandPalette';
import { ToastStack, type ToastItem } from './components/ToastStack';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DashboardView } from './components/views/DashboardView';
import { SearchView } from './components/views/SearchView';
import { ToolExplorerView } from './components/views/ToolExplorerView';
import { ToolDetailView } from './components/views/ToolDetailView';
import { TerminalView } from './components/views/TerminalView';
import { ActivityView } from './components/views/ActivityView';
import { ReportsView } from './components/views/ReportsView';
import { VaultView } from './components/views/VaultView';
import { PluginsView } from './components/views/PluginsView';
import { NotificationsView } from './components/views/NotificationsView';
import { SettingsView } from './components/views/SettingsView';
import { DocsView } from './components/views/DocsView';
import { VisualIntelligenceView } from './components/views/VisualIntelligenceView';
import { MediaIntelligenceView } from './components/views/MediaIntelligenceView';
import { OsintView } from './components/views/OsintView';
import { InvestigationsView } from './components/views/InvestigationsView';
import { PcapAnalysisView } from './components/views/PcapAnalysisView';
import { ForensicsView } from './components/views/ForensicsView';
import { DevToolboxView } from './components/views/DevToolboxView';
import { SystemIntelView } from './components/views/SystemIntelView';
import { ApkHubView } from './components/views/ApkHubView';
import { sentoolApi } from './services/api';
import { onAuthRequired, setRemoteBearerToken } from './services/authToken';
import { cacheToolsLocally, readCachedTools, readStoredTheme, saveStoredTheme } from './core/offlineStore';
import { detectPlatformCapabilities } from './core/platformAdapter';
import { getAppBasePath } from './core/apiConfig';
import type { NavSection, OverviewData, SentoolTool } from './types/sentool';
import type { VisualTab } from './types/visual';

const SECTION_LABELS: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  visual: 'Visual Intelligence',
  media: 'Media Intelligence',
  osint: 'OSINT Reconnaissance',
  network: 'Network & PCAP',
  forensics: 'Digital Forensics',
  devtools: 'Developer Toolbox',
  system: 'System Intelligence',
  search: 'Hybrid Search',
  tools: 'Tool Explorer',
  terminal: 'Integrated Terminal',
  favorites: 'Favorites',
  investigations: 'Investigations',
  apkhub: 'App Hub',
  activity: 'Activity Logs',
  reports: 'Report Center',
  vault: 'Secure Vault',
  plugins: 'Plugin Manager',
  notifications: 'Notifications',
  settings: 'Settings',
  docs: 'Documentation',
};

function parseAppsPath(): { standalone: boolean; slug: string | null } {
  if (typeof window === 'undefined') return { standalone: false, slug: null };
  const basePath = getAppBasePath();
  let p = window.location.pathname;
  if (basePath !== '/' && p.startsWith(basePath)) {
    p = `/${p.slice(basePath.length)}`;
  }
  if (p === '/apps' || p === '/apps/') return { standalone: true, slug: null };
  if (p.startsWith('/apps/')) {
    const rest = decodeURIComponent(p.slice('/apps/'.length)).split('/')[0];
    return { standalone: true, slug: rest || null };
  }
  return { standalone: false, slug: null };
}

export default function App() {
  const [initialAppsRoute] = useState(() => parseAppsPath());
  const [activeSection, setActiveSection] = useState<NavSection>(
    initialAppsRoute.standalone ? 'apkhub' : 'dashboard'
  );
  const [apkHubStandalone, setApkHubStandalone] = useState(initialAppsRoute.standalone);
  const [apkHubSlug, setApkHubSlug] = useState<string | null>(initialAppsRoute.slug);
  const [selectedToolId, setSelectedToolId] = useState<string | null>(null);
  const [visualTabSeed, setVisualTabSeed] = useState<VisualTab>('overview');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => readStoredTheme());
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [tools, setTools] = useState<SentoolTool[]>(() => readCachedTools());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [backendReachable, setBackendReachable] = useState(true);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authSecretInput, setAuthSecretInput] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const platform = useMemo(() => detectPlatformCapabilities(), []);

  const notify = useCallback(
    (title: string, tone: ToastItem['tone'] = 'info', detail?: string) => {
      const id = `tst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, tone, detail }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    []
  );

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    saveStoredTheme(theme);
  }, [theme]);

  // Monitor browser history for /apps and /apps/:slug shareable links
  useEffect(() => {
    const onPopState = () => {
      const parsed = parseAppsPath();
      if (parsed.standalone) {
        setApkHubStandalone(true);
        setApkHubSlug(parsed.slug);
        setActiveSection('apkhub');
      } else {
        setApkHubStandalone(false);
        setApkHubSlug(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Monitor browser online/offline state
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Global keyboard shortcuts (Ctrl/Cmd+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (e.key === 'Escape' && paletteOpen) {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen]);

  const refreshData = useCallback(async () => {
    try {
      const [health, ov, toolsRes] = await Promise.all([
        sentoolApi.health(),
        sentoolApi.overview(),
        sentoolApi.tools(),
      ]);
      if (!health || health.status !== 'ok') {
        throw new Error('Backend health check ने मान्य उत्तर नहीं दिया।');
      }
      setOverview(ov);
      setTools(toolsRes.tools);
      cacheToolsLocally(toolsRes.tools);
      setBackendReachable(true);
      setError(null);
    } catch (err) {
      setBackendReachable(false);
      setError(err instanceof Error ? err.message : 'SENTOOL Backend सर्वर से संपर्क नहीं हो पा रहा है।');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    return onAuthRequired(() => {
      setAuthModalOpen(true);
    });
  }, []);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  const handleUnlockSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const secret = authSecretInput.trim();
    if (!secret) return;
    setAuthSubmitting(true);
    try {
      if (secret.startsWith('st_')) {
        setRemoteBearerToken(secret);
      } else {
        const res = await sentoolApi.loginRemote(secret, 24);
        setRemoteBearerToken(res.plainTextToken);
      }
      setAuthModalOpen(false);
      setAuthSecretInput('');
      await refreshData();
      notify('Session unlocked in memory', 'success');
    } catch (err) {
      setRemoteBearerToken('');
      notify('Unlock failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setAuthSubmitting(false);
    }
  };

  // Keep dashboard refreshed while any task is active
  useEffect(() => {
    if (!overview?.counts.activeTasks) return;
    const timer = window.setInterval(() => {
      void refreshData();
    }, 600);
    return () => window.clearInterval(timer);
  }, [overview?.counts.activeTasks, refreshData]);

  const handleNavigate = (section: NavSection) => {
    setSelectedToolId(null);
    setActiveSection(section);
    const basePath = getAppBasePath();
    if (typeof window !== 'undefined' && section !== 'apkhub') {
      const stripped = basePath !== '/' && window.location.pathname.startsWith(basePath)
        ? `/${window.location.pathname.slice(basePath.length)}`
        : window.location.pathname;
      if (stripped.startsWith('/apps')) {
        setApkHubStandalone(false);
        setApkHubSlug(null);
        window.history.pushState({}, '', basePath);
      }
    }
  };

  const handleApkSlugChange = (slug: string | null) => {
    setApkHubSlug(slug);
    if (typeof window !== 'undefined') {
      const basePath = getAppBasePath();
      const target = slug ? `${basePath}apps/${encodeURIComponent(slug)}` : `${basePath}apps`;
      if (window.location.pathname !== target) {
        window.history.pushState({}, '', target);
      }
    }
  };

  const handleOpenTool = (toolId: string) => {
    setSelectedToolId(toolId);
    setActiveSection('tools');
  };

  const handleToggleFavorite = async (toolId: string) => {
    try {
      const res = await sentoolApi.toggleFavorite(toolId);
      setTools((prev) => prev.map((t) => (t.id === toolId ? res.tool : t)));
      void refreshData();
      notify(res.tool.isFavorite ? 'Pinned to favorites' : 'Removed from favorites', 'success', res.tool.name);
    } catch (err) {
      notify('Could not update favorite', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleCancelTask = async (taskId: string) => {
    try {
      await sentoolApi.cancelTask(taskId);
      void refreshData();
      notify('Task cancelled', 'warning', taskId);
    } catch (err) {
      notify('Cancel failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const breadcrumb = useMemo(() => {
    const items = ['SENTOOL', SECTION_LABELS[activeSection]];
    if (activeSection === 'tools' && selectedToolId) {
      const found = tools.find((t) => t.id === selectedToolId);
      items.push(found ? found.name : selectedToolId);
    }
    return items;
  }, [activeSection, selectedToolId, tools]);

  if (apkHubStandalone) {
    return (
      <>
        <ApkHubView
          standalone
          initialSlug={apkHubSlug}
          onSlugChange={handleApkSlugChange}
          onExitStandalone={() => {
            setApkHubStandalone(false);
            setActiveSection('dashboard');
            if (typeof window !== 'undefined') window.history.pushState({}, '', getAppBasePath());
          }}
          onNotify={notify}
        />
        <ToastStack
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  return (
    <>
      <AppShell
        activeSection={activeSection}
        onNavigate={handleNavigate}
        breadcrumb={breadcrumb}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenPalette={() => setPaletteOpen(true)}
        unreadCount={overview?.counts.unreadNotifications ?? 0}
        isOnline={isOnline}
        backendReachable={backendReachable}
      >
        <ErrorBoundary
          key={activeSection}
          onResetToDashboard={() => handleNavigate('dashboard')}
        >
        {activeSection === 'dashboard' && (
          <DashboardView
            overview={overview}
            loading={loading}
            error={error}
            platform={{ ...platform, isOnline }}
            onRefresh={() => void refreshData()}
            onNavigate={handleNavigate}
            onOpenTool={handleOpenTool}
            onCancelTask={(id) => void handleCancelTask(id)}
          />
        )}

        {activeSection === 'visual' && (
          <VisualIntelligenceView
            initialTab={visualTabSeed}
            onNotify={notify}
            onDataChanged={() => void refreshData()}
          />
        )}

        {activeSection === 'media' && (
          <MediaIntelligenceView
            onNotify={notify}
            onNavigate={handleNavigate}
            onDataChanged={() => void refreshData()}
          />
        )}

        {activeSection === 'osint' && (
          <OsintView
            onNotify={notify}
            onDataChanged={() => void refreshData()}
            onOpenInvestigations={() => handleNavigate('investigations')}
          />
        )}

        {activeSection === 'network' && (
          <PcapAnalysisView onNotify={notify} onDataChanged={() => void refreshData()} />
        )}

        {activeSection === 'forensics' && (
          <ForensicsView onNotify={notify} onDataChanged={() => void refreshData()} />
        )}

        {activeSection === 'devtools' && <DevToolboxView onNotify={notify} />}

        {activeSection === 'system' && <SystemIntelView onNotify={notify} />}

        {activeSection === 'investigations' && (
          <InvestigationsView onNotify={notify} onDataChanged={() => void refreshData()} />
        )}

        {activeSection === 'apkhub' && (
          <ApkHubView
            initialSlug={apkHubSlug}
            onSlugChange={handleApkSlugChange}
            onNotify={notify}
          />
        )}

        {activeSection === 'search' && (
          <SearchView
            onOpenTool={handleOpenTool}
            onNavigate={handleNavigate}
            onNotify={notify}
            onDataChanged={() => void refreshData()}
          />
        )}

        {activeSection === 'tools' && !selectedToolId && (
          <ToolExplorerView
            tools={tools}
            onOpenTool={handleOpenTool}
            onToggleFavorite={(id) => void handleToggleFavorite(id)}
          />
        )}

        {activeSection === 'tools' && selectedToolId && (
          <ToolDetailView
            toolId={selectedToolId}
            onBack={() => setSelectedToolId(null)}
            onToggleFavorite={(id) => void handleToggleFavorite(id)}
            onNotify={notify}
            onDataChanged={() => void refreshData()}
            onOpenVisual={(tab) => {
              setVisualTabSeed(tab || 'overview');
              setSelectedToolId(null);
              setActiveSection('visual');
            }}
            onOpenSection={(section) => {
              setSelectedToolId(null);
              setActiveSection(section);
            }}
          />
        )}

        {activeSection === 'terminal' && <TerminalView />}

        {activeSection === 'favorites' && (
          <ToolExplorerView
            tools={tools}
            favoritesOnly
            onOpenTool={handleOpenTool}
            onToggleFavorite={(id) => void handleToggleFavorite(id)}
          />
        )}

        {activeSection === 'activity' && <ActivityView onNotify={notify} />}

        {activeSection === 'reports' && (
          <ReportsView onNotify={notify} onDataChanged={() => void refreshData()} />
        )}

        {activeSection === 'vault' && (
          <VaultView onNotify={notify} onDataChanged={() => void refreshData()} />
        )}

        {activeSection === 'plugins' && (
          <PluginsView onNotify={notify} onDataChanged={() => void refreshData()} />
        )}

        {activeSection === 'notifications' && (
          <NotificationsView onNotify={notify} onDataChanged={() => void refreshData()} />
        )}

        {activeSection === 'settings' && (
          <SettingsView
            theme={theme}
            onToggleTheme={handleToggleTheme}
            health={overview?.health ?? null}
            onNotify={notify}
            onDataChanged={() => void refreshData()}
          />
        )}

        {activeSection === 'docs' && (
          <DocsView health={overview?.health ?? null} platform={{ ...platform, isOnline }} />
        )}
        </ErrorBoundary>
      </AppShell>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        tools={tools}
        theme={theme}
        onNavigate={handleNavigate}
        onOpenTool={handleOpenTool}
        onToggleTheme={handleToggleTheme}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      {authModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-black/70"
          role="dialog"
          aria-modal="true"
          aria-label="Remote operator authentication"
        >
          <form
            onSubmit={handleUnlockSession}
            className="w-full max-w-md rounded-xl border border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-6 space-y-4 text-xs"
          >
            <div>
              <h2 className="text-base font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                Operator Access Token Required
              </h2>
              <p className="text-[#71717A] dark:text-[#929292] mt-1">
                Non-loopback API requests require your operator passcode or a minted <span className="font-mono">st_</span> remote Bearer token. Stored strictly in JavaScript memory only.
              </p>
            </div>
            <input
              type="password"
              required
              autoFocus
              value={authSecretInput}
              onChange={(e) => setAuthSecretInput(e.target.value)}
              placeholder="Operator passcode or st_... token"
              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-sm font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={authSubmitting}
                className="px-4 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer disabled:opacity-60"
              >
                {authSubmitting ? 'Unlocking…' : 'Unlock Session'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
