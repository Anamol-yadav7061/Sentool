import { useEffect, useState } from 'react';
import { Search, ExternalLink, AlertTriangle, Globe } from 'lucide-react';
import type { VisualImageRecord, VisualTextSearchResponse } from '@/src/types/visual';
import { visualApi } from '@/src/services/visualApi';

interface ReverseSearchTabProps {
  image: VisualImageRecord;
  initialQuery: string;
  initialMode: string;
  onNotify: (title: string, tone: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
}

export function ReverseSearchTab({
  image,
  initialQuery,
  initialMode,
  onNotify,
}: ReverseSearchTabProps) {
  const [query, setQuery] = useState(initialQuery || '');
  const [mode, setMode] = useState(initialMode || 'exact');
  const [scope, setScope] = useState<'local' | 'online' | 'hybrid'>('hybrid');
  const [siteFilter, setSiteFilter] = useState('');
  const [language, setLanguage] = useState('en');
  const [consentExternal, setConsentExternal] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<VisualTextSearchResponse | null>(null);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
      setMode(initialMode || 'exact');
    }
  }, [initialQuery, initialMode]);

  const handleRunSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const targetQ = query.trim() || image.lastOcr?.fullText?.slice(0, 120).trim() || '';
    if (!targetQ) {
      onNotify('Enter text or run OCR first', 'warning');
      return;
    }
    setQuery(targetQ);
    setSearching(true);
    try {
      const res = await visualApi.searchText({
        query: targetQ,
        mode,
        scope,
        siteFilter,
        language,
        consentToExternalSearch: consentExternal,
      });
      setResult(res);
    } catch (err) {
      onNotify('Search failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSearching(false);
    }
  };

  const quickWords = (image.lastOcr?.words ?? []).slice(0, 14);

  const reverseImageUrlServices = imageUrlInput.trim()
    ? [
        {
          name: 'Google Lens / Image URL',
          url: `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(imageUrlInput.trim())}`,
        },
        {
          name: 'Bing Visual Search',
          url: `https://www.bing.com/images/search?view=detailv2&iss=sbi&q=imgurl:${encodeURIComponent(imageUrlInput.trim())}`,
        },
        {
          name: 'TinEye',
          url: `https://tineye.com/search?url=${encodeURIComponent(imageUrlInput.trim())}`,
        },
        {
          name: 'Yandex Images',
          url: `https://yandex.com/images/search?rpt=imageview&url=${encodeURIComponent(imageUrlInput.trim())}`,
        },
        {
          name: 'Wikimedia Commons',
          url: `https://commons.wikimedia.org/w/index.php?search=${encodeURIComponent(query.trim() || image.fileName || imageUrlInput.trim())}&title=Special:MediaSearch&type=image`,
        },
        {
          name: 'Openverse (CC Media)',
          url: `https://openverse.org/search/image?q=${encodeURIComponent(query.trim() || image.fileName || imageUrlInput.trim())}`,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* OCR Text Intelligence Search */}
      <form
        onSubmit={handleRunSearch}
        className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-4"
      >
        <div>
          <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">
            OCR Text &amp; Symbol Intelligence Search
          </h3>
          <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
            Search extracted OCR words, exact quoted phrases, symbols, domains, or public code repositories without fabricating results.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Click an OCR word below or type keywords / phrase..."
            className="flex-1 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-sm focus:border-[#38BDF8] focus:outline-none"
          />
          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            {searching ? 'Searching…' : 'Search Text'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div className="space-y-1">
            <label className="block font-medium">Search Mode</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-2.5 py-1.5"
            >
              <option value="exact">Exact Quoted Phrase</option>
              <option value="keywords">Multiple Keywords</option>
              <option value="unicode">Symbol / Unicode Lookup</option>
              <option value="site">Search Within Website (site:)</option>
              <option value="docs">Public Documentation</option>
              <option value="code">Public Code Repositories</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block font-medium">Scope</label>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as typeof scope)}
              className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-2.5 py-1.5"
            >
              <option value="hybrid">Hybrid (Local + Online)</option>
              <option value="local">Local Index Only</option>
              <option value="online">Online Public Only</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block font-medium">Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-2.5 py-1.5"
            >
              <option value="en">English</option>
              <option value="hi">Hindi (हिन्दी)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block font-medium">Domain Filter (optional)</label>
            <input
              type="text"
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
              placeholder="e.g. docs.python.org"
              className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-2.5 py-1.5 font-mono"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-[#71717A] dark:text-[#929292] cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={consentExternal}
            onChange={(e) => setConsentExternal(e.target.checked)}
          />
          <span>
            Allow SENTOOL to query public text APIs (Wikipedia / GitHub / configured HTTPS providers) for this text query. User images are never uploaded automatically.
          </span>
        </label>

        {quickWords.length > 0 ? (
          <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#202020] flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[#71717A] dark:text-[#929292]">OCR tokens:</span>
            {quickWords.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setQuery((prev) => (prev ? `${prev} ${w.text}` : w.text))}
                className="px-2 py-0.5 rounded border border-[#E4E4E7] dark:border-[#292929] font-mono hover:border-[#38BDF8] hover:text-[#38BDF8] cursor-pointer"
              >
                {w.text}
              </button>
            ))}
          </div>
        ) : null}
      </form>

      {/* Search results */}
      {result ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2 text-xs">
            <p className="font-mono text-[#38BDF8]">Effective Query: {result.effectiveQuery}</p>
            <p className="text-[#71717A] dark:text-[#929292]">{result.statusMessage}</p>
            {result.aiNote ? <p className="text-[#71717A] dark:text-[#929292]">{result.aiNote}</p> : null}
          </div>

          {result.localMatches.length > 0 ? (
            <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020] text-sm font-medium">
                Local Workspace Matches ({result.localMatches.length})
              </div>
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                {result.localMatches.map((m, i) => (
                  <div key={i} className="px-4 py-3 text-xs">
                    <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">
                      {m.title} <span className="text-[#71717A] dark:text-[#929292]">· {m.sourceType}</span>
                    </p>
                    <p className="text-[#71717A] dark:text-[#929292] mt-0.5">{m.snippet}</p>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {result.onlineMatches.length > 0 ? (
            <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020] text-sm font-medium">
                Public Online Matches ({result.onlineMatches.length})
              </div>
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                {result.onlineMatches.map((m, i) => (
                  <div key={i} className="px-4 py-3 flex items-start justify-between gap-4 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">
                        {m.title}{' '}
                        <span
                          className={`ml-1 capitalize ${
                            m.matchType === 'exact'
                              ? 'text-[#22C55E]'
                              : m.matchType === 'partial'
                                ? 'text-[#38BDF8]'
                                : 'text-[#71717A] dark:text-[#929292]'
                          }`}
                        >
                          · {m.matchType} match
                        </span>
                        {' · '}
                        <span className="text-[#71717A] dark:text-[#929292]">{m.source}</span>
                      </p>
                      <p className="text-[#71717A] dark:text-[#929292] mt-0.5">{m.snippet}</p>
                      <p className="font-mono text-[#38BDF8] truncate mt-0.5">{m.url}</p>
                    </div>
                    <a
                      href={m.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline shrink-0"
                    >
                      Open
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2">
            <p className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">
              Open Exact Query in Public Search Services
            </p>
            <div className="flex flex-wrap gap-2">
              {result.externalLinks.map((lnk) => (
                <a
                  key={lnk.name}
                  href={lnk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs hover:border-[#38BDF8] hover:text-[#38BDF8]"
                >
                  <Globe className="w-3.5 h-3.5" />
                  {lnk.name}
                  <ExternalLink className="w-3 h-3" />
                </a>
              ))}
            </div>
          </section>
        </div>
      ) : null}

      {/* Reverse Image Search by Public Image URL */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-[#EAB308] shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm font-medium">Provider-Based Reverse Image Search</h3>
            <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
              SENTOOL never uploads local image files externally without explicit user consent and never claims to search the entire internet.
              If you have a public image URL, enter it below to launch supported reverse-image providers.
            </p>
          </div>
        </div>

        <input
          type="url"
          value={imageUrlInput}
          onChange={(e) => setImageUrlInput(e.target.value)}
          placeholder="https://example.com/public-image.jpg"
          className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-xs font-mono"
        />

        {reverseImageUrlServices.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {reverseImageUrlServices.map((srv) => (
              <a
                key={srv.name}
                href={srv.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs hover:border-[#38BDF8] hover:text-[#38BDF8]"
              >
                {srv.name}
                <ExternalLink className="w-3 h-3" />
              </a>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
