import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Star,
  Play,
  AlertTriangle,
  Copy,
  Check,
  FilePlus2,
  ShieldCheck,
} from 'lucide-react';
import type { SentoolTask, SentoolTool } from '@/src/types/sentool';
import { sentoolApi } from '@/src/services/api';
import { PERMISSION_CATALOG } from '@/src/core/permissions';
import { PLATFORM_LABELS } from '@/src/core/platformAdapter';
import {
  formatRelativeTime,
  runtimeLabel,
  taskStatusColor,
  toolStatusColor,
  toolStatusLabel,
} from '../format';

interface ToolDetailViewProps {
  toolId: string;
  onBack: () => void;
  onToggleFavorite: (toolId: string) => void;
  onNotify: (title: string, tone: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
  onDataChanged: () => void;
  onOpenVisual?: (tab?: 'overview' | 'metadata') => void;
  onOpenSection?: (section: 'media' | 'osint' | 'network' | 'forensics' | 'devtools' | 'system') => void;
}

export function ToolDetailView({
  toolId,
  onBack,
  onToggleFavorite,
  onNotify,
  onDataChanged,
  onOpenVisual,
  onOpenSection,
}: ToolDetailViewProps) {
  const [tool, setTool] = useState<SentoolTool | null>(null);
  const [recentTasks, setRecentTasks] = useState<SentoolTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [activeTask, setActiveTask] = useState<SentoolTask | null>(null);
  const [copied, setCopied] = useState(false);

  const loadDetail = async () => {
    setLoading(true);
    try {
      const data = await sentoolApi.toolDetail(toolId);
      setTool(data.tool);
      setRecentTasks(data.recentTasks);
      const defaults: Record<string, string> = {};
      for (const field of data.tool.inputSchema) {
        defaults[field.key] = field.defaultValue ?? '';
      }
      setFormValues(defaults);
      if (data.recentTasks[0]) {
        setActiveTask(data.recentTasks[0]);
      }
    } catch (err) {
      onNotify('Failed to load tool', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolId]);

  // Poll active task while queued or running
  useEffect(() => {
    if (!activeTask || (activeTask.status !== 'queued' && activeTask.status !== 'running')) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await sentoolApi.taskDetail(activeTask.id);
        setActiveTask(res.task);
        if (res.task.status !== 'queued' && res.task.status !== 'running') {
          const refreshed = await sentoolApi.toolDetail(toolId);
          setTool(refreshed.tool);
          setRecentTasks(refreshed.recentTasks);
          onDataChanged();
          if (res.task.status === 'completed') {
            onNotify('Task completed', 'success', `${res.task.toolName} finished locally.`);
          } else if (res.task.status === 'failed') {
            onNotify('Task failed', 'error', res.task.errorMessage || undefined);
          }
        }
      } catch {
        // stop silently on network error
      }
    }, 300);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTask?.id, activeTask?.status, toolId]);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tool) return;
    setSubmitting(true);
    try {
      const res = await sentoolApi.executeTool(tool.id, formValues);
      setActiveTask(res.task);
      setRecentTasks((prev) => [res.task, ...prev]);
      onNotify('Task queued', 'info', `${tool.name} execution started.`);
    } catch (err) {
      onNotify('Execution blocked', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyOutput = async () => {
    if (!activeTask?.output) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(activeTask.output, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('Clipboard unavailable', 'warning');
    }
  };

  const handleSaveAsReport = async () => {
    if (!tool || !activeTask || !activeTask.output) return;
    try {
      await sentoolApi.createReport({
        title: `${tool.name} — ${activeTask.id}`,
        summary: `Saved local output from ${tool.name} (${tool.id}).`,
        category: tool.category,
        toolId: tool.id,
        taskId: activeTask.id,
        content: activeTask.output,
        format: 'json',
      });
      onDataChanged();
      onNotify('Report saved', 'success', 'Added to Report Center and local search index.');
    } catch (err) {
      onNotify('Could not save report', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleFavoriteClick = () => {
    if (!tool) return;
    setTool({ ...tool, isFavorite: !tool.isFavorite });
    onToggleFavorite(tool.id);
  };

  if (loading || !tool) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-40 rounded bg-[#E4E4E7] dark:bg-[#171717] animate-pulse" />
        <div className="h-48 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5] cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Tool Explorer
      </button>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-[#E4E4E7] dark:border-[#202020]">
        <div>
          <p className="text-xs text-[#71717A] dark:text-[#929292]">
            <span className="font-mono">{tool.id}</span> · {tool.category} · v{tool.version} ·{' '}
            <span className={`font-medium ${toolStatusColor(tool.status)}`}>{toolStatusLabel(tool.status)}</span>
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5] mt-1">
            {tool.name}
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-2 max-w-2xl">{tool.description}</p>
        </div>
        <button
          type="button"
          onClick={handleFavoriteClick}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Star className={`w-3.5 h-3.5 ${tool.isFavorite ? 'text-[#EAB308] fill-[#EAB308]' : ''}`} />
          {tool.isFavorite ? 'Pinned' : 'Pin tool'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Runner column */}
        <div className="lg:col-span-2 space-y-6">
          {tool.status !== 'ready' ? (
            <div className="rounded-lg border border-[#EAB308]/40 bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-2">
              <div className="flex items-center gap-2 text-[#EAB308] font-medium text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Unavailable in Foundation Mode
              </div>
              <p className="text-sm text-[#71717A] dark:text-[#929292]">{tool.docSummary}</p>
              <p className="text-xs font-mono text-[#71717A] dark:text-[#929292] pt-1">
                Required runtime adapter: {runtimeLabel(tool.runtime)}
                {tool.requiresNetwork ? ' · Requires outbound network permission' : ' · Offline compatible once installed'}
              </p>
            </div>
          ) : tool.id === 'media.local-ocr' || tool.id === 'media.exif-inspector' ? (
            <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                Interactive Visual Workspace Available
              </h2>
              <p className="text-xs text-[#71717A] dark:text-[#929292] leading-relaxed">
                This module runs inside the SENTOOL Visual Intelligence Engine with drag-and-drop image upload, interactive bounding-box overlays, English/Hindi OCR, barcode decoding, EXIF/IPTC/XMP inspection, and ELA forensics.
              </p>
              <button
                type="button"
                onClick={() => onOpenVisual?.(tool.id === 'media.exif-inspector' ? 'metadata' : 'overview')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Open Visual Intelligence Engine
              </button>
            </div>
          ) : tool.id === 'media.video-intel' ? (
            <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                Interactive Media &amp; Audio Workspace Available
              </h2>
              <p className="text-xs text-[#71717A] dark:text-[#929292] leading-relaxed">
                Analyze video uploads with FFmpeg frame/keyframe/scene extraction, multi-frame OCR merging, embedded subtitle extraction, audio waveforms, and local Whisper speech-to-text.
              </p>
              <button
                type="button"
                onClick={() => onOpenSection?.('media')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Open Media Intelligence Workspace
              </button>
            </div>
          ) : tool.id.startsWith('osint.') ? (
            <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                Interactive OSINT Reconnaissance Workspace Available
              </h2>
              <p className="text-xs text-[#71717A] dark:text-[#929292] leading-relaxed">
                Execute public DNS/RDAP/TLS/crt.sh/HTTP domain checks, ASN/IP lookups, GitHub &amp; platform handle enumeration, mail authentication inspection, and encrypted API provider management.
              </p>
              <button
                type="button"
                onClick={() => onOpenSection?.('osint')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Open OSINT Reconnaissance Workspace
              </button>
            </div>
          ) : tool.id === 'net.pcap-analyzer' || tool.id === 'net.diagnostics-suite' ? (
            <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                Interactive Network &amp; PCAP Workspace Available
              </h2>
              <p className="text-xs text-[#71717A] dark:text-[#929292] leading-relaxed">
                Inspect live host interfaces, TCP/UDP socket tables, DNS/Latency/TLS/HTTP diagnostics, or dissect <span className="font-mono">.pcap</span> and <span className="font-mono">.pcapng</span> captures offline.
              </p>
              <button
                type="button"
                onClick={() => onOpenSection?.('network')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Open Network &amp; PCAP Workspace
              </button>
            </div>
          ) : tool.id === 'forensics.file-inspector' ? (
            <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                Digital Forensics Lab Available
              </h2>
              <p className="text-xs text-[#71717A] dark:text-[#929292] leading-relaxed">
                Analyze signatures, SHA-256/512/MD5/SHA-1 digests, EXIF/PDF/ZIP/OOXML structures, log severities, and chain-of-custody records non-destructively.
              </p>
              <button
                type="button"
                onClick={() => onOpenSection?.('forensics')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Open Digital Forensics Lab
              </button>
            </div>
          ) : tool.id === 'dev.toolbox-suite' ? (
            <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                Developer Toolbox Workspace Available
              </h2>
              <p className="text-xs text-[#71717A] dark:text-[#929292] leading-relaxed">
                Format and inspect JSON, XML, YAML, CSV, Unicode codepoints, JWT tokens, WebCrypto hashes, QR codes, and public GitHub repositories.
              </p>
              <button
                type="button"
                onClick={() => onOpenSection?.('devtools')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Open Developer Toolbox
              </button>
            </div>
          ) : tool.id === 'sys.host-inspector' ? (
            <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                System Intelligence Workspace Available
              </h2>
              <p className="text-xs text-[#71717A] dark:text-[#929292] leading-relaxed">
                Inspect live OS/kernel metrics, CPU load, memory, disk mounts, running processes, and cross-platform capability boundaries.
              </p>
              <button
                type="button"
                onClick={() => onOpenSection?.('system')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Open System Intelligence
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleRun}
              className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4"
            >
              <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Execute Locally</h2>

              {tool.inputSchema.map((field) => (
                <div key={field.key} className="space-y-1.5">
                  <label
                    htmlFor={`field-${field.key}`}
                    className="block text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]"
                  >
                    {field.label}
                  </label>
                  {field.type === 'textarea' ? (
                    <textarea
                      id={`field-${field.key}`}
                      rows={4}
                      required={field.required}
                      value={formValues[field.key] ?? ''}
                      onChange={(e) => setFormValues({ ...formValues, [field.key]: e.target.value })}
                      placeholder={field.placeholder}
                      className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-sm font-mono text-[#18181B] dark:text-[#F5F5F5] placeholder-[#71717A] dark:placeholder-[#929292] focus:border-[#38BDF8] focus:outline-none"
                    />
                  ) : field.type === 'select' ? (
                    <select
                      id={`field-${field.key}`}
                      value={formValues[field.key] ?? ''}
                      onChange={(e) => setFormValues({ ...formValues, [field.key]: e.target.value })}
                      className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-sm text-[#18181B] dark:text-[#F5F5F5] focus:border-[#38BDF8] focus:outline-none"
                    >
                      {(field.options ?? []).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={`field-${field.key}`}
                      type={field.type === 'password' ? 'password' : 'text'}
                      required={field.required}
                      value={formValues[field.key] ?? ''}
                      onChange={(e) => setFormValues({ ...formValues, [field.key]: e.target.value })}
                      placeholder={field.placeholder}
                      className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-sm font-mono text-[#18181B] dark:text-[#F5F5F5] placeholder-[#71717A] dark:placeholder-[#929292] focus:border-[#38BDF8] focus:outline-none"
                    />
                  )}
                  {field.helpText ? (
                    <p className="text-xs text-[#71717A] dark:text-[#929292]">{field.helpText}</p>
                  ) : null}
                </div>
              ))}

              <div className="pt-1 flex items-center gap-3">
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-sm font-semibold hover:bg-[#38BDF8]/90 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Play className="w-4 h-4" />
                  {submitting ? 'Starting…' : 'Run Tool'}
                </button>
                <span className="text-xs text-[#71717A] dark:text-[#929292]">
                  Runs offline on {runtimeLabel(tool.runtime)}
                </span>
              </div>
            </form>
          )}

          {/* Task output */}
          {activeTask ? (
            <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
                <div className="text-xs font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                  <span className="text-[#18181B] dark:text-[#F5F5F5] font-medium">{activeTask.id}</span>
                  {' · '}
                  <span className={taskStatusColor(activeTask.status)}>{activeTask.status}</span>
                  {' · '}
                  {activeTask.progress}%
                </div>
                {activeTask.output ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyOutput}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-[#22C55E]" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? 'Copied' : 'Copy JSON'}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveAsReport}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs text-[#38BDF8] hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      Save report
                    </button>
                  </div>
                ) : null}
              </div>

              {(activeTask.status === 'queued' || activeTask.status === 'running') && (
                <div className="h-1 bg-[#E4E4E7] dark:bg-[#202020]">
                  <div
                    className="h-full bg-[#38BDF8] transition-all duration-200"
                    style={{ width: `${activeTask.progress}%` }}
                  />
                </div>
              )}

              <div className="p-4">
                {activeTask.errorMessage ? (
                  <p className="text-sm text-[#EF4444] font-mono">{activeTask.errorMessage}</p>
                ) : activeTask.output ? (
                  <pre className="text-xs font-mono text-[#18181B] dark:text-[#F5F5F5] bg-[#F4F4F5] dark:bg-[#0D0D0D] border border-[#E4E4E7] dark:border-[#202020] rounded-md p-3.5 overflow-x-auto max-h-96">
                    {JSON.stringify(activeTask.output, null, 2)}
                  </pre>
                ) : (
                  <p className="text-xs text-[#71717A] dark:text-[#929292]">Processing task in background queue…</p>
                )}
              </div>
            </section>
          ) : null}
        </div>

        {/* Metadata sidebar */}
        <div className="space-y-4">
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
            <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Documentation</h2>
            <p className="text-xs text-[#71717A] dark:text-[#929292] leading-relaxed">{tool.docSummary}</p>
          </section>

          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2.5">
            <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Platform Compatibility</h2>
            <p className="text-xs text-[#71717A] dark:text-[#929292] leading-relaxed">
              {tool.platforms.map((p) => PLATFORM_LABELS[p]).join(' · ')}
            </p>
            <p className="text-xs text-[#71717A] dark:text-[#929292] pt-1 border-t border-[#E4E4E7] dark:border-[#202020]">
              Runtime: <span className="text-[#18181B] dark:text-[#F5F5F5]">{runtimeLabel(tool.runtime)}</span>
              {' · '}
              {tool.requiresNetwork ? 'Network required' : 'Offline capable'}
            </p>
          </section>

          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2.5">
            <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#22C55E]" />
              Permissions
            </h2>
            {tool.permissions.length === 0 ? (
              <p className="text-xs text-[#71717A] dark:text-[#929292]">
                None required. Executes purely on supplied input inside local memory.
              </p>
            ) : (
              <ul className="space-y-2">
                {tool.permissions.map((permId) => {
                  const meta = PERMISSION_CATALOG[permId];
                  return (
                    <li key={permId} className="text-xs">
                      <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">{meta.label}</p>
                      <p className="text-[#71717A] dark:text-[#929292]">{meta.description}</p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {recentTasks.length > 0 ? (
            <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
                <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Recent Runs</h2>
              </div>
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                {recentTasks.slice(0, 5).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTask(t)}
                    className={`w-full px-4 py-2.5 flex items-center justify-between text-xs text-left hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer ${
                      activeTask?.id === t.id ? 'bg-[#F4F4F5] dark:bg-[#171717]' : ''
                    }`}
                  >
                    <span className="font-mono text-[#18181B] dark:text-[#F5F5F5]">{t.id}</span>
                    <span className="tabular-nums text-[#71717A] dark:text-[#929292]">
                      <span className={taskStatusColor(t.status)}>{t.status}</span> · {formatRelativeTime(t.createdAt)}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
