import { useState } from 'react';
import {
  ArrowRight,
  RefreshCw,
  Search,
  Star,
  FileText,
  CheckCircle2,
  AlertCircle,
  ScanEye,
  Film,
  Globe,
  Network,
  FileSearch,
  Package,
  ChevronDown,
} from 'lucide-react';
import type { NavSection, OverviewData } from '@/src/types/sentool';
import type { PlatformCapabilities } from '@/src/core/platformAdapter';
import { getApiBaseUrl, isStaticHostWithoutBackend } from '@/src/core/apiConfig';
import {
  formatBytes,
  formatRelativeTime,
  formatUptime,
  runtimeLabel,
  taskStatusColor,
  toolStatusColor,
  toolStatusLabel,
} from '../format';

interface DashboardViewProps {
  overview: OverviewData | null;
  loading: boolean;
  error: string | null;
  platform: PlatformCapabilities;
  onRefresh: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenTool: (toolId: string) => void;
  onCancelTask: (taskId: string) => void;
}

const QUICK_ACTIONS: { label: string; icon: React.ComponentType<{ className?: string }>; nav: NavSection }[] = [
  { label: 'Visual Intel', icon: ScanEye, nav: 'visual' },
  { label: 'Media Intel', icon: Film, nav: 'media' },
  { label: 'OSINT Recon', icon: Globe, nav: 'osint' },
  { label: 'Network & PCAP', icon: Network, nav: 'network' },
  { label: 'Forensics', icon: FileSearch, nav: 'forensics' },
  { label: 'App Hub', icon: Package, nav: 'apkhub' },
];

export function DashboardView({
  overview,
  loading,
  error,
  platform,
  onRefresh,
  onNavigate,
  onOpenTool,
  onCancelTask,
}: DashboardViewProps) {
  const [toolsTab, setToolsTab] = useState<'favorites' | 'recent'>('favorites');

  if (loading && !overview) {
    return (
      <div className="space-y-5">
        <div className="h-9 w-48 rounded bg-[#E4E4E7] dark:bg-[#171717] animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-20 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] animate-pulse"
            />
          ))}
        </div>
        <div className="h-48 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] animate-pulse" />
      </div>
    );
  }

  if (error && !overview) {
    const apiBase = getApiBaseUrl();
    const staticNoBackend = isStaticHostWithoutBackend();
    return (
      <div className="rounded-xl border border-[#EF4444]/40 bg-[#FFFFFF] dark:bg-[#121212] p-6 space-y-4 max-w-2xl">
        <div className="space-y-1">
          <p className="text-base font-semibold text-[#EF4444]">Backend से कनेक्शन नहीं हो सका</p>
          <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#929292]">{error}</p>
        </div>

        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3.5 text-xs space-y-1.5 text-[#18181B] dark:text-[#F5F5F5]">
          <p className="font-medium">
            {staticNoBackend
              ? 'कारण: GitHub Pages केवल Static Website होस्ट करता है'
              : 'जांचें:'}
          </p>
          {staticNoBackend ? (
            <p className="text-[#71717A] dark:text-[#929292]">
              यहाँ Node.js/Express Backend नहीं चलता। कृपया <span className="font-mono">render.yaml</span> या VPS पर Backend Deploy करें और GitHub Repository Variables में <span className="font-mono">VITE_API_BASE_URL</span> सेट करके वेबसाइट दोबारा बिल्ड करें।
            </p>
          ) : (
            <ul className="list-disc pl-4 space-y-1 text-[#71717A] dark:text-[#929292]">
              <li>Backend URL: <span className="font-mono">{apiBase || 'same-origin (/api)'}</span></li>
              <li>सुनिश्चित करें कि Node.js Backend सर्वर चल रहा है और <span className="font-mono">/api/health</span> JSON लौटा रहा है।</li>
              <li>यदि Frontend और Backend अलग डोमेन पर हैं तो <span className="font-mono">SENTOOL_ALLOWED_ORIGINS</span> में इस साइट का URL जोड़ें।</li>
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            पुनः प्रयास करें
          </button>
          <button
            type="button"
            onClick={() => onNavigate('docs')}
            className="px-3.5 py-2 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer"
          >
            Architecture Docs
          </button>
        </div>
      </div>
    );
  }

  if (!overview) return null;

  const { health, counts, favoriteTools, recentTools, activeTasks, recentReports, plugins } = overview;
  const displayedTools = toolsTab === 'favorites' ? favoriteTools : recentTools;

  return (
    <div className="space-y-6">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            Dashboard
          </h1>
          <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
            One Platform. Unlimited Intelligence.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => onNavigate('search')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#18181B] dark:bg-[#F5F5F5] text-[#FFFFFF] dark:text-[#080808] text-xs font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            Search
          </button>
        </div>
      </div>

      {/* 4 Clean Clickable KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-label="Key metrics">
        <button
          type="button"
          onClick={() => onNavigate('tools')}
          className="text-left rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] hover:border-[#38BDF8]/50 p-4 transition-colors cursor-pointer"
        >
          <p className="text-xs text-[#71717A] dark:text-[#929292]">Tools</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
            {counts.toolsReady}
            <span className="text-sm font-normal text-[#71717A] dark:text-[#929292]"> / {counts.toolsTotal}</span>
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('activity')}
          className="text-left rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] hover:border-[#38BDF8]/50 p-4 transition-colors cursor-pointer"
        >
          <p className="text-xs text-[#71717A] dark:text-[#929292]">Active Tasks</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
            {counts.activeTasks}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="text-left rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] hover:border-[#38BDF8]/50 p-4 transition-colors cursor-pointer"
        >
          <p className="text-xs text-[#71717A] dark:text-[#929292]">Reports</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
            {counts.reports}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('plugins')}
          className="text-left rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] hover:border-[#38BDF8]/50 p-4 transition-colors cursor-pointer"
        >
          <p className="text-xs text-[#71717A] dark:text-[#929292]">Plugins</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
            {counts.pluginsEnabled}
            <span className="text-sm font-normal text-[#71717A] dark:text-[#929292]"> / {counts.pluginsTotal}</span>
          </p>
        </button>
      </section>

      {/* Compact Quick Actions */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5" aria-label="Quick actions">
        {QUICK_ACTIONS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.nav}
              type="button"
              onClick={() => onNavigate(item.nav)}
              className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] hover:border-[#38BDF8]/60 text-left transition-colors cursor-pointer"
            >
              <Icon className="w-4 h-4 text-[#38BDF8] shrink-0" />
              <span className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">
                {item.label}
              </span>
            </button>
          );
        })}
      </section>

      {/* Main Content Grid (Clean 2-Column) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left: Active Tasks + Tabbed Tools */}
        <div className="lg:col-span-2 space-y-5">
          {activeTasks.length > 0 ? (
            <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
                <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Active Tasks</h2>
                <span className="text-xs font-mono tabular-nums text-[#38BDF8]">
                  {activeTasks.length} running
                </span>
              </div>
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                {activeTasks.map((task) => (
                  <div key={task.id} className="px-4 py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">
                          {task.toolName}
                        </span>
                        <span className={`font-mono shrink-0 ${taskStatusColor(task.status)}`}>
                          {task.progress}%
                        </span>
                      </div>
                      <progress
                        value={task.progress}
                        max={100}
                        className="w-full h-1.5 accent-[#38BDF8] rounded overflow-hidden"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => onCancelTask(task.id)}
                      className="text-xs text-[#EF4444] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[#E4E4E7] dark:border-[#202020]">
              <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#F4F4F5] dark:bg-[#0D0D0D]">
                <button
                  type="button"
                  onClick={() => setToolsTab('favorites')}
                  className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                    toolsTab === 'favorites'
                      ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                      : 'text-[#71717A] dark:text-[#929292]'
                  }`}
                >
                  Favorites ({favoriteTools.length})
                </button>
                <button
                  type="button"
                  onClick={() => setToolsTab('recent')}
                  className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                    toolsTab === 'recent'
                      ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                      : 'text-[#71717A] dark:text-[#929292]'
                  }`}
                >
                  Recent ({recentTools.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('tools')}
                className="text-xs text-[#38BDF8] hover:underline cursor-pointer whitespace-nowrap"
              >
                Explore all
              </button>
            </div>

            {displayedTools.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[#71717A] dark:text-[#929292]">
                {toolsTab === 'favorites'
                  ? 'No pinned tools yet.'
                  : 'No recent tool runs yet.'}
              </div>
            ) : (
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                {displayedTools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => onOpenTool(tool.id)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F4F4F5] dark:hover:bg-[#171717] transition-colors text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {toolsTab === 'favorites' ? (
                          <Star className="w-3.5 h-3.5 text-[#EAB308] shrink-0 fill-[#EAB308]" />
                        ) : null}
                        <span className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">
                          {tool.name}
                        </span>
                      </div>
                      <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5 truncate">
                        {toolsTab === 'favorites' ? (
                          <>
                            {tool.category} · {runtimeLabel(tool.runtime)} ·{' '}
                            <span className={toolStatusColor(tool.status)}>{toolStatusLabel(tool.status)}</span>
                          </>
                        ) : (
                          `${tool.executionCount} runs · ${formatRelativeTime(tool.lastUsedAt)}`
                        )}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#71717A] dark:text-[#929292] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: Recent Reports + Compact Plugins */}
        <div className="space-y-5">
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
              <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#38BDF8]" />
                Recent Reports
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="text-xs text-[#38BDF8] hover:underline cursor-pointer"
              >
                All
              </button>
            </div>
            {recentReports.length === 0 ? (
              <p className="px-4 py-6 text-xs text-[#71717A] dark:text-[#929292]">No reports yet.</p>
            ) : (
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                {recentReports.slice(0, 4).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onNavigate('reports')}
                    className="w-full px-4 py-2.5 text-left hover:bg-[#F4F4F5] dark:hover:bg-[#171717] transition-colors cursor-pointer"
                  >
                    <p className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">{r.title}</p>
                    <p className="text-[11px] text-[#71717A] dark:text-[#929292] mt-0.5">
                      {r.category} · {formatRelativeTime(r.createdAt)}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
              <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Plugins</h2>
              <button
                type="button"
                onClick={() => onNavigate('plugins')}
                className="text-xs text-[#38BDF8] hover:underline cursor-pointer"
              >
                Manage
              </button>
            </div>
            <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
              {plugins.slice(0, 5).map((p) => (
                <div key={p.id} className="px-4 py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#18181B] dark:text-[#F5F5F5] truncate">{p.name}</span>
                  <span className={`flex items-center gap-1 shrink-0 ${p.enabled ? 'text-[#22C55E]' : 'text-[#71717A] dark:text-[#929292]'}`}>
                    {p.enabled ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                    {p.enabled ? 'On' : 'Off'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Expandable System Details (keeps info accessible without cluttering default view) */}
      <details className="group rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212]">
        <summary className="px-4 py-3 flex items-center justify-between gap-3 cursor-pointer text-xs font-medium text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5] list-none">
          <span className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${health.database.ok ? 'bg-[#22C55E]' : 'bg-[#EF4444]'}`} />
            System Details · {health.database.ok ? 'Database healthy' : 'Database degraded'} · {counts.vaultFiles} vault files
          </span>
          <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
        </summary>
        <dl className="px-4 pb-4 pt-2 border-t border-[#E4E4E7] dark:border-[#202020] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs">
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">Network</dt>
            <dd className={`font-medium mt-0.5 ${platform.isOnline ? 'text-[#22C55E]' : 'text-[#EAB308]'}`}>
              {platform.isOnline ? 'Online' : 'Offline'}
            </dd>
          </div>
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">Endpoint</dt>
            <dd className="font-mono mt-0.5 truncate">{health.boundHost}:{health.boundPort}</dd>
          </div>
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">Database</dt>
            <dd className="font-mono mt-0.5">{health.database.tableCount} tables</dd>
          </div>
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">Runtime</dt>
            <dd className="font-mono mt-0.5">{health.nodeVersion}</dd>
          </div>
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">Memory</dt>
            <dd className="font-mono mt-0.5">{formatBytes(health.memory.rssBytes)}</dd>
          </div>
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">Uptime</dt>
            <dd className="font-mono mt-0.5">{formatUptime(health.uptimeSeconds)}</dd>
          </div>
        </dl>
      </details>
    </div>
  );
}
