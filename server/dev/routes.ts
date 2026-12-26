import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { db } from '../db.ts';
import { runHttpDiagnostics } from '../network/diagnostics.ts';
import { safeFetch } from '../security.ts';

function formatAndValidateXml(raw: string): { valid: boolean; formatted: string; rootTag: string | null; elementCount: number; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, formatted: '', rootTag: null, elementCount: 0, error: 'Empty XML input.' };

  const stack: string[] = [];
  const tokens = trimmed
    .replace(/>\s+</g, '><')
    .match(/<[^>]+>|[^<]+/g) ?? [];

  const out: string[] = [];
  let elementCount = 0;
  let rootTag: string | null = null;

  for (const tok of tokens) {
    if (tok.startsWith('<?') || tok.startsWith('<!')) {
      out.push(`${'  '.repeat(stack.length)}${tok.trim()}`);
      continue;
    }
    if (tok.startsWith('</')) {
      const tagName = tok.slice(2, -1).trim().split(/\s+/)[0];
      const top = stack.pop();
      if (top !== tagName) {
        return {
          valid: false,
          formatted: trimmed,
          rootTag,
          elementCount,
          error: `Mismatched closing tag </${tagName}> (expected </${top ?? 'none'}>).`,
        };
      }
      out.push(`${'  '.repeat(stack.length)}${tok.trim()}`);
    } else if (tok.startsWith('<')) {
      const selfClosing = tok.endsWith('/>');
      const inner = tok.slice(1, selfClosing ? -2 : -1).trim();
      const tagName = inner.split(/[\s/>]/)[0];
      if (!tagName || !/^[a-zA-Z_:][\w:.-]*$/.test(tagName)) {
        return {
          valid: false,
          formatted: trimmed,
          rootTag,
          elementCount,
          error: `Invalid XML tag "${tagName}".`,
        };
      }
      if (!rootTag) rootTag = tagName;
      elementCount++;
      out.push(`${'  '.repeat(stack.length)}${tok.trim()}`);
      if (!selfClosing) stack.push(tagName);
    } else {
      const cleanText = tok.trim();
      if (cleanText) {
        out.push(`${'  '.repeat(stack.length)}${cleanText}`);
      }
    }
  }

  if (stack.length > 0) {
    return {
      valid: false,
      formatted: trimmed,
      rootTag,
      elementCount,
      error: `Unclosed XML tag <${stack[stack.length - 1]}>.`,
    };
  }

  return { valid: true, formatted: out.join('\n'), rootTag, elementCount };
}

function parseSimpleYaml(raw: string): { valid: boolean; parsed: Record<string, unknown> | unknown[]; lineCount: number; error?: string } {
  const lines = raw.split(/\r?\n/);
  const result: Record<string, unknown> = {};
  let currentKey: string | null = null;
  let currentList: string[] | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trimStart().startsWith('#') || line.trim() === '---') continue;
    if (/\t/.test(line.slice(0, line.search(/\S|$/)))) {
      return {
        valid: false,
        parsed: {},
        lineCount: lines.length,
        error: `Line ${i + 1}: YAML indentation must use spaces, not tabs.`,
      };
    }

    const listMatch = line.match(/^\s*-\s+(.*)$/);
    if (listMatch) {
      if (!currentKey) {
        currentKey = 'items';
      }
      if (!currentList) {
        currentList = [];
        result[currentKey] = currentList;
      }
      currentList.push(listMatch[1].trim().replace(/^["']|["']$/g, ''));
      continue;
    }

    const kvMatch = line.match(/^\s*([a-zA-Z0-9_.-]+)\s*:\s*(.*)$/);
    if (!kvMatch) {
      return {
        valid: false,
        parsed: {},
        lineCount: lines.length,
        error: `Line ${i + 1}: Expected "key: value" or "- item".`,
      };
    }
    currentList = null;
    currentKey = kvMatch[1];
    const valRaw = kvMatch[2].trim();
    if (valRaw === '') {
      result[currentKey] = {};
    } else if (valRaw === 'true' || valRaw === 'false') {
      result[currentKey] = valRaw === 'true';
    } else if (/^-?\d+(\.\d+)?$/.test(valRaw)) {
      result[currentKey] = Number(valRaw);
    } else {
      result[currentKey] = valRaw.replace(/^["']|["']$/g, '');
    }
  }

  return { valid: true, parsed: result, lineCount: lines.length };
}

export function createDevRouter(): Router {
  const router = Router();

  router.post('/xml', (req: Request, res: Response) => {
    const resXml = formatAndValidateXml(String(req.body?.xml || ''));
    res.json(resXml);
  });

  router.post('/yaml', (req: Request, res: Response) => {
    const resYaml = parseSimpleYaml(String(req.body?.yaml || ''));
    res.json(resYaml);
  });

  router.post('/crypto-random', (req: Request, res: Response) => {
    const count = Math.min(20, Math.max(1, Number(req.body?.count || 4)));
    const byteLength = Math.min(64, Math.max(8, Number(req.body?.byteLength || 24)));
    const uuids = Array.from({ length: count }, () => crypto.randomUUID());
    const tokensHex = Array.from({ length: count }, () => crypto.randomBytes(byteLength).toString('hex'));
    const tokensBase64Url = Array.from({ length: count }, () => crypto.randomBytes(byteLength).toString('base64url'));
    res.json({ uuids, tokensHex, tokensBase64Url });
  });

  router.post('/http-inspect', async (req: Request, res: Response) => {
    try {
      const result = await runHttpDiagnostics(String(req.body?.url || ''));
      res.json({ result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'HTTP inspection failed.' });
    }
  });

  router.get('/github/repo', async (req: Request, res: Response) => {
    const repo = String(req.query.repo || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
    if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo)) {
      res.status(400).json({ error: 'Provide a valid GitHub repository slug (e.g. facebook/react).' });
      return;
    }

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'SENTOOL-DevToolbox/4.0',
    };
    if (process.env.GITHUB_TOKEN && process.env.GITHUB_TOKEN.trim()) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN.trim()}`;
    }

    try {
      const [repoRes, relRes, comRes] = await Promise.all([
        safeFetch(`https://api.github.com/repos/${repo}`, { headers, timeoutMs: 7000 }),
        safeFetch(`https://api.github.com/repos/${repo}/releases?per_page=8`, { headers, timeoutMs: 7000 }),
        safeFetch(`https://api.github.com/repos/${repo}/commits?per_page=10`, { headers, timeoutMs: 7000 }),
      ]);

      if (!repoRes.ok) {
        res.status(repoRes.status).json({ error: `GitHub API returned HTTP ${repoRes.status} for ${repo}.` });
        return;
      }

      const repoJson = (await repoRes.json()) as Record<string, unknown>;
      const relJson = relRes.ok ? ((await relRes.json()) as Array<Record<string, unknown>>) : [];
      const comJson = comRes.ok ? ((await comRes.json()) as Array<Record<string, unknown>>) : [];

      db.prepare(`UPDATE tools SET execution_count = execution_count + 1, last_used_at = ? WHERE id = 'dev.toolbox-suite'`).run(
        new Date().toISOString()
      );

      res.json({
        repository: {
          fullName: repoJson.full_name,
          description: repoJson.description,
          htmlUrl: repoJson.html_url,
          language: repoJson.language,
          stars: repoJson.stargazers_count,
          forks: repoJson.forks_count,
          openIssues: repoJson.open_issues_count,
          license: (repoJson.license as { spdx_id?: string } | null)?.spdx_id ?? null,
          defaultBranch: repoJson.default_branch,
          updatedAt: repoJson.updated_at,
        },
        releases: relJson.map((r) => ({
          id: r.id,
          tagName: r.tag_name,
          name: r.name,
          publishedAt: r.published_at,
          prerelease: Boolean(r.prerelease),
          htmlUrl: r.html_url,
        })),
        commits: comJson.map((c) => {
          const commitObj = (c.commit || {}) as Record<string, unknown>;
          const authorObj = (commitObj.author || {}) as Record<string, unknown>;
          return {
            sha: String(c.sha || '').slice(0, 7),
            message: String(commitObj.message || '').split('\n')[0],
            author: String(authorObj.name || 'unknown'),
            date: String(authorObj.date || ''),
            htmlUrl: String(c.html_url || ''),
          };
        }),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'GitHub lookup failed.' });
    }
  });

  return router;
}
