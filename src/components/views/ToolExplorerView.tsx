import { useMemo, useState } from 'react';
import { Search, Star, LayoutGrid, List, ArrowRight, ExternalLink, Terminal, ShieldAlert } from 'lucide-react';
import type { SentoolTool, ToolCategory } from '@/src/types/sentool';
import { OSINT_ECOSYSTEM_CATALOG } from '@/src/data/osintEcosystem';
import { runtimeLabel, toolStatusColor, toolStatusLabel } from '../format';

interface ToolExplorerViewProps {
  tools: SentoolTool[];
  favoritesOnly?: boolean;
  onOpenTool: (toolId: string) => void;
  onToggleFavorite: (toolId: string) => void;
}

const CATEGORIES: ('All' | ToolCategory)[] = [
  'All',
  'OSINT',
  'Cybersecurity',
  'Digital Forensics',
  'Network',
  'Media & OCR',
  'Developer',
  'System',
];

export function ToolExplorerView({
  tools,
  favoritesOnly = false,
  onOpenTool,
  onToggleFavorite,
}: ToolExplorerViewProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | ToolCategory>('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ready' | 'adapter-required' | 'planned'>('all');
  const [layout, setLayout] = useState<'grid' | 'table'>('grid');
  const [catalogMode, setCatalogMode] = useState<'registered' | 'ecosystem'>('registered');

  const filteredEcosystem = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return OSINT_ECOSYSTEM_CATALOG;
    return OSINT_ECOSYSTEM_CATALOG.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.license.toLowerCase().includes(q)
    );
  }, [query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tools.filter((t) => {
      if (favoritesOnly && !t.isFavorite) return false;
      if (category !== 'All' && t.category !== category) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (q) {
        return (
          t.name.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.id.toLowerCase().includes(q) ||
          t.runtime.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tools, favoritesOnly, category, statusFilter, query]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            {favoritesOnly ? 'Favorite Tools' : 'Tool Explorer'}
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            {favoritesOnly
              ? 'Quick access to tools pinned in your local SQLite database.'
              : 'Registered foundation modules with explicit platform compatibility and permission declarations.'}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start">
          {!favoritesOnly ? (
            <div className="inline-flex items-center p-1 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212]">
              <button
                type="button"
                onClick={() => setCatalogMode('registered')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                  catalogMode === 'registered'
                    ? 'bg-[#38BDF8] text-[#080808]'
                    : 'text-[#71717A] dark:text-[#929292]'
                }`}
              >
                Registered Modules ({tools.length})
              </button>
              <button
                type="button"
                onClick={() => setCatalogMode('ecosystem')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                  catalogMode === 'ecosystem'
                    ? 'bg-[#38BDF8] text-[#080808]'
                    : 'text-[#71717A] dark:text-[#929292]'
                }`}
              >
                OSINT Ecosystem ({OSINT_ECOSYSTEM_CATALOG.length})
              </button>
            </div>
          ) : null}

          {catalogMode === 'registered' || favoritesOnly ? (
            <div className="inline-flex items-center p-1 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212]">
              <button
                type="button"
                onClick={() => setLayout('grid')}
                className={`p-1.5 rounded-md cursor-pointer ${
                  layout === 'grid'
                    ? 'bg-[#E4E4E7] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                    : 'text-[#71717A] dark:text-[#929292]'
                }`}
                aria-label="Grid view"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLayout('table')}
                className={`p-1.5 rounded-md cursor-pointer ${
                  layout === 'table'
                    ? 'bg-[#E4E4E7] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                    : 'text-[#71717A] dark:text-[#929292]'
                }`}
                aria-label="Table view"
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1 flex items-center gap-2.5 px-3.5 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] focus-within:border-[#38BDF8]">
          <Search className="w-4 h-4 text-[#71717A] dark:text-[#929292] shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name, ID, runtime, or description..."
            className="w-full bg-transparent text-sm text-[#18181B] dark:text-[#F5F5F5] placeholder-[#71717A] dark:placeholder-[#929292] focus:outline-none"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="px-3 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-sm text-[#18181B] dark:text-[#F5F5F5]"
          aria-label="Filter by status"
        >
          <option value="all">All statuses</option>
          <option value="ready">Ready locally</option>
          <option value="adapter-required">Adapter required</option>
          <option value="planned">Planned (Part 2–4)</option>
        </select>
      </div>

      {!favoritesOnly && catalogMode === 'registered' ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`px-3 py-1 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap border ${
                category === c
                  ? 'border-[#38BDF8] text-[#38BDF8] bg-[#38BDF8]/10 font-medium'
                  : 'border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      ) : null}

      {!favoritesOnly && catalogMode === 'ecosystem' ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] px-4 py-3 flex items-start gap-2.5 text-xs text-[#71717A] dark:text-[#929292]">
            <ShieldAlert className="w-4 h-4 text-[#38BDF8] shrink-0 mt-0.5" />
            <span>
              Curated reference catalog of open-source OSINT and forensic utilities. For security, SENTOOL displays install and usage guidance only and never executes arbitrary external scripts automatically.
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredEcosystem.map((eco) => (
              <article
                key={eco.id}
                className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-mono text-[#71717A] dark:text-[#929292]">
                      {eco.category} · {eco.license} · {eco.maintenanceStatus}
                    </p>
                    <h2 className="text-base font-semibold text-[#18181B] dark:text-[#F5F5F5] mt-0.5">
                      {eco.name}
                    </h2>
                  </div>
                  <a
                    href={eco.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[#38BDF8] hover:underline shrink-0"
                  >
                    Docs <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <p className="text-xs text-[#71717A] dark:text-[#929292] leading-relaxed">{eco.summary}</p>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <dt className="text-[#71717A] dark:text-[#929292]">Platforms</dt>
                    <dd className="text-[#18181B] dark:text-[#F5F5F5]">{eco.platforms}</dd>
                  </div>
                  <div>
                    <dt className="text-[#71717A] dark:text-[#929292]">Dependencies</dt>
                    <dd className="text-[#18181B] dark:text-[#F5F5F5]">{eco.dependencies}</dd>
                  </div>
                </dl>

                <div className="space-y-1.5 text-[11px]">
                  <div className="flex items-center gap-1.5 text-[#71717A] dark:text-[#929292]">
                    <Terminal className="w-3.5 h-3.5" /> Install &amp; Usage Reference
                  </div>
                  <pre className="rounded-md bg-[#F4F4F5] dark:bg-[#0D0D0D] border border-[#E4E4E7] dark:border-[#202020] p-2.5 overflow-x-auto font-mono text-[#18181B] dark:text-[#F5F5F5]">
                    {eco.installCommand}
                    {'\n'}
                    {eco.usageExample}
                  </pre>
                </div>

                <p className="text-[11px] text-[#EAB308] leading-relaxed">{eco.securityNote}</p>
              </article>
            ))}
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-10 text-center">
          <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">
            {favoritesOnly ? 'No favorite tools pinned yet' : 'No matching tools found'}
          </p>
          <p className="text-xs text-[#71717A] dark:text-[#929292] mt-1">
            {favoritesOnly
              ? 'Open the Tool Explorer and click the star icon next to any module to pin it.'
              : 'Adjust your search query, category, or status filter.'}
          </p>
        </div>
      ) : layout === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((tool) => (
            <article
              key={tool.id}
              className="flex flex-col rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 hover:border-[#292929] dark:hover:border-[#38BDF8]/50 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-[#71717A] dark:text-[#929292]">
                    {tool.category} · v{tool.version}
                  </p>
                  <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5] mt-1 leading-snug">
                    {tool.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleFavorite(tool.id)}
                  aria-label={tool.isFavorite ? `Remove ${tool.name} from favorites` : `Pin ${tool.name} to favorites`}
                  className="p-1 text-[#71717A] dark:text-[#929292] hover:text-[#EAB308] cursor-pointer shrink-0"
                >
                  <Star className={`w-4 h-4 ${tool.isFavorite ? 'text-[#EAB308] fill-[#EAB308]' : ''}`} />
                </button>
              </div>

              <p className="text-xs text-[#71717A] dark:text-[#929292] mt-2 line-clamp-2 flex-1">
                {tool.description}
              </p>

              <div className="mt-4 pt-3 border-t border-[#E4E4E7] dark:border-[#202020] flex items-center justify-between gap-2">
                <span className="text-xs text-[#71717A] dark:text-[#929292] truncate">
                  <span className={`font-medium ${toolStatusColor(tool.status)}`}>{toolStatusLabel(tool.status)}</span>
                  {' · '}
                  {runtimeLabel(tool.runtime)}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenTool(tool.id)}
                  className="flex items-center gap-1 text-xs font-medium text-[#38BDF8] hover:underline whitespace-nowrap cursor-pointer shrink-0"
                >
                  Open
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-xs text-[#71717A] dark:text-[#929292]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Tool</th>
                <th className="py-2.5 px-4 font-medium">Category</th>
                <th className="py-2.5 px-4 font-medium">Runtime</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                <th className="py-2.5 px-4 font-medium text-right">Runs</th>
                <th className="py-2.5 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
              {filtered.map((tool) => (
                <tr key={tool.id} className="hover:bg-[#F4F4F5] dark:hover:bg-[#171717] transition-colors">
                  <td className="py-2.5 px-4">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(tool.id)}
                        className="cursor-pointer text-[#71717A] dark:text-[#929292] hover:text-[#EAB308]"
                        aria-label="Toggle favorite"
                      >
                        <Star className={`w-3.5 h-3.5 ${tool.isFavorite ? 'text-[#EAB308] fill-[#EAB308]' : ''}`} />
                      </button>
                      <span className="font-medium text-[#18181B] dark:text-[#F5F5F5]">{tool.name}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-xs text-[#71717A] dark:text-[#929292]">{tool.category}</td>
                  <td className="py-2.5 px-4 text-xs text-[#71717A] dark:text-[#929292]">{runtimeLabel(tool.runtime)}</td>
                  <td className={`py-2.5 px-4 text-xs font-medium ${toolStatusColor(tool.status)}`}>
                    {toolStatusLabel(tool.status)}
                  </td>
                  <td className="py-2.5 px-4 text-xs font-mono tabular-nums text-right text-[#71717A] dark:text-[#929292]">
                    {tool.executionCount}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onOpenTool(tool.id)}
                      className="text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
