import {
  ArrowRight,
  RefreshCw,
  Search,
  Star,
  Terminal,
  Wrench,
  FileText,
  CheckCircle2,
  AlertCircle,
  ScanEye,
  Film,
  Globe,
} from 'lucide-react';
import type { NavSection, OverviewData } from '@/src/types/sentool';
import type { PlatformCapabilities } from '@/src/core/platformAdapter';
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
  if (loading && !overview) {
    return (
      <div className="space-y-6">
        <div className="h-10 w-64 rounded bg-[#E4E4E7] dark:bg-[#171717] animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] animate-pulse" />
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="rounded-lg border border-[#EF4444]/40 bg-[#FFFFFF] dark:bg-[#121212] p-6">
        <p className="text-sm font-medium text-[#EF4444]">Backend unreachable</p>
        <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">{error}</p>
        <button
          type="button"
          onClick={onRefresh}
          className="mt-4 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-sm font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer"
        >
          Retry connection
        </button>
      </div>
    );
  }

  if (!overview) return null;

  const { health, counts, favoriteTools, recentTools, activeTasks, recentReports, plugins } = overview;

  return (
    <div className="space-y-8">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            System Overview
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            One Platform. Unlimited Intelligence. · Universal Intelligence &amp; Security Toolkit
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs font-medium text-[#18181B] dark:text-[#F5F5F5] hover:bg-[#F4F4F5] dark:hover:bg-[#171717] transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => onNavigate('search')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#18181B] dark:bg-[#F5F5F5] text-[#FFFFFF] dark:text-[#080808] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            Search Everything
          </button>
        </div>
      </div>

      {/* Primary KPI row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Workspace metrics">
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
          <p className="text-xs text-[#71717A] dark:text-[#929292]">Ready tools</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
            {counts.toolsReady}
            <span className="text-sm font-normal text-[#71717A] dark:text-[#929292]"> / {counts.toolsTotal}</span>
          </p>
          <p className="mt-1 text-xs text-[#71717A] dark:text-[#929292]">
            {counts.toolsPlanned} adapter or planned
          </p>
        </div>

        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
          <p className="text-xs text-[#71717A] dark:text-[#929292]">Active tasks</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
            {counts.activeTasks}
          </p>
          <p className="mt-1 text-xs text-[#71717A] dark:text-[#929292] tabular-nums">
            {counts.totalTasks} total recorded
          </p>
        </div>

        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
          <p className="text-xs text-[#71717A] dark:text-[#929292]">Saved reports</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
            {counts.reports}
          </p>
          <p className="mt-1 text-xs text-[#71717A] dark:text-[#929292] tabular-nums">
            {counts.vaultFiles} vault files stored
          </p>
        </div>

        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
          <p className="text-xs text-[#71717A] dark:text-[#929292]">Plugins active</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
            {counts.pluginsEnabled}
            <span className="text-sm font-normal text-[#71717A] dark:text-[#929292]"> / {counts.pluginsTotal}</span>
          </p>
          <p className="mt-1 text-xs text-[#22C55E]">
            SQLite {health.database.ok ? 'healthy' : 'degraded'}
          </p>
        </div>
      </section>

      {/* Quick actions */}
      <section className="space-y-3" aria-label="Quick actions">
        <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Quick Actions</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            { label: 'Visual Intelligence', sub: 'OCR, symbols & forensics', icon: ScanEye, nav: 'visual' as NavSection },
            { label: 'Media & Audio Intel', sub: 'Frames, OCR & local Whisper', icon: Film, nav: 'media' as NavSection },
            { label: 'OSINT Reconnaissance', sub: 'Domain, IP, username & email', icon: Globe, nav: 'osint' as NavSection },
            { label: 'View Reports', sub: 'Export JSON, PDF or HTML', icon: FileText, nav: 'reports' as NavSection },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => onNavigate(item.nav)}
                className="flex items-start gap-3 p-3.5 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] hover:border-[#38BDF8]/60 text-left transition-colors cursor-pointer"
              >
                <Icon className="w-4 h-4 text-[#38BDF8] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">{item.label}</p>
                  <p className="text-xs text-[#71717A] dark:text-[#929292] truncate">{item.sub}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Two-column workspace grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 cols: Favorites + Active tasks + Recent tools */}
        <div className="lg:col-span-2 space-y-6">
          {/* Active tasks */}
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
              <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Active Tasks</h2>
              <span className="text-xs font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                {activeTasks.length} running
              </span>
            </div>
            {activeTasks.length === 0 ? (
              <div className="px-4 py-6 text-sm text-[#71717A] dark:text-[#929292] flex items-center justify-between gap-4">
                <span>No background tasks are currently queued or running.</span>
                <button
                  type="button"
                  onClick={() => onNavigate('tools')}
                  className="text-xs font-medium text-[#38BDF8] hover:underline whitespace-nowrap cursor-pointer"
                >
                  Open Tool Explorer
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                {activeTasks.map((task) => (
                  <div key={task.id} className="px-4 py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">{task.toolName}</p>
                      <p className="text-xs text-[#71717A] dark:text-[#929292] font-mono tabular-nums mt-0.5">
                        {task.id} · <span className={taskStatusColor(task.status)}>{task.status}</span> · {task.progress}%
                      </p>
                      <div className="mt-2 h-1.5 w-full rounded bg-[#E4E4E7] dark:bg-[#202020] overflow-hidden">
                        <div
                          className="h-full bg-[#38BDF8] transition-all duration-200"
                          style={{ width: `${task.progress}%` }}
                        />
                      </div>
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
            )}
          </section>

          {/* Favorite tools */}
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
              <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Favorite Tools</h2>
              <button
                type="button"
                onClick={() => onNavigate('favorites')}
                className="text-xs text-[#38BDF8] hover:underline cursor-pointer"
              >
                Manage
              </button>
            </div>
            {favoriteTools.length === 0 ? (
              <div className="px-4 py-6 text-sm text-[#71717A] dark:text-[#929292]">
                No tools pinned yet. Star a tool in the Tool Explorer for quick access.
              </div>
            ) : (
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                {favoriteTools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => onOpenTool(tool.id)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-4 hover:bg-[#F4F4F5] dark:hover:bg-[#171717] transition-colors text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Star className="w-3.5 h-3.5 text-[#EAB308] shrink-0 fill-[#EAB308]" />
                        <span className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">
                          {tool.name}
                        </span>
                      </div>
                      <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5 truncate">
                        {tool.category} · {runtimeLabel(tool.runtime)} ·{' '}
                        <span className={toolStatusColor(tool.status)}>{toolStatusLabel(tool.status)}</span>
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#71717A] dark:text-[#929292] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Recently used tools */}
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
              <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Recently Used Tools</h2>
            </div>
            {recentTools.length === 0 ? (
              <div className="px-4 py-6 text-sm text-[#71717A] dark:text-[#929292]">
                Run a ready tool to track execution history here.
              </div>
            ) : (
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                {recentTools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => onOpenTool(tool.id)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-4 hover:bg-[#F4F4F5] dark:hover:bg-[#171717] transition-colors text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">{tool.name}</p>
                      <p className="text-xs text-[#71717A] dark:text-[#929292] font-mono tabular-nums mt-0.5">
                        {tool.executionCount} runs · {formatRelativeTime(tool.lastUsedAt)}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#71717A] dark:text-[#929292] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right column: Environment + Recent Reports + Plugins */}
        <div className="space-y-6">
          {/* Runtime & Network status */}
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
            <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">System &amp; Network</h2>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-[#71717A] dark:text-[#929292]">Connectivity</dt>
                <dd className={`font-medium ${platform.isOnline ? 'text-[#22C55E]' : 'text-[#EAB308]'}`}>
                  {platform.isOnline ? 'Online' : 'Offline'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#71717A] dark:text-[#929292]">Local API</dt>
                <dd className="font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
                  {health.boundHost}:{health.boundPort}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#71717A] dark:text-[#929292]">Database</dt>
                <dd className="font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
                  {health.database.file} · {health.database.tableCount} tables
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#71717A] dark:text-[#929292]">Runtime</dt>
                <dd className="font-mono text-[#18181B] dark:text-[#F5F5F5]">
                  {health.nodeVersion} · {health.platform}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#71717A] dark:text-[#929292]">Memory (RSS)</dt>
                <dd className="font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
                  {formatBytes(health.memory.rssBytes)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#71717A] dark:text-[#929292]">Uptime</dt>
                <dd className="font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
                  {formatUptime(health.uptimeSeconds)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#71717A] dark:text-[#929292]">Client OS</dt>
                <dd className="capitalize text-[#18181B] dark:text-[#F5F5F5]">{platform.detectedOs}</dd>
              </div>
            </dl>
          </section>

          {/* Recent reports */}
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
              <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Recent Reports</h2>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="text-xs text-[#38BDF8] hover:underline cursor-pointer"
              >
                View all
              </button>
            </div>
            {recentReports.length === 0 ? (
              <div className="px-4 py-5 text-xs text-[#71717A] dark:text-[#929292]">No reports saved yet.</div>
            ) : (
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                {recentReports.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onNavigate('reports')}
                    className="w-full px-4 py-3 text-left hover:bg-[#F4F4F5] dark:hover:bg-[#171717] transition-colors cursor-pointer"
                  >
                    <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">{r.title}</p>
                    <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5 tabular-nums">
                      {r.category} · {formatRelativeTime(r.createdAt)}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Installed plugins */}
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
              <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Installed Plugins</h2>
              <button
                type="button"
                onClick={() => onNavigate('plugins')}
                className="text-xs text-[#38BDF8] hover:underline cursor-pointer"
              >
                Manage
              </button>
            </div>
            <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
              {plugins.map((p) => (
                <div key={p.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#18181B] dark:text-[#F5F5F5] truncate">{p.name}</span>
                  <span className={`flex items-center gap-1 shrink-0 ${p.enabled ? 'text-[#22C55E]' : 'text-[#71717A] dark:text-[#929292]'}`}>
                    {p.enabled ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                    {p.enabled ? 'Enabled' : 'Off'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
