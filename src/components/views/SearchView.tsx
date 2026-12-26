import { useCallback, useEffect, useState } from 'react';
import {
  Search,
  Globe,
  HardDrive,
  History,
  Upload,
  BookmarkPlus,
  Download,
  ExternalLink,
  ArrowRight,
  Trash2,
  Database,
} from 'lucide-react';
import type { NavSection } from '@/src/types/sentool';
import type {
  DatasetCorrelationMatch,
  HybridSearchItem,
  HybridSearchResponse,
  ImportedDatasetRecord,
  InvestigationProject,
} from '@/src/types/mediaOsint';
import { mediaOsintApi } from '@/src/services/mediaOsintApi';
import { resolveApiUrl } from '@/src/core/apiConfig';
import { pushSearchHistory, readSearchHistory } from '@/src/core/offlineStore';
import { formatRelativeTime } from '../format';

interface SearchViewProps {
  onOpenTool: (toolId: string) => void;
  onNavigate: (section: NavSection) => void;
  onNotify?: (title: string, tone: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
  onDataChanged?: () => void;
}

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'tools', label: 'Tools' },
  { id: 'reports', label: 'Reports' },
  { id: 'files', label: 'Vault Files' },
  { id: 'images', label: 'Images & OCR' },
  { id: 'videos', label: 'Videos & Audio' },
  { id: 'datasets', label: 'Datasets' },
  { id: 'code', label: 'GitHub Repos' },
  { id: 'advisories', label: 'CVE Advisories' },
  { id: 'websites', label: 'Web / Public' },
];

export function SearchView({ onOpenTool, onNavigate, onNotify, onDataChanged }: SearchViewProps) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'local' | 'online' | 'hybrid'>('hybrid');
  const [category, setCategory] = useState('all');
  const [sortBy, setSortBy] = useState<'relevance' | 'newest' | 'source'>('relevance');
  const [deduplicate, setDeduplicate] = useState(true);
  const [page, setPage] = useState(1);

  const [result, setResult] = useState<HybridSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>(() => readSearchHistory());

  // Datasets & Investigation target
  const [datasets, setDatasets] = useState<ImportedDatasetRecord[]>([]);
  const [showDatasetPanel, setShowDatasetPanel] = useState(false);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(null);
  const [datasetDetail, setDatasetDetail] = useState<Omit<ImportedDatasetRecord, 'preview'> | null>(null);
  const [datasetRows, setDatasetRows] = useState<Array<{ rowIndex: number; data: Record<string, unknown> }>>([]);
  const [datasetTotal, setDatasetTotal] = useState(0);
  const [datasetPage, setDatasetPage] = useState(1);
  const [datasetSearch, setDatasetSearch] = useState('');
  const [datasetSortCol, setDatasetSortCol] = useState('');
  const [datasetSortDir, setDatasetSortDir] = useState<'asc' | 'desc'>('asc');
  const [correlations, setCorrelations] = useState<DatasetCorrelationMatch[] | null>(null);
  const [correlating, setCorrelating] = useState(false);
  const [projects, setProjects] = useState<InvestigationProject[]>([]);
  const [pinProjectId, setPinProjectId] = useState('');

  const loadAux = useCallback(async () => {
    try {
      const [dsRes, projRes] = await Promise.all([
        mediaOsintApi.listDatasets(),
        mediaOsintApi.listProjects(),
      ]);
      setDatasets(dsRes.datasets);
      setProjects(projRes.projects);
      if (projRes.projects.length > 0) {
        setPinProjectId((prev) => prev || projRes.projects[0].id);
      }
    } catch {
      // background metadata
    }
  }, []);

  useEffect(() => {
    void loadAux();
  }, [loadAux]);

  const runSearch = async (
    q: string,
    s: 'local' | 'online' | 'hybrid',
    cat: string,
    sort: 'relevance' | 'newest' | 'source',
    dedup: boolean,
    targetPage: number,
    recordHistory = false
  ) => {
    setLoading(true);
    setError(null);
    try {
      const data = await mediaOsintApi.hybridSearch({
        query: q,
        scope: s,
        category: cat,
        sortBy: sort,
        deduplicate: dedup,
        page: targetPage,
        pageSize: 15,
      });
      setResult(data);
      if (recordHistory && q.trim()) {
        setHistory(pushSearchHistory(q));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hybrid search failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runSearch(query, scope, category, sortBy, deduplicate, page, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, category, sortBy, deduplicate, page]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    void runSearch(query, scope, category, sortBy, deduplicate, 1, true);
  };

  const loadDatasetRows = useCallback(
    async (dsId: string, q: string, col: string, dir: 'asc' | 'desc', targetPage: number) => {
      try {
        const res = await mediaOsintApi.getDatasetDetail(dsId, {
          search: q,
          sortCol: col,
          sortDir: dir,
          page: targetPage,
          pageSize: 25,
        });
        setDatasetDetail(res.dataset);
        setDatasetRows(res.rows);
        setDatasetTotal(res.totalFiltered);
      } catch (err) {
        onNotify?.('Dataset load failed', 'error', err instanceof Error ? err.message : undefined);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    if (!selectedDatasetId) {
      setDatasetDetail(null);
      setDatasetRows([]);
      setCorrelations(null);
      return;
    }
    void loadDatasetRows(selectedDatasetId, datasetSearch, datasetSortCol, datasetSortDir, datasetPage);
  }, [selectedDatasetId, datasetSearch, datasetSortCol, datasetSortDir, datasetPage, loadDatasetRows]);

  const handleDatasetFile = async (file: File) => {
    try {
      const content = await file.text();
      const res = await mediaOsintApi.importDataset(file.name, content);
      await loadAux();
      setSelectedDatasetId(res.dataset.id);
      setDatasetPage(1);
      setDatasetSearch('');
      setCorrelations(null);
      onDataChanged?.();
      onNotify?.('Dataset profiled & indexed locally', 'success', `${file.name} (${res.dataset.rowCount} rows)`);
      void runSearch(query, scope, category, sortBy, deduplicate, 1, false);
    } catch (err) {
      onNotify?.('Dataset import failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleCorrelateDataset = async (dsId: string) => {
    setCorrelating(true);
    try {
      const res = await mediaOsintApi.correlateDataset(dsId);
      setCorrelations(res.matches);
      onNotify?.(
        'Correlation complete',
        res.matches.length > 0 ? 'success' : 'info',
        `${res.uniqueValuesChecked} unique IOCs checked -> ${res.matches.length} cross-module match(es).`
      );
    } catch (err) {
      onNotify?.('Correlation failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setCorrelating(false);
    }
  };

  const handleSaveToProject = async (item: HybridSearchItem) => {
    try {
      let targetProjectId = pinProjectId;
      if (!targetProjectId) {
        const created = await mediaOsintApi.createProject(
          'Hybrid Search Findings',
          'Collected references from SENTOOL Hybrid Search.'
        );
        targetProjectId = created.project.id;
        setPinProjectId(targetProjectId);
        setProjects((prev) => [created.project, ...prev]);
      }
      await mediaOsintApi.addProjectItem(targetProjectId, {
        itemType: 'search',
        title: item.title,
        sourceName: item.source,
        sourceUrl: item.url || '',
        collectedAt: item.timestamp,
        payload: {
          category: item.category,
          provider: item.provider,
          sourceScope: item.sourceScope,
          description: item.description,
          confidence: item.confidence,
        },
      });
      onDataChanged?.();
      onNotify?.('Saved to Investigation', 'success', item.title);
    } catch (err) {
      onNotify?.('Save failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleExportResults = (fmt: 'json' | 'csv' | 'html') => {
    if (!result || result.items.length === 0) return;
    let body = '';
    let mime = 'application/json';
    if (fmt === 'csv') {
      mime = 'text/csv;charset=utf-8';
      const rows = [
        ['Title', 'Scope', 'Category', 'Provider', 'URL', 'Timestamp', 'Description'].join(','),
        ...result.items.map((it) =>
          [it.title, it.sourceScope, it.category, it.provider, it.url || '', it.timestamp, it.description]
            .map((v) => `"${String(v).replace(/"/g, '""')}"`)
            .join(',')
        ),
      ];
      body = rows.join('\n');
    } else if (fmt === 'html') {
      mime = 'text/html;charset=utf-8';
      const esc = (s: string) =>
        String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SENTOOL Search Export</title>
<style>body{font-family:system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem;color:#18181b}
.row{border:1px solid #e4e4e7;border-radius:8px;padding:0.9rem;margin:0.75rem 0}
.meta{font-size:12px;color:#71717a;font-family:monospace}</style></head><body>
<h1>SENTOOL Hybrid Search Export</h1>
<p class="meta">Query: ${esc(result.query || '(all)')} · Scope: ${esc(result.scope)} · Results: ${result.items.length}</p>
${result.items
  .map(
    (it) => `<div class="row"><h3>${esc(it.title)}</h3>
<div class="meta">${esc(it.sourceScope)} · ${esc(it.category)} · ${esc(it.provider)} · ${esc(it.timestamp)}</div>
<p>${esc(it.description)}</p>${it.url ? `<p class="meta">${esc(it.url)}</p>` : ''}</div>`
  )
  .join('\n')}</body></html>`;
    } else {
      body = JSON.stringify(result, null, 2);
    }
    const blob = new Blob([body], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentool-search-${Date.now()}.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleOpenLocal = (item: HybridSearchItem) => {
    if (!item.localRef) return;
    if (item.localRef.section === 'tools') onOpenTool(item.localRef.id);
    else if (item.localRef.section === 'visual') onNavigate('visual');
    else if (item.localRef.section === 'media') onNavigate('media');
    else if (item.localRef.section === 'reports') onNavigate('reports');
    else if (item.localRef.section === 'vault') onNavigate('vault');
    else onNavigate('activity');
  };

  const totalPages = result ? Math.max(1, Math.ceil(result.totalAfterDedup / result.pageSize)) : 1;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            Hybrid Intelligence Search
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Unified search across local assets, datasets, GitHub, CVEs, and configured providers.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => setShowDatasetPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer whitespace-nowrap"
          >
            <Database className="w-3.5 h-3.5 text-[#38BDF8]" />
            Datasets ({datasets.length})
          </button>
          <button
            type="button"
            onClick={() => onNavigate('osint')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer whitespace-nowrap"
          >
            Configure Providers
          </button>
        </div>
      </div>

      {/* Dataset importer & explorer drawer */}
      {showDatasetPanel ? (
        <section className="rounded-lg border border-[#38BDF8]/40 bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">
                Dataset Management, Schema Profiling &amp; IOC Correlation
              </h2>
              <p className="text-xs text-[#71717A] dark:text-[#929292]">
                Upload up to 5,000 structured CSV or JSON rows for column profiling, sorting/filtering, and correlation against Vault, PCAP, OSINT &amp; Visual assets.
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              Import CSV / JSON
              <input
                type="file"
                accept=".csv,.json,text/csv,application/json"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleDatasetFile(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          {datasets.length === 0 ? (
            <p className="text-xs text-[#71717A] dark:text-[#929292]">No datasets imported yet.</p>
          ) : (
            <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020] border border-[#E4E4E7] dark:border-[#202020] rounded-md">
              {datasets.map((d) => {
                const isSelected = selectedDatasetId === d.id;
                return (
                  <div
                    key={d.id}
                    className={`px-3 py-2 flex flex-wrap items-center justify-between gap-3 text-xs ${
                      isSelected ? 'bg-[#F4F4F5] dark:bg-[#171717]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDatasetId(isSelected ? null : d.id);
                        setDatasetPage(1);
                        setDatasetSearch('');
                        setDatasetSortCol('');
                        setCorrelations(null);
                      }}
                      className="text-left cursor-pointer flex-1 min-w-0"
                    >
                      <span className="font-mono font-medium text-[#18181B] dark:text-[#F5F5F5]">{d.name}</span>
                      <span className="text-[#71717A] dark:text-[#929292] ml-2">
                        {d.format.toUpperCase()} · {d.rowCount} rows
                        {d.schema ? ` · ${d.schema.length} cols` : ''} · {formatRelativeTime(d.createdAt)}
                      </span>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDatasetId(d.id);
                          setDatasetPage(1);
                          setCorrelations(null);
                        }}
                        className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] text-[11px] cursor-pointer"
                      >
                        Explore
                      </button>
                      <a
                        href={resolveApiUrl(`/api/osint/datasets/${encodeURIComponent(d.id)}/export?format=csv`)}
                        className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] text-[11px]"
                      >
                        CSV
                      </a>
                      <a
                        href={resolveApiUrl(`/api/osint/datasets/${encodeURIComponent(d.id)}/export?format=json`)}
                        className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] text-[11px]"
                      >
                        JSON
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          void mediaOsintApi.deleteDataset(d.id).then(() => {
                            if (selectedDatasetId === d.id) setSelectedDatasetId(null);
                            void loadAux();
                          })
                        }
                        className="p-1 text-[#EF4444] hover:bg-[#EF4444]/10 rounded cursor-pointer"
                        aria-label={`Delete ${d.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Active Dataset Schema Profiler, Rows & Correlation */}
          {datasetDetail ? (
            <div className="pt-3 border-t border-[#E4E4E7] dark:border-[#202020] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-[#18181B] dark:text-[#F5F5F5]">{datasetDetail.name}</span>
                  {datasetDetail.sha256 ? (
                    <span className="font-mono text-[11px] text-[#71717A] dark:text-[#929292] ml-2">
                      SHA-256: {datasetDetail.sha256.slice(0, 16)}…
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={correlating}
                  onClick={() => void handleCorrelateDataset(datasetDetail.id)}
                  className="px-3 py-1.5 rounded bg-[#18181B] dark:bg-[#202020] border border-[#292929] text-[#38BDF8] text-xs font-medium hover:border-[#38BDF8] cursor-pointer disabled:opacity-50"
                >
                  {correlating ? 'Correlating IOCs…' : 'Correlate Across SENTOOL'}
                </button>
              </div>

              {datasetDetail.schema && datasetDetail.schema.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {datasetDetail.schema.slice(0, 12).map((col) => (
                    <div
                      key={col.name}
                      className="p-2.5 rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#171717] text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-medium truncate">{col.name}</span>
                        <span className="font-mono text-[10px] uppercase text-[#38BDF8] shrink-0">
                          {col.detectedType}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#929292] mt-0.5">
                        {col.uniqueCount} unique · {col.nonEmptyCount} populated
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}

              {correlations !== null ? (
                <div className="rounded border border-[#E4E4E7] dark:border-[#202020] p-3 space-y-2 text-xs">
                  <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">
                    Cross-Module IOC Correlation ({correlations.length} match{correlations.length === 1 ? '' : 'es'})
                  </p>
                  {correlations.length === 0 ? (
                    <p className="text-[#71717A] dark:text-[#929292]">
                      No indicators matched existing OSINT lookups, PCAP captures, Vault hashes, or Visual assets.
                    </p>
                  ) : (
                    <div className="max-h-40 overflow-y-auto divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono text-[11px]">
                      {correlations.map((m, idx) => (
                        <div key={idx} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            <span className="text-[#38BDF8]">{m.value}</span>{' '}
                            <span className="text-[#71717A] dark:text-[#929292]">(col {m.column}, row #{m.rowIndex + 1})</span>
                          </span>
                          <span className="text-[#22C55E]">
                            {m.matchedSourceType.toUpperCase()} · {m.matchedTitle}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={datasetSearch}
                  onChange={(e) => {
                    setDatasetSearch(e.target.value);
                    setDatasetPage(1);
                  }}
                  placeholder="Filter dataset rows…"
                  className="flex-1 min-w-[180px] rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1 text-xs focus:outline-none"
                />
                <span className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                  {datasetTotal} matching rows
                </span>
              </div>

              {datasetRows.length > 0 ? (
                <div className="overflow-x-auto border border-[#E4E4E7] dark:border-[#202020] rounded">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
                      <tr>
                        <th className="py-1.5 px-2.5 font-medium">#</th>
                        {(datasetDetail.schema?.map((c) => c.name) || Object.keys(datasetRows[0].data)).map((colName) => (
                          <th key={colName} className="py-1.5 px-2.5 font-medium whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                if (datasetSortCol === colName) {
                                  setDatasetSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                                } else {
                                  setDatasetSortCol(colName);
                                  setDatasetSortDir('asc');
                                }
                              }}
                              className="hover:text-[#38BDF8] cursor-pointer"
                            >
                              {colName}
                              {datasetSortCol === colName ? (datasetSortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono text-[11px]">
                      {datasetRows.map((row) => {
                        const cols = datasetDetail.schema?.map((c) => c.name) || Object.keys(row.data);
                        return (
                          <tr key={row.rowIndex} className="hover:bg-[#F4F4F5] dark:hover:bg-[#171717]">
                            <td className="py-1.5 px-2.5 text-[#71717A] dark:text-[#929292]">{row.rowIndex + 1}</td>
                            {cols.map((c) => (
                              <td key={c} className="py-1.5 px-2.5 max-w-[220px] truncate">
                                {String(row.data[c] ?? '')}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {datasetTotal > 25 ? (
                <div className="flex items-center justify-between text-xs text-[#71717A] dark:text-[#929292]">
                  <span>Page {datasetPage} of {Math.ceil(datasetTotal / 25)}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={datasetPage <= 1}
                      onClick={() => setDatasetPage((p) => Math.max(1, p - 1))}
                      className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] disabled:opacity-40 cursor-pointer"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={datasetPage * 25 >= datasetTotal}
                      onClick={() => setDatasetPage((p) => p + 1)}
                      className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Search bar + scope + filters */}
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1 flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] focus-within:border-[#38BDF8]">
            <Search className="w-4 h-4 text-[#71717A] dark:text-[#929292] shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search local OCR, video transcripts, CSV datasets, CVE advisories, or public GitHub repos…"
              className="w-full bg-transparent text-sm text-[#18181B] dark:text-[#F5F5F5] placeholder-[#71717A] dark:placeholder-[#929292] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 rounded-lg bg-[#38BDF8] text-[#080808] text-sm font-semibold hover:bg-[#38BDF8]/90 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            {loading ? 'Searching…' : 'Search'}
          </button>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Scope segmented control */}
            <div className="inline-flex items-center p-1 rounded-lg bg-[#E4E4E7]/60 dark:bg-[#121212] border border-[#E4E4E7] dark:border-[#202020]">
              {(['local', 'online', 'hybrid'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setScope(s);
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap ${
                    scope === s
                      ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                      : 'text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            {/* Sort + Deduplicate */}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'relevance' | 'newest' | 'source')}
              aria-label="Sort results by"
              className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] px-2.5 py-1.5 text-xs"
            >
              <option value="relevance">Sort: Relevance</option>
              <option value="newest">Sort: Newest</option>
              <option value="source">Sort: Source Scope</option>
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs text-[#71717A] dark:text-[#929292] cursor-pointer">
              <input
                type="checkbox"
                checked={deduplicate}
                onChange={(e) => setDeduplicate(e.target.checked)}
                className="accent-[#38BDF8]"
              />
              Deduplicate
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {result && result.items.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => handleExportResults('json')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => handleExportResults('csv')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleExportResults('html')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export HTML
                </button>
              </>
            ) : null}
          </div>
        </div>

        {/* Category pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setCategory(m.id);
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap border ${
                category === m.id
                  ? 'border-[#38BDF8] text-[#38BDF8] bg-[#38BDF8]/10 font-medium'
                  : 'border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </form>

      {/* Recent history */}
      {history.length > 0 && !query ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#71717A] dark:text-[#929292]">
          <History className="w-3.5 h-3.5" />
          <span>Recent:</span>
          {history.slice(0, 6).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                setQuery(item);
                setPage(1);
                void runSearch(item, scope, category, sortBy, deduplicate, 1, false);
              }}
              className="hover:text-[#38BDF8] underline-offset-2 hover:underline cursor-pointer"
            >
              {item}
            </button>
          ))}
        </div>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-[#EF4444]/40 bg-[#FFFFFF] dark:bg-[#121212] p-4 text-sm text-[#EF4444]">
          {error}
        </div>
      ) : null}

      {/* Provider breakdown cards */}
      {result && result.providerSummaries.length > 0 ? (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {result.providerSummaries.map((ps) => (
            <div
              key={ps.providerId}
              className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#18181B] dark:text-[#F5F5F5] flex items-center gap-1.5 truncate">
                  {ps.scope === 'local' ? (
                    <HardDrive className="w-3.5 h-3.5 text-[#22C55E] shrink-0" />
                  ) : (
                    <Globe className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                  )}
                  <span className="truncate">{ps.name}</span>
                </span>
                <span className="font-mono tabular-nums text-[#38BDF8] shrink-0">{ps.count}</span>
              </div>
              <p className="text-[11px] text-[#71717A] dark:text-[#929292] mt-1 truncate">{ps.note}</p>
            </div>
          ))}
        </section>
      ) : null}

      {/* Manual Public Image & Code Shortcuts */}
      {result && result.imageShortcuts.length > 0 ? (
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-[#71717A] dark:text-[#929292]">Manual external lookup shortcuts (user-initiated):</span>
          <div className="flex flex-wrap items-center gap-3">
            {result.imageShortcuts.map((sc) => (
              <a
                key={sc.name}
                href={sc.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline"
              >
                {sc.name} <ExternalLink className="w-3 h-3" />
              </a>
            ))}
          </div>
        </div>
      ) : null}

      {/* Unified Hybrid Results */}
      {result ? (
        <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
            <div className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">
              Results{' '}
              <span className="text-xs font-mono tabular-nums text-[#71717A] dark:text-[#929292] ml-1.5">
                {result.totalAfterDedup} unique ({result.totalBeforeDedup} raw)
              </span>
            </div>

            {projects.length > 0 ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#71717A] dark:text-[#929292]">Save to project:</span>
                <select
                  value={pinProjectId}
                  onChange={(e) => setPinProjectId(e.target.value)}
                  className="rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#171717] px-2 py-1 text-xs"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>

          {result.items.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-[#71717A] dark:text-[#929292]">
              {scope === 'online' && !query
                ? 'Enter a search query to run live online provider lookups.'
                : 'No matching results found for your current filter and query.'}
            </div>
          ) : (
            <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
              {result.items.map((item) => (
                <div
                  key={item.id}
                  className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F4F4F5]/50 dark:hover:bg-[#171717]/60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[11px] font-mono uppercase ${
                          item.sourceScope === 'local' ? 'text-[#22C55E]' : 'text-[#38BDF8]'
                        }`}
                      >
                        {item.sourceScope}
                      </span>
                      <span className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">
                        {item.title}
                      </span>
                      {item.confidence !== null ? (
                        <span className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                          {item.matchType} · {item.confidence}%
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-[#71717A] dark:text-[#929292] mt-1 line-clamp-2">{item.description}</p>
                    <p className="text-[11px] text-[#71717A] dark:text-[#929292] mt-1 font-mono">
                      {item.source} · {item.category} · {formatRelativeTime(item.timestamp)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleSaveToProject(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs hover:border-[#38BDF8] hover:text-[#38BDF8] cursor-pointer whitespace-nowrap"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      Save to Project
                    </button>
                    {item.url ? (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#F4F4F5] dark:bg-[#202020] text-xs text-[#38BDF8] hover:underline whitespace-nowrap"
                      >
                        Open <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : item.localRef ? (
                      <button
                        type="button"
                        onClick={() => handleOpenLocal(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#F4F4F5] dark:bg-[#202020] text-xs text-[#18181B] dark:text-[#F5F5F5] hover:text-[#38BDF8] cursor-pointer whitespace-nowrap"
                      >
                        Inspect <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 ? (
            <div className="px-4 py-3 border-t border-[#E4E4E7] dark:border-[#202020] flex items-center justify-between text-xs text-[#71717A] dark:text-[#929292]">
              <span>
                Page {result.page} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={result.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={result.page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
