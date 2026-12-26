import { useCallback, useEffect, useState } from 'react';
import {
  Briefcase,
  Plus,
  Trash2,
  FileText,
  Download,
  Clock,
  Link2,
  StickyNote,
  FolderOpen,
  ShieldCheck,
  ExternalLink,
  Check,
  GitFork,
} from 'lucide-react';
import { mediaOsintApi } from '@/src/services/mediaOsintApi';
import { sentoolApi } from '@/src/services/api';
import { visualApi } from '@/src/services/visualApi';
import { downloadAuthenticated } from '@/src/services/authToken';
import type { InvestigationItem, InvestigationProject } from '@/src/types/mediaOsint';
import { formatRelativeTime } from '../format';

interface InvestigationsViewProps {
  onNotify: (title: string, tone: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
  onDataChanged: () => void;
}

export function InvestigationsView({ onNotify, onDataChanged }: InvestigationsViewProps) {
  const [projects, setProjects] = useState<InvestigationProject[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeProject, setActiveProject] = useState<InvestigationProject | null>(null);
  const [items, setItems] = useState<InvestigationItem[]>([]);
  const [viewMode, setViewMode] = useState<'cards' | 'timeline' | 'graph'>('cards');
  const [selectedGraphNodeId, setSelectedGraphNodeId] = useState<string | null>(null);
  const [linkTargetId, setLinkTargetId] = useState<string>('');
  const [loading, setLoading] = useState(true);

  // New Project form
  const [newTitle, setNewTitle] = useState('');
  const [newScope, setNewScope] = useState('');
  const [creating, setCreating] = useState(false);

  // Analyst Note form
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteUrl, setNoteUrl] = useState('');

  // Inline item note editor
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');

  // Attach Local Evidence Picker
  const [pickerOpen, setPickerOpen] = useState(false);
  const [evidenceOptions, setEvidenceOptions] = useState<
    Array<{
      type: InvestigationItem['itemType'];
      id: string;
      title: string;
      sourceName: string;
      collectedAt: string;
      payload: Record<string, unknown>;
    }>
  >([]);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mediaOsintApi.listProjects();
      setProjects(res.projects);
      if (res.projects.length > 0 && !activeId) {
        setActiveId(res.projects[0].id);
      } else if (res.projects.length === 0) {
        setActiveId(null);
        setActiveProject(null);
        setItems([]);
      }
    } catch (err) {
      onNotify('Failed to load investigations', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeId, onNotify]);

  const loadProjectDetail = useCallback(async (id: string) => {
    try {
      const res = await mediaOsintApi.getProject(id);
      setActiveProject(res.project);
      setItems(res.items);
    } catch (err) {
      onNotify('Could not load project', 'error', err instanceof Error ? err.message : undefined);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    if (activeId) {
      void loadProjectDetail(activeId);
    }
  }, [activeId, loadProjectDetail]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    try {
      const res = await mediaOsintApi.createProject(newTitle.trim(), newScope.trim());
      setProjects((prev) => [res.project, ...prev]);
      setActiveId(res.project.id);
      setNewTitle('');
      setNewScope('');
      onNotify('Investigation created', 'success', res.project.title);
    } catch (err) {
      onNotify('Creation failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteProject = async (id: string) => {
    try {
      await mediaOsintApi.deleteProject(id);
      const remaining = projects.filter((p) => p.id !== id);
      setProjects(remaining);
      setActiveId(remaining[0]?.id ?? null);
      onNotify('Investigation deleted', 'info');
    } catch (err) {
      onNotify('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeId || !noteTitle.trim()) return;
    try {
      await mediaOsintApi.addProjectItem(activeId, {
        itemType: 'note',
        title: noteTitle.trim(),
        sourceName: 'Analyst Field Note',
        sourceUrl: noteUrl.trim(),
        noteText: noteBody.trim(),
        payload: { category: 'analyst-note' },
      });
      setNoteTitle('');
      setNoteBody('');
      setNoteUrl('');
      await loadProjectDetail(activeId);
      await loadProjects();
      onNotify('Note added to case', 'success');
    } catch (err) {
      onNotify('Could not add note', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleSaveItemNote = async (itemId: string) => {
    try {
      await mediaOsintApi.updateProjectItem(itemId, { noteText: editingNoteText });
      setEditingNoteId(null);
      if (activeId) await loadProjectDetail(activeId);
      onNotify('Annotation updated', 'success');
    } catch (err) {
      onNotify('Update failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleToggleLink = async (item: InvestigationItem, targetId: string) => {
    const exists = item.linkedItemIds.includes(targetId);
    const next = exists ? item.linkedItemIds.filter((x) => x !== targetId) : [...item.linkedItemIds, targetId];
    try {
      await mediaOsintApi.updateProjectItem(item.id, { linkedItemIds: next });
      if (activeId) await loadProjectDetail(activeId);
    } catch {
      // ignore
    }
  };

  const openEvidencePicker = async () => {
    setPickerOpen((v) => !v);
    try {
      const [vaultRes, visRes, mediaRes, forRes, pcapRes] = await Promise.all([
        sentoolApi.files(),
        visualApi.listImages(),
        mediaOsintApi.listVideos(),
        sentoolApi.forensicRecords(),
        mediaOsintApi.listPcaps(),
      ]);
      const opts = [
        ...visRes.images.map((im) => ({
          type: 'image' as const,
          id: im.id,
          title: `Image: ${im.fileName}`,
          sourceName: 'Visual Intelligence Engine',
          collectedAt: im.createdAt,
          payload: { sha256: im.sha256, width: im.width, height: im.height, ocrText: im.lastOcr?.fullText?.slice(0, 200) || '' },
        })),
        ...mediaRes.videos.map((v) => ({
          type: 'video' as const,
          id: v.id,
          title: `Video: ${v.fileName}`,
          sourceName: 'Media Intelligence Engine',
          collectedAt: v.createdAt,
          payload: { sha256: v.sha256, durationSec: v.durationSec, codec: v.codecSummary },
        })),
        ...forRes.records.map((fr) => ({
          type: 'file' as const,
          id: fr.id,
          title: `Forensic: ${fr.fileName}`,
          sourceName: 'Digital Forensics Lab',
          collectedAt: fr.createdAt,
          payload: { sha256: fr.sha256, signature: fr.signatureType, custodyNote: fr.custodyNote },
        })),
        ...pcapRes.captures.map((pc) => ({
          type: 'file' as const,
          id: pc.id,
          title: `PCAP: ${pc.fileName}`,
          sourceName: 'Network & PCAP Engine',
          collectedAt: pc.createdAt,
          payload: { sha256: pc.sha256, packets: pc.packetCount, format: pc.format },
        })),
        ...vaultRes.files.map((f) => ({
          type: 'file' as const,
          id: f.id,
          title: `Vault File: ${f.originalName}`,
          sourceName: 'Secure Local Vault',
          collectedAt: f.createdAt,
          payload: { sha256: f.sha256, sizeBytes: f.sizeBytes, mimeType: f.mimeType },
        })),
      ];
      setEvidenceOptions(opts);
    } catch {
      // ignore
    }
  };

  const attachEvidenceItem = async (opt: (typeof evidenceOptions)[number]) => {
    if (!activeId) return;
    try {
      await mediaOsintApi.addProjectItem(activeId, {
        itemType: opt.type,
        title: opt.title,
        sourceName: opt.sourceName,
        collectedAt: opt.collectedAt,
        payload: opt.payload,
      });
      await loadProjectDetail(activeId);
      await loadProjects();
      onNotify('Evidence attached', 'success', opt.title);
    } catch (err) {
      onNotify('Attach failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleSaveReport = async () => {
    if (!activeId) return;
    try {
      await mediaOsintApi.saveInvestigationReport(activeId);
      onDataChanged();
      onNotify('Saved to Report Center', 'success', 'Case snapshot is now archived and searchable.');
    } catch (err) {
      onNotify('Could not save report', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const orderedItems =
    viewMode === 'timeline'
      ? [...items].sort((a, b) => a.collectedAt.localeCompare(b.collectedAt))
      : items;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            Investigation Projects
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Organize authorized technical findings, visual/media evidence, analyst notes, and source-attributed timelines into structured case reports.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Project Sidebar */}
        <div className="lg:col-span-4 space-y-4">
          <form
            onSubmit={handleCreateProject}
            className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2.5"
          >
            <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#38BDF8]" />
              New Investigation
            </h2>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Project title (e.g. Incident Domain Audit)"
              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-xs"
            />
            <textarea
              rows={2}
              value={newScope}
              onChange={(e) => setNewScope(e.target.value)}
              placeholder="Authorized scope & research objective…"
              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={creating}
              className="w-full px-3 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer"
            >
              {creating ? 'Creating…' : 'Create Project'}
            </button>
          </form>

          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020] flex items-center justify-between">
              <span className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Projects</span>
              <span className="text-xs font-mono tabular-nums text-[#71717A] dark:text-[#929292]">{projects.length}</span>
            </div>
            {loading && projects.length === 0 ? (
              <div className="p-4 text-xs text-[#71717A] dark:text-[#929292]">Loading…</div>
            ) : projects.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#71717A] dark:text-[#929292]">
                No investigation projects yet. Create one above or pin findings from OSINT or Search.
              </div>
            ) : (
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                {projects.map((p) => (
                  <div
                    key={p.id}
                    className={`px-4 py-3 flex items-start justify-between gap-2 transition-colors ${
                      activeId === p.id ? 'bg-[#F4F4F5] dark:bg-[#171717]' : 'hover:bg-[#F4F4F5]/60 dark:hover:bg-[#171717]/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveId(p.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">{p.title}</p>
                      <p className="text-[11px] text-[#71717A] dark:text-[#929292] font-mono tabular-nums mt-0.5">
                        {p.itemCount ?? 0} findings · {formatRelativeTime(p.updatedAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteProject(p.id)}
                      className="p-1 text-[#71717A] hover:text-[#EF4444] cursor-pointer"
                      aria-label={`Delete ${p.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Active Project Workspace */}
        <div className="lg:col-span-8 space-y-5">
          {!activeProject ? (
            <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-12 text-center space-y-2">
              <Briefcase className="w-8 h-8 text-[#71717A] dark:text-[#929292] mx-auto" />
              <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Select or create an investigation project</p>
              <p className="text-xs text-[#71717A] dark:text-[#929292]">
                Every saved item tracks its exact source, optional reference URL, and collection timestamp.
              </p>
            </div>
          ) : (
            <>
              {/* Project Overview & Exports */}
              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold text-[#18181B] dark:text-[#F5F5F5]">{activeProject.title}</h2>
                    <p className="text-xs text-[#71717A] dark:text-[#929292] mt-1">
                      {activeProject.scopeNote || 'Authorized public technical and digital media research scope.'}
                    </p>
                  </div>
                  <div className="inline-flex items-center p-1 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] shrink-0">
                    <button
                      type="button"
                      onClick={() => setViewMode('cards')}
                      className={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                        viewMode === 'cards' ? 'bg-[#FFFFFF] dark:bg-[#202020] font-medium' : 'text-[#71717A]'
                      }`}
                    >
                      Findings ({items.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('timeline')}
                      className={`px-2.5 py-1 rounded text-xs cursor-pointer inline-flex items-center gap-1 ${
                        viewMode === 'timeline' ? 'bg-[#FFFFFF] dark:bg-[#202020] font-medium' : 'text-[#71717A]'
                      }`}
                    >
                      <Clock className="w-3 h-3" />
                      Timeline
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setViewMode('graph');
                        if (!selectedGraphNodeId && items[0]) setSelectedGraphNodeId(items[0].id);
                      }}
                      className={`px-2.5 py-1 rounded text-xs cursor-pointer inline-flex items-center gap-1 ${
                        viewMode === 'graph' ? 'bg-[#FFFFFF] dark:bg-[#202020] font-medium' : 'text-[#71717A]'
                      }`}
                    >
                      <GitFork className="w-3 h-3" />
                      Entity Graph
                    </button>
                  </div>
                </div>

                {/* Action toolbar */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E4E4E7] dark:border-[#202020]">
                  <button
                    type="button"
                    onClick={() => void openEvidencePicker()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs font-medium hover:border-[#38BDF8] cursor-pointer whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#38BDF8]" />
                    Attach Local Evidence
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveReport()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs font-medium text-[#22C55E] hover:bg-[#22C55E]/10 cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Save to Report Center
                  </button>
                  <div className="flex items-center gap-1.5 ml-auto flex-wrap">
                    {(['html', 'pdf', 'md', 'json'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() =>
                          void downloadAuthenticated(
                            `/api/investigations/${encodeURIComponent(activeProject.id)}/export?format=${fmt}`,
                            `${activeProject.title}.${fmt}`
                          ).catch((e) => onNotify('Export failed', 'error', e instanceof Error ? e.message : undefined))
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs uppercase font-mono hover:border-[#38BDF8] hover:text-[#38BDF8] cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>

                {pickerOpen ? (
                  <div className="rounded-md border border-[#38BDF8]/40 bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span>Select Visual, Media, or Vault artifact to attach:</span>
                      <button type="button" onClick={() => setPickerOpen(false)} className="text-[#71717A] cursor-pointer">
                        Close
                      </button>
                    </div>
                    {evidenceOptions.length === 0 ? (
                      <p className="text-xs text-[#71717A]">No local visual images, videos, or vault files uploaded yet.</p>
                    ) : (
                      <div className="max-h-48 overflow-y-auto divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                        {evidenceOptions.map((opt) => (
                          <div key={`${opt.type}-${opt.id}`} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                            <span className="truncate">{opt.title}</span>
                            <button
                              type="button"
                              onClick={() => void attachEvidenceItem(opt)}
                              className="px-2 py-1 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Attach
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </section>

              {/* Quick Analyst Note composer */}
              <form
                onSubmit={handleAddNote}
                className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2.5"
              >
                <div className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5] flex items-center gap-1.5">
                  <StickyNote className="w-3.5 h-3.5 text-[#38BDF8]" />
                  Add Analyst Note or External Observation
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Finding summary or indicator title"
                    className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={noteUrl}
                    onChange={(e) => setNoteUrl(e.target.value)}
                    placeholder="Optional source URL"
                    className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    placeholder="Detailed observation notes, verification context, or correlation reasoning…"
                    className="flex-1 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Add Finding
                  </button>
                </div>
              </form>

              {/* Findings / Timeline / Entity Relationship Graph */}
              {orderedItems.length === 0 ? (
                <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-8 text-center text-xs text-[#71717A] dark:text-[#929292]">
                  No findings pinned yet. Use "Pin to Investigation" inside OSINT Recon, Hybrid Search, or Attach Local Evidence above.
                </div>
              ) : viewMode === 'graph' ? (
                (() => {
                  const cx = 320;
                  const cy = 200;
                  const radius = 140;
                  const positions = new Map<string, { x: number; y: number }>();
                  items.forEach((it, idx) => {
                    const angle = (idx / Math.max(1, items.length)) * Math.PI * 2 - Math.PI / 2;
                    positions.set(it.id, {
                      x: cx + Math.cos(angle) * radius,
                      y: cy + Math.sin(angle) * radius,
                    });
                  });
                  const selectedItem = items.find((i) => i.id === selectedGraphNodeId) ?? items[0];
                  const nodeColor = (t: InvestigationItem['itemType']) => {
                    if (t === 'domain' || t === 'ip' || t === 'username' || t === 'email') return '#38BDF8';
                    if (t === 'image' || t === 'video') return '#22C55E';
                    if (t === 'file') return '#EAB308';
                    return '#929292';
                  };
                  return (
                    <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 grid grid-cols-1 xl:grid-cols-12 gap-4">
                      <div className="xl:col-span-8 rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] overflow-hidden">
                        <svg viewBox="0 0 640 400" className="w-full h-[360px]" role="img" aria-label="Investigation entity relationship graph">
                          {/* Root edges */}
                          {items.map((it) => {
                            const p = positions.get(it.id)!;
                            return (
                              <line
                                key={`root-${it.id}`}
                                x1={cx}
                                y1={cy}
                                x2={p.x}
                                y2={p.y}
                                stroke="#52525B"
                                strokeOpacity={0.35}
                                strokeDasharray="4 4"
                              />
                            );
                          })}
                          {/* Entity-to-entity linked edges */}
                          {items.flatMap((it) =>
                            it.linkedItemIds
                              .filter((tid) => positions.has(tid))
                              .map((tid) => {
                                const a = positions.get(it.id)!;
                                const b = positions.get(tid)!;
                                return (
                                  <line
                                    key={`link-${it.id}-${tid}`}
                                    x1={a.x}
                                    y1={a.y}
                                    x2={b.x}
                                    y2={b.y}
                                    stroke="#38BDF8"
                                    strokeWidth={2}
                                  />
                                );
                              })
                          )}
                          {/* Project Root */}
                          <g>
                            <circle cx={cx} cy={cy} r={34} fill="#18181B" stroke="#38BDF8" strokeWidth={2} />
                            <text x={cx} y={cy - 2} textAnchor="middle" fill="#F5F5F5" fontSize="10" fontWeight="600">
                              CASE
                            </text>
                            <text x={cx} y={cy + 11} textAnchor="middle" fill="#38BDF8" fontSize="9">
                              {items.length} nodes
                            </text>
                          </g>
                          {/* Finding nodes */}
                          {items.map((it) => {
                            const p = positions.get(it.id)!;
                            const isSel = selectedItem?.id === it.id;
                            const col = nodeColor(it.itemType);
                            return (
                              <g
                                key={it.id}
                                className="cursor-pointer"
                                onClick={() => setSelectedGraphNodeId(it.id)}
                              >
                                <circle
                                  cx={p.x}
                                  cy={p.y}
                                  r={isSel ? 22 : 17}
                                  fill="#171717"
                                  stroke={isSel ? '#F5F5F5' : col}
                                  strokeWidth={isSel ? 2.5 : 1.8}
                                />
                                <text
                                  x={p.x}
                                  y={p.y + 3}
                                  textAnchor="middle"
                                  fill={col}
                                  fontSize="9"
                                  fontFamily="monospace"
                                >
                                  {it.itemType.slice(0, 4).toUpperCase()}
                                </text>
                                <text
                                  x={p.x}
                                  y={p.y + 32}
                                  textAnchor="middle"
                                  fill="currentColor"
                                  fontSize="9.5"
                                >
                                  {it.title.length > 22 ? `${it.title.slice(0, 20)}…` : it.title}
                                </text>
                                <title>{`${it.itemType}: ${it.title}`}</title>
                              </g>
                            );
                          })}
                        </svg>
                      </div>
                      {selectedItem ? (
                        <div className="xl:col-span-4 space-y-3 text-xs">
                          <div>
                            <span className="font-mono uppercase text-[10px] text-[#38BDF8]">{selectedItem.itemType}</span>
                            <h3 className="text-sm font-semibold mt-0.5">{selectedItem.title}</h3>
                            <p className="text-[11px] text-[#71717A] mt-0.5">{selectedItem.sourceName}</p>
                          </div>
                          {selectedItem.noteText ? (
                            <p className="p-2 rounded bg-[#F4F4F5] dark:bg-[#0D0D0D]">{selectedItem.noteText}</p>
                          ) : null}
                          <div className="space-y-1.5 pt-2 border-t border-[#E4E4E7] dark:border-[#202020]">
                            <span className="font-medium block">Link Relationship Edge</span>
                            <div className="flex gap-1.5">
                              <select
                                aria-label="Target entity node"
                                value={linkTargetId}
                                onChange={(e) => setLinkTargetId(e.target.value)}
                                className="flex-1 min-w-0 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2 py-1 text-xs"
                              >
                                <option value="">Select node to link…</option>
                                {items
                                  .filter((o) => o.id !== selectedItem.id)
                                  .map((o) => (
                                    <option key={o.id} value={o.id}>
                                      {o.title}
                                    </option>
                                  ))}
                              </select>
                              <button
                                type="button"
                                disabled={!linkTargetId}
                                onClick={() => {
                                  if (linkTargetId) {
                                    void handleToggleLink(selectedItem, linkTargetId);
                                    setLinkTargetId('');
                                  }
                                }}
                                className="px-2.5 py-1 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Toggle Edge
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </section>
                  );
                })()
              ) : (
                <div className={viewMode === 'timeline' ? 'border-l-2 border-[#38BDF8]/40 pl-4 space-y-4' : 'space-y-3'}>
                  {orderedItems.map((it) => {
                    const others = items.filter((o) => o.id !== it.id);
                    return (
                      <div
                        key={it.id}
                        className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[11px] font-mono uppercase text-[#38BDF8]">{it.itemType}</span>
                              <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">{it.title}</h3>
                            </div>
                            <p className="text-[11px] font-mono text-[#71717A] dark:text-[#929292] mt-0.5 tabular-nums">
                              Source: {it.sourceName} · Collected: {new Date(it.collectedAt).toLocaleString()}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {it.sourceUrl ? (
                              <a
                                href={it.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-xs text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                              >
                                Source <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => {
                                void mediaOsintApi.deleteProjectItem(it.id).then(() => {
                                  if (activeId) void loadProjectDetail(activeId);
                                  void loadProjects();
                                });
                              }}
                              className="p-1 text-[#71717A] hover:text-[#EF4444] cursor-pointer"
                              aria-label="Remove item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Payload snippet */}
                        {Object.keys(it.payload).length > 0 ? (
                          <pre className="text-[11px] font-mono text-[#71717A] dark:text-[#929292] bg-[#F4F4F5] dark:bg-[#0D0D0D] border border-[#E4E4E7] dark:border-[#202020] rounded p-2.5 overflow-x-auto max-h-36">
                            {JSON.stringify(it.payload, null, 2)}
                          </pre>
                        ) : null}

                        {/* Analyst note */}
                        {editingNoteId === it.id ? (
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={editingNoteText}
                              onChange={(e) => setEditingNoteText(e.target.value)}
                              className="flex-1 rounded border border-[#38BDF8] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-2.5 py-1 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveItemNote(it.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#22C55E] text-[#080808] text-xs font-semibold cursor-pointer"
                            >
                              <Check className="w-3 h-3" /> Save
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <p className="text-[#18181B] dark:text-[#F5F5F5]">
                              {it.noteText ? `Note: ${it.noteText}` : <span className="text-[#71717A]">No analyst annotation yet.</span>}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(it.id);
                                setEditingNoteText(it.noteText || '');
                              }}
                              className="text-xs text-[#38BDF8] hover:underline cursor-pointer shrink-0"
                            >
                              Edit Note
                            </button>
                          </div>
                        )}

                        {/* Entity linking */}
                        {others.length > 0 ? (
                          <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#202020] flex flex-wrap items-center gap-2 text-[11px] text-[#71717A] dark:text-[#929292]">
                            <span className="inline-flex items-center gap-1">
                              <Link2 className="w-3 h-3" /> Related findings:
                            </span>
                            {others.slice(0, 5).map((o) => {
                              const linked = it.linkedItemIds.includes(o.id);
                              return (
                                <button
                                  key={o.id}
                                  type="button"
                                  onClick={() => void handleToggleLink(it, o.id)}
                                  className={`px-2 py-0.5 rounded border cursor-pointer truncate max-w-44 ${
                                    linked
                                      ? 'border-[#38BDF8] text-[#38BDF8] bg-[#38BDF8]/10'
                                      : 'border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8]/50'
                                  }`}
                                >
                                  {linked ? 'Linked: ' : '+ '}
                                  {o.title}
                                </button>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] px-4 py-3 flex items-center gap-2 text-xs text-[#71717A] dark:text-[#929292]">
                <ShieldCheck className="w-4 h-4 text-[#22C55E] shrink-0" />
                <span>
                  Investigations store only analyst-curated findings with explicit collection timestamps and source attribution.
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
