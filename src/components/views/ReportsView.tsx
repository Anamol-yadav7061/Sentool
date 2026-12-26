import { useCallback, useEffect, useState } from 'react';
import { Plus, Download, Trash2, X, Search, AlertTriangle } from 'lucide-react';
import type { SentoolReport } from '@/src/types/sentool';
import type { InvestigationProject } from '@/src/types/mediaOsint';
import { sentoolApi } from '@/src/services/api';
import { mediaOsintApi } from '@/src/services/mediaOsintApi';
import { downloadAuthenticated } from '@/src/services/authToken';
import { formatTimestamp } from '../format';

interface ReportsViewProps {
  onNotify: (title: string, tone: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
  onDataChanged: () => void;
}

const EXPORT_FORMATS = ['pdf', 'html', 'json', 'csv', 'txt', 'md'] as const;

export function ReportsView({ onNotify, onDataChanged }: ReportsViewProps) {
  const [reports, setReports] = useState<SentoolReport[]>([]);
  const [projects, setProjects] = useState<InvestigationProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SentoolReport | null>(null);

  // Filters
  const [searchQ, setSearchQ] = useState('');
  const [filterCat, setFilterCat] = useState('all');
  const [filterProjectId, setFilterProjectId] = useState('');

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [category, setCategory] = useState('OSINT');
  const [projectId, setProjectId] = useState('');
  const [sourceRefsRaw, setSourceRefsRaw] = useState('');
  const [technicalNotes, setTechnicalNotes] = useState('');
  const [privacyWarning, setPrivacyWarning] = useState('');
  const [notes, setNotes] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, projRes] = await Promise.all([
        sentoolApi.reports({
          q: searchQ.trim() || undefined,
          category: filterCat !== 'all' ? filterCat : undefined,
          projectId: filterProjectId || undefined,
        }),
        mediaOsintApi.listProjects(),
      ]);
      setReports(res.reports);
      setProjects(projRes.projects);
      setSelected((prev) => (prev && res.reports.some((r) => r.id === prev.id) ? res.reports.find((r) => r.id === prev.id)! : res.reports[0] ?? null));
    } catch (err) {
      onNotify('Failed to load reports', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [searchQ, filterCat, filterProjectId, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      const sourceRefs = sourceRefsRaw
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await sentoolApi.createReport({
        title: title.trim(),
        summary: summary.trim() || 'Manual investigator report.',
        category,
        projectId: projectId || null,
        sourceRefs,
        technicalNotes: technicalNotes.trim(),
        privacyWarning: privacyWarning.trim(),
        content: { notes: notes.trim() },
        format: 'json',
      });
      setReports((prev) => [res.report, ...prev]);
      setSelected(res.report);
      setTitle('');
      setSummary('');
      setNotes('');
      setSourceRefsRaw('');
      setTechnicalNotes('');
      setPrivacyWarning('');
      setShowCreate(false);
      onDataChanged();
      onNotify('Report created', 'success');
    } catch (err) {
      onNotify('Could not create report', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await sentoolApi.deleteReport(id);
      setReports((prev) => prev.filter((r) => r.id !== id));
      if (selected?.id === id) setSelected(null);
      onDataChanged();
      onNotify('Report deleted', 'warning');
    } catch (err) {
      onNotify('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleExport = async (rep: SentoolReport, fmt: (typeof EXPORT_FORMATS)[number]) => {
    try {
      await downloadAuthenticated(
        `/api/reports/${encodeURIComponent(rep.id)}/export?format=${fmt}`,
        `${rep.title}.${fmt}`
      );
      onNotify(`Report exported (${fmt.toUpperCase()})`, 'success');
    } catch (err) {
      onNotify('Export failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            Report Center
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Structured intelligence reports with project links, source references, privacy notices, and PDF, HTML, JSON, CSV, TXT, and Markdown exports.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer self-start sm:self-auto"
        >
          {showCreate ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {showCreate ? 'Cancel' : 'New Report'}
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3">
        <div className="flex-1 min-w-[200px] flex items-center gap-2 px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717]">
          <Search className="w-3.5 h-3.5 text-[#71717A]" />
          <input
            type="text"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Search report titles, summaries, or technical notes…"
            className="w-full bg-transparent text-xs focus:outline-none"
          />
        </div>
        <select
          aria-label="Filter by category"
          value={filterCat}
          onChange={(e) => setFilterCat(e.target.value)}
          className="rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5 text-xs"
        >
          <option value="all">All Categories</option>
          <option value="OSINT">OSINT</option>
          <option value="Cybersecurity">Cybersecurity</option>
          <option value="Digital Forensics">Digital Forensics</option>
          <option value="Network">Network</option>
          <option value="System">System</option>
        </select>
        <select
          aria-label="Filter by investigation project"
          value={filterProjectId}
          onChange={(e) => setFilterProjectId(e.target.value)}
          className="rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5 text-xs"
        >
          <option value="">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      </div>

      {showCreate ? (
        <form
          onSubmit={handleCreate}
          className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4 text-xs"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="block font-medium">Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Network Subnet Audit Summary"
                className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="block font-medium">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-xs"
              >
                <option value="OSINT">OSINT</option>
                <option value="Cybersecurity">Cybersecurity</option>
                <option value="Digital Forensics">Digital Forensics</option>
                <option value="Network">Network</option>
                <option value="System">System</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="block font-medium">Linked Investigation Project</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-xs"
              >
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="block font-medium">Summary</label>
              <input
                type="text"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Brief overview of findings"
                className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="block font-medium">Privacy / Sensitivity Notice</label>
              <input
                type="text"
                value={privacyWarning}
                onChange={(e) => setPrivacyWarning(e.target.value)}
                placeholder="Optional warning (e.g. Contains internal IP addresses)"
                className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="block font-medium">Source References (comma or newline separated)</label>
              <textarea
                rows={3}
                value={sourceRefsRaw}
                onChange={(e) => setSourceRefsRaw(e.target.value)}
                placeholder="sha256:..., https://..., Vault Artifact #1"
                className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="block font-medium">Technical Notes</label>
              <textarea
                rows={3}
                value={technicalNotes}
                onChange={(e) => setTechnicalNotes(e.target.value)}
                placeholder="Methodology notes, tool versions, environment caveats…"
                className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="block font-medium">Detailed Findings Payload</label>
            <textarea
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Record structured observations, hashes, or artifacts..."
              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-xs font-mono"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer"
          >
            Save Report
          </button>
        </form>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020] text-xs text-[#71717A] dark:text-[#929292]">
            {reports.length} matching reports
          </div>
          {loading ? (
            <div className="p-6 text-center text-xs text-[#71717A] dark:text-[#929292]">Loading…</div>
          ) : reports.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#71717A] dark:text-[#929292]">
              No reports match filter. Create one above or save output from an analysis module.
            </div>
          ) : (
            <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020] max-h-[600px] overflow-y-auto">
              {reports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelected(r)}
                  className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                    selected?.id === r.id
                      ? 'bg-[#F4F4F5] dark:bg-[#171717]'
                      : 'hover:bg-[#F4F4F5]/70 dark:hover:bg-[#171717]/60'
                  }`}
                >
                  <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">{r.title}</p>
                  <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5 tabular-nums">
                    {r.category} · {formatTimestamp(r.createdAt)}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5">
          {!selected ? (
            <div className="py-12 text-center text-sm text-[#71717A] dark:text-[#929292]">
              Select a report to inspect its structured contents and export options.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col gap-3 pb-4 border-b border-[#E4E4E7] dark:border-[#202020]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-mono text-[#71717A] dark:text-[#929292]">
                      {selected.id} · {selected.category} · {formatTimestamp(selected.createdAt)}
                    </p>
                    <h2 className="text-lg font-semibold text-[#18181B] dark:text-[#F5F5F5] mt-1">{selected.title}</h2>
                    <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">{selected.summary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(selected.id)}
                    className="p-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] text-[#EF4444] hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer shrink-0"
                    aria-label="Delete report"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {EXPORT_FORMATS.map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => void handleExport(selected, fmt)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs font-mono uppercase hover:border-[#38BDF8] hover:text-[#38BDF8] cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>

              {selected.privacyWarning ? (
                <div className="rounded border border-[#EAB308]/40 bg-[#EAB308]/10 px-3 py-2 flex items-center gap-2 text-xs text-[#EAB308]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{selected.privacyWarning}</span>
                </div>
              ) : null}

              {selected.sourceRefs && selected.sourceRefs.length > 0 ? (
                <div className="text-xs space-y-1">
                  <span className="font-medium">Source References:</span>
                  <ul className="list-disc pl-5 font-mono text-[11px] text-[#71717A] dark:text-[#929292]">
                    {selected.sourceRefs.map((ref, idx) => (
                      <li key={idx}>{ref}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {selected.technicalNotes ? (
                <div className="text-xs space-y-1">
                  <span className="font-medium">Technical Notes:</span>
                  <p className="text-[#71717A] dark:text-[#929292]">{selected.technicalNotes}</p>
                </div>
              ) : null}

              <pre className="text-xs font-mono text-[#18181B] dark:text-[#F5F5F5] bg-[#F4F4F5] dark:bg-[#0D0D0D] border border-[#E4E4E7] dark:border-[#202020] rounded-md p-4 overflow-x-auto max-h-96">
                {JSON.stringify(selected.content, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
