import { db } from '../db.ts';
import { decryptSecret, isValidOutboundHttpUrl, safeFetch } from '../security.ts';
import type { HybridSearchItem, HybridSearchResponse } from '../../src/types/mediaOsint.ts';

function getProviderSecretInfo(providerId: string): {
  authMethod: string;
  authHeader: string;
  apiKey: string;
} {
  const row = db
    .prepare(`SELECT auth_method, auth_header, encrypted_key FROM provider_secrets WHERE provider_id = ?`)
    .get(providerId) as { auth_method: string; auth_header: string; encrypted_key: string } | undefined;
  if (!row) return { authMethod: 'none', authHeader: 'Authorization', apiKey: '' };
  return {
    authMethod: row.auth_method || 'none',
    authHeader: row.auth_header || 'Authorization',
    apiKey: row.encrypted_key ? decryptSecret(row.encrypted_key) : '',
  };
}

function scoreMatchType(query: string, title: string, desc: string): { matchType: 'exact' | 'partial' | 'related'; confidence: number } {
  const q = query.trim().toLowerCase();
  const t = title.toLowerCase();
  const d = desc.toLowerCase();
  if (!q) return { matchType: 'related', confidence: 50 };
  if (t === q || t.includes(q)) return { matchType: 'exact', confidence: 95 };
  if (d.includes(q)) return { matchType: 'partial', confidence: 80 };
  return { matchType: 'related', confidence: 62 };
}

export async function runHybridSearch(params: {
  query: string;
  scope: 'local' | 'online' | 'hybrid';
  category?: string;
  deduplicate?: boolean;
  sortBy?: 'relevance' | 'newest' | 'source';
  page?: number;
  pageSize?: number;
}): Promise<HybridSearchResponse> {
  const query = params.query.trim();
  const scope = params.scope;
  const category = (params.category || 'all').toLowerCase();
  const deduplicate = params.deduplicate !== false;
  const sortBy = params.sortBy || 'relevance';
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(50, Math.max(5, params.pageSize ?? 20));
  const now = new Date().toISOString();

  const rawItems: HybridSearchItem[] = [];
  const providerSummaries: HybridSearchResponse['providerSummaries'] = [];

  // 1. LOCAL SEARCH (SQLite local_index + visual_images + media_videos + media_frames + datasets)
  if (scope === 'local' || scope === 'hybrid') {
    let localCount = 0;
    const like = `%${query}%`;

    if (['all', 'tools', 'reports', 'files', 'datasets', 'documents'].includes(category)) {
      const idxRows = (
        query
          ? db
              .prepare(
                `SELECT id, source_type, source_id, title, content, tags, updated_at
                 FROM local_index
                 WHERE title LIKE ? OR content LIKE ? OR tags LIKE ?
                 ORDER BY updated_at DESC LIMIT 60`
              )
              .all(like, like, like)
          : db.prepare(`SELECT id, source_type, source_id, title, content, tags, updated_at FROM local_index ORDER BY updated_at DESC LIMIT 30`).all()
      ) as Array<{
        id: string;
        source_type: string;
        source_id: string;
        title: string;
        content: string;
        tags: string;
        updated_at: string;
      }>;

      for (const r of idxRows) {
        if (category === 'tools' && r.source_type !== 'tool') continue;
        if (category === 'reports' && r.source_type !== 'report') continue;
        if (category === 'files' && r.source_type !== 'file') continue;
        if (category === 'datasets' && r.source_type !== 'dataset') continue;
        const m = scoreMatchType(query, r.title, r.content);
        const navTarget =
          r.source_type === 'tool'
            ? 'tools'
            : r.source_type === 'report'
              ? 'reports'
              : r.source_type === 'dataset'
                ? 'search'
                : r.source_id.startsWith('vis-')
                  ? 'visual'
                  : r.source_id.startsWith('vid-')
                    ? 'media'
                    : 'vault';
        rawItems.push({
          id: `loc-${r.id}`,
          title: r.title,
          description: r.content.slice(0, 220),
          source: `Local ${r.source_type}`,
          sourceScope: 'local',
          category: r.source_type,
          url: null,
          localRef: { section: navTarget, id: r.source_id },
          timestamp: r.updated_at,
          matchType: m.matchType,
          confidence: m.confidence,
          provider: 'Local SQLite Index',
          dedupKey: `local:${r.source_type}:${r.title.toLowerCase()}`,
        });
        localCount++;
      }
    }

    // Visual OCR text directly from visual_images
    if (['all', 'images', 'ocr', 'documents'].includes(category)) {
      const visRows = (
        query
          ? db
              .prepare(
                `SELECT id, file_name, last_ocr_json, sha256, created_at
                 FROM visual_images
                 WHERE file_name LIKE ? OR last_ocr_json LIKE ? OR sha256 LIKE ?
                 LIMIT 25`
              )
              .all(like, like, like)
          : db.prepare(`SELECT id, file_name, last_ocr_json, sha256, created_at FROM visual_images ORDER BY created_at DESC LIMIT 15`).all()
      ) as Array<{ id: string; file_name: string; last_ocr_json: string | null; sha256: string; created_at: string }>;

      for (const v of visRows) {
        let ocrText = '';
        try {
          if (v.last_ocr_json) ocrText = (JSON.parse(v.last_ocr_json) as { fullText?: string }).fullText || '';
        } catch {
          ocrText = '';
        }
        const desc = ocrText ? `OCR: ${ocrText.slice(0, 190)}` : `SHA-256: ${v.sha256.slice(0, 16)}…`;
        const m = scoreMatchType(query, v.file_name, ocrText || v.sha256);
        rawItems.push({
          id: `vis-${v.id}`,
          title: v.file_name,
          description: desc,
          source: 'Visual Intelligence',
          sourceScope: 'local',
          category: 'image',
          url: null,
          localRef: { section: 'visual', id: v.id },
          timestamp: v.created_at,
          matchType: m.matchType,
          confidence: m.confidence,
          provider: 'Local Image & OCR Store',
          dedupKey: `local:image:${v.id}`,
        });
        localCount++;
      }
    }

    // Video metadata, subtitles, audio transcripts & frame OCR
    if (['all', 'videos', 'ocr', 'documents'].includes(category)) {
      const vidRows = (
        query
          ? db
              .prepare(
                `SELECT id, file_name, codec_summary, subtitles_json, transcript_json, sha256, created_at
                 FROM media_videos
                 WHERE file_name LIKE ? OR subtitles_json LIKE ? OR transcript_json LIKE ? OR sha256 LIKE ?
                 LIMIT 25`
              )
              .all(like, like, like, like)
          : db.prepare(`SELECT id, file_name, codec_summary, subtitles_json, transcript_json, sha256, created_at FROM media_videos ORDER BY created_at DESC LIMIT 15`).all()
      ) as Array<{
        id: string;
        file_name: string;
        codec_summary: string;
        subtitles_json: string | null;
        transcript_json: string | null;
        sha256: string;
        created_at: string;
      }>;

      for (const vid of vidRows) {
        let snippet = `${vid.codec_summary} · SHA-256 ${vid.sha256.slice(0, 12)}`;
        try {
          if (vid.transcript_json) {
            const tr = JSON.parse(vid.transcript_json) as { fullText?: string };
            if (tr.fullText) snippet = `Transcript: ${tr.fullText.slice(0, 180)}`;
          } else if (vid.subtitles_json) {
            const subs = JSON.parse(vid.subtitles_json) as Array<{ text: string }>;
            if (subs.length > 0) snippet = `Subtitles: ${subs.map((s) => s.text).join(' ').slice(0, 180)}`;
          }
        } catch {
          // ignore
        }
        const m = scoreMatchType(query, vid.file_name, snippet);
        rawItems.push({
          id: `vid-${vid.id}`,
          title: vid.file_name,
          description: snippet,
          source: 'Video & Audio Intel',
          sourceScope: 'local',
          category: 'video',
          url: null,
          localRef: { section: 'media', id: vid.id },
          timestamp: vid.created_at,
          matchType: m.matchType,
          confidence: m.confidence,
          provider: 'Local FFmpeg Video Store',
          dedupKey: `local:video:${vid.id}`,
        });
        localCount++;
      }

      if (query) {
        const frameRows = db
          .prepare(
            `SELECT f.id, f.video_id, f.timestamp_ms, f.ocr_json, v.file_name, f.created_at
             FROM media_frames f
             JOIN media_videos v ON v.id = f.video_id
             WHERE f.ocr_json LIKE ?
             LIMIT 20`
          )
          .all(like) as Array<{
          id: string;
          video_id: string;
          timestamp_ms: number;
          ocr_json: string;
          file_name: string;
          created_at: string;
        }>;
        for (const f of frameRows) {
          let txt = '';
          try {
            txt = (JSON.parse(f.ocr_json) as { fullText?: string }).fullText || '';
          } catch {
            txt = '';
          }
          if (!txt) continue;
          const sec = (f.timestamp_ms / 1000).toFixed(1);
          const m = scoreMatchType(query, `${f.file_name} @ ${sec}s`, txt);
          rawItems.push({
            id: `vfrm-${f.id}`,
            title: `${f.file_name} (Frame @ ${sec}s)`,
            description: `Frame OCR: ${txt.slice(0, 190)}`,
            source: 'Video Frame OCR',
            sourceScope: 'local',
            category: 'ocr',
            url: null,
            localRef: { section: 'media', id: f.video_id },
            timestamp: f.created_at,
            matchType: m.matchType,
            confidence: m.confidence,
            provider: 'Local Video OCR Index',
            dedupKey: `local:vframe:${f.id}`,
          });
          localCount++;
        }
      }
    }

    providerSummaries.push({
      providerId: 'prov.document',
      name: 'Local SQLite, OCR & Video Index',
      scope: 'local',
      status: 'ok',
      count: localCount,
      note: 'Searched local files, OCR images, video subtitles/transcripts, reports, and imported datasets.',
    });
  }

  // 2. ONLINE PUBLIC SEARCH (Zero-key official APIs + configured custom providers)
  if ((scope === 'online' || scope === 'hybrid') && query.length > 0) {
    const onlineProviders = db
      .prepare(`SELECT id, name, modality, enabled, endpoint_url, requires_api_key, status FROM search_providers WHERE scope = 'online'`)
      .all() as Array<{
      id: string;
      name: string;
      modality: string;
      enabled: number;
      endpoint_url: string;
      requires_api_key: number;
      status: string;
    }>;

    const tasks: Promise<void>[] = [];

    for (const prov of onlineProviders) {
      // GitHub public repositories
      if (prov.id === 'prov.github' && prov.enabled && ['all', 'code', 'websites', 'repositories'].includes(category)) {
        tasks.push(
          (async () => {
            try {
              const sec = getProviderSecretInfo(prov.id);
              const headers: Record<string, string> = {
                Accept: 'application/vnd.github+json',
                'User-Agent': 'SENTOOL-Hybrid-Search/3.0',
              };
              if (sec.apiKey) headers.Authorization = `Bearer ${sec.apiKey}`;
              const resp = await safeFetch(
                `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&per_page=8`,
                { headers, timeoutMs: 5000 }
              );
              if (!resp.ok) {
                providerSummaries.push({
                  providerId: prov.id,
                  name: prov.name,
                  scope: 'online',
                  status: 'error',
                  count: 0,
                  note: `GitHub API HTTP ${resp.status}`,
                });
                return;
              }
              const data = (await resp.json()) as {
                items?: Array<{
                  id: number;
                  full_name: string;
                  html_url: string;
                  description: string | null;
                  stargazers_count?: number;
                  language?: string | null;
                  updated_at?: string;
                }>;
              };
              const list = data.items ?? [];
              for (const repo of list) {
                const desc = `${repo.description || 'Public repository'}${repo.language ? ` · ${repo.language}` : ''} · ★${repo.stargazers_count ?? 0}`;
                const m = scoreMatchType(query, repo.full_name, desc);
                rawItems.push({
                  id: `gh-${repo.id}`,
                  title: repo.full_name,
                  description: desc,
                  source: 'GitHub Public Repositories',
                  sourceScope: 'online',
                  category: 'code',
                  url: repo.html_url,
                  localRef: null,
                  timestamp: repo.updated_at || now,
                  matchType: m.matchType,
                  confidence: m.confidence,
                  provider: prov.name,
                  dedupKey: `url:${repo.html_url.toLowerCase()}`,
                });
              }
              providerSummaries.push({
                providerId: prov.id,
                name: prov.name,
                scope: 'online',
                status: 'ok',
                count: list.length,
                note: `${list.length} repository match(es)`,
              });
            } catch (err) {
              providerSummaries.push({
                providerId: prov.id,
                name: prov.name,
                scope: 'online',
                status: 'error',
                count: 0,
                note: err instanceof Error ? err.message : 'GitHub unreachable',
              });
            }
          })()
        );
      }

      // NIST NVD CVE Public Advisories
      else if (prov.id === 'prov.nvd' && prov.enabled && ['all', 'advisories', 'websites'].includes(category)) {
        tasks.push(
          (async () => {
            try {
              const sec = getProviderSecretInfo(prov.id);
              const headers: Record<string, string> = { 'User-Agent': 'SENTOOL-Hybrid-Search/3.0' };
              if (sec.apiKey) headers.apiKey = sec.apiKey;
              const resp = await safeFetch(
                `https://services.nvd.nist.gov/rest/json/cves/2.0?keywordSearch=${encodeURIComponent(query)}&resultsPerPage=6`,
                { headers, timeoutMs: 5500 }
              );
              if (!resp.ok) {
                providerSummaries.push({
                  providerId: prov.id,
                  name: prov.name,
                  scope: 'online',
                  status: 'error',
                  count: 0,
                  note: `NVD API HTTP ${resp.status}`,
                });
                return;
              }
              const data = (await resp.json()) as {
                vulnerabilities?: Array<{
                  cve?: {
                    id?: string;
                    published?: string;
                    descriptions?: Array<{ lang?: string; value?: string }>;
                  };
                }>;
              };
              const list = data.vulnerabilities ?? [];
              for (const v of list) {
                const cveId = v.cve?.id;
                if (!cveId) continue;
                const descObj = v.cve?.descriptions?.find((d) => d.lang === 'en') || v.cve?.descriptions?.[0];
                const desc = (descObj?.value || 'Public CVE advisory').slice(0, 240);
                const url = `https://nvd.nist.gov/vuln/detail/${cveId}`;
                const m = scoreMatchType(query, cveId, desc);
                rawItems.push({
                  id: `nvd-${cveId}`,
                  title: cveId,
                  description: desc,
                  source: 'NIST NVD CVE Database',
                  sourceScope: 'online',
                  category: 'advisory',
                  url,
                  localRef: null,
                  timestamp: v.cve?.published || now,
                  matchType: m.matchType,
                  confidence: m.confidence,
                  provider: prov.name,
                  dedupKey: `url:${url.toLowerCase()}`,
                });
              }
              providerSummaries.push({
                providerId: prov.id,
                name: prov.name,
                scope: 'online',
                status: 'ok',
                count: list.length,
                note: `${list.length} advisory match(es)`,
              });
            } catch (err) {
              providerSummaries.push({
                providerId: prov.id,
                name: prov.name,
                scope: 'online',
                status: 'error',
                count: 0,
                note: err instanceof Error ? err.message : 'NVD unreachable',
              });
            }
          })()
        );
      }

      // Wikipedia Public OpenSearch
      else if (prov.id === 'prov.wikipedia' && prov.enabled && ['all', 'websites', 'documents'].includes(category)) {
        tasks.push(
          (async () => {
            try {
              const resp = await safeFetch(
                `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=6&format=json`,
                { headers: { 'User-Agent': 'SENTOOL-Hybrid-Search/3.0' }, timeoutMs: 4500 }
              );
              if (!resp.ok) {
                providerSummaries.push({
                  providerId: prov.id,
                  name: prov.name,
                  scope: 'online',
                  status: 'error',
                  count: 0,
                  note: `Wikipedia HTTP ${resp.status}`,
                });
                return;
              }
              const tuple = (await resp.json()) as [string, string[], string[], string[]];
              const titles = tuple[1] ?? [];
              const snippets = tuple[2] ?? [];
              const urls = tuple[3] ?? [];
              let count = 0;
              for (let i = 0; i < titles.length; i++) {
                if (!urls[i]) continue;
                const desc = snippets[i] || 'Public Wikipedia reference article';
                const m = scoreMatchType(query, titles[i], desc);
                rawItems.push({
                  id: `wiki-${i}-${encodeURIComponent(titles[i]).slice(0, 16)}`,
                  title: titles[i],
                  description: desc,
                  source: 'Wikipedia OpenSearch',
                  sourceScope: 'online',
                  category: 'documentation',
                  url: urls[i],
                  localRef: null,
                  timestamp: now,
                  matchType: m.matchType,
                  confidence: m.confidence,
                  provider: prov.name,
                  dedupKey: `url:${urls[i].toLowerCase()}`,
                });
                count++;
              }
              providerSummaries.push({
                providerId: prov.id,
                name: prov.name,
                scope: 'online',
                status: 'ok',
                count,
                note: `${count} encyclopedic reference(s)`,
              });
            } catch (err) {
              providerSummaries.push({
                providerId: prov.id,
                name: prov.name,
                scope: 'online',
                status: 'error',
                count: 0,
                note: err instanceof Error ? err.message : 'Wikipedia unreachable',
              });
            }
          })()
        );
      }

      // Custom configured external search APIs (not built-in recon ones)
      else if (
        !['prov.domain', 'prov.ip', 'prov.username', 'prov.virustotal', 'prov.abuseipdb', 'prov.hibp'].includes(
          prov.id
        )
      ) {
        if (!prov.enabled || !prov.endpoint_url) {
          providerSummaries.push({
            providerId: prov.id,
            name: prov.name,
            scope: 'online',
            status: 'unconfigured',
            count: 0,
            note: 'Configure endpoint & optional API key in Provider Manager.',
          });
          continue;
        }
        const check = isValidOutboundHttpUrl(prov.endpoint_url);
        if (!check.valid) continue;

        tasks.push(
          (async () => {
            try {
              const sec = getProviderSecretInfo(prov.id);
              let targetUrl = prov.endpoint_url.includes('{query}')
                ? prov.endpoint_url.replace('{query}', encodeURIComponent(query))
                : `${prov.endpoint_url}${prov.endpoint_url.includes('?') ? '&' : '?'}q=${encodeURIComponent(query)}`;
              const headers: Record<string, string> = { 'User-Agent': 'SENTOOL-Hybrid-Search/3.0' };
              if (sec.apiKey) {
                if (sec.authMethod === 'bearer') headers[sec.authHeader] = `Bearer ${sec.apiKey}`;
                else if (sec.authMethod === 'header') headers[sec.authHeader] = sec.apiKey;
                else if (sec.authMethod === 'query') {
                  targetUrl += `${targetUrl.includes('?') ? '&' : '?'}${encodeURIComponent(sec.authHeader)}=${encodeURIComponent(sec.apiKey)}`;
                }
              }
              const resp = await safeFetch(targetUrl, { headers, timeoutMs: 5000 });
              if (!resp.ok) {
                providerSummaries.push({
                  providerId: prov.id,
                  name: prov.name,
                  scope: 'online',
                  status: 'error',
                  count: 0,
                  note: `HTTP ${resp.status}`,
                });
                return;
              }
              const data = (await resp.json()) as {
                results?: Array<{ title?: string; url?: string; snippet?: string; description?: string }>;
              };
              const list = (data.results ?? []).slice(0, 8);
              let count = 0;
              for (const item of list) {
                if (!item.title || !item.url) continue;
                const desc = item.snippet || item.description || 'External provider match';
                const m = scoreMatchType(query, item.title, desc);
                rawItems.push({
                  id: `cust-${prov.id}-${count}`,
                  title: item.title,
                  description: desc,
                  source: prov.name,
                  sourceScope: 'online',
                  category: prov.modality,
                  url: item.url,
                  localRef: null,
                  timestamp: now,
                  matchType: m.matchType,
                  confidence: m.confidence,
                  provider: prov.name,
                  dedupKey: `url:${item.url.toLowerCase()}`,
                });
                count++;
              }
              providerSummaries.push({
                providerId: prov.id,
                name: prov.name,
                scope: 'online',
                status: 'ok',
                count,
                note: `${count} custom provider result(s)`,
              });
            } catch (err) {
              providerSummaries.push({
                providerId: prov.id,
                name: prov.name,
                scope: 'online',
                status: 'error',
                count: 0,
                note: err instanceof Error ? err.message : 'Custom provider error',
              });
            }
          })()
        );
      }
    }

    await Promise.all(tasks);
  }

  // Deduplication & sorting
  const totalBeforeDedup = rawItems.length;
  let processed = rawItems;
  if (deduplicate) {
    const seen = new Set<string>();
    processed = rawItems.filter((item) => {
      if (seen.has(item.dedupKey)) return false;
      seen.add(item.dedupKey);
      return true;
    });
  }

  processed.sort((a, b) => {
    if (sortBy === 'newest') return b.timestamp.localeCompare(a.timestamp);
    if (sortBy === 'source') return a.sourceScope.localeCompare(b.sourceScope) || a.source.localeCompare(b.source);
    return (b.confidence ?? 0) - (a.confidence ?? 0);
  });

  const totalAfterDedup = processed.length;
  const startIdx = (page - 1) * pageSize;
  const paged = processed.slice(startIdx, startIdx + pageSize);

  const imageShortcuts = query
    ? [
        {
          name: 'DuckDuckGo Images',
          url: `https://duckduckgo.com/?q=${encodeURIComponent(query)}&ia=images&iax=images`,
          note: `Search public images for "${query}"`,
        },
        {
          name: 'Wikimedia Commons',
          url: `https://commons.wikimedia.org/w/index.php?search=${encodeURIComponent(query)}`,
          note: `Search open-licensed media files`,
        },
        {
          name: 'GitHub Code Search',
          url: `https://github.com/search?q=${encodeURIComponent(query)}&type=code`,
          note: `Search public source files`,
        },
      ]
    : [];

  return {
    query,
    scope,
    category,
    totalBeforeDedup,
    totalAfterDedup,
    page,
    pageSize,
    items: paged,
    providerSummaries,
    imageShortcuts,
    limitations: [
      'Unauthenticated GitHub API calls are limited to 60 requests/hour unless an optional personal token is added in Provider Manager.',
      'NIST NVD CVE API applies rate throttling without an API key; online results only reflect real live responses.',
    ],
  };
}
