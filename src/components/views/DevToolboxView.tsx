import { Fragment, useMemo, useRef, useState } from 'react';
import {
  Wrench,
  FileCode2,
  Binary,
  KeyRound,
  Globe,
  Github,
  Type,
  QrCode,
  RefreshCw,
  Check,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import { BarcodeFormat, EncodeHintType, QRCodeWriter } from '@zxing/library';
import jsQR from 'jsqr';
import { sentoolApi } from '@/src/services/api';
import type { ToastItem } from '../ToastStack';

interface DevToolboxViewProps {
  onNotify: (title: string, tone?: ToastItem['tone'], detail?: string) => void;
}

type DevTab = 'text' | 'data' | 'encoding' | 'crypto' | 'web' | 'github';

// Pure React safe Markdown previewer (never uses dangerouslySetInnerHTML)
function SafeMarkdownPreview({ source }: { source: string }) {
  const lines = source.split('\n');
  return (
    <div className="space-y-2 text-xs leading-relaxed text-[#18181B] dark:text-[#F5F5F5]">
      {lines.map((line, idx) => {
        if (line.startsWith('### ')) return <h3 key={idx} className="text-sm font-semibold mt-2">{line.slice(4)}</h3>;
        if (line.startsWith('## ')) return <h2 key={idx} className="text-base font-semibold mt-2">{line.slice(3)}</h2>;
        if (line.startsWith('# ')) return <h1 key={idx} className="text-lg font-semibold mt-2">{line.slice(2)}</h1>;
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={idx} className="flex gap-2 pl-2">
              <span className="text-[#38BDF8]">•</span>
              <span>{line.slice(2)}</span>
            </div>
          );
        }
        if (line.trim().startsWith('```')) {
          return <hr key={idx} className="border-[#E4E4E7] dark:border-[#202020]" />;
        }
        const parts = line.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
        return (
          <p key={idx} className="min-h-[1em]">
            {parts.map((part, pIdx) => {
              if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
                return (
                  <code
                    key={pIdx}
                    className="px-1 py-0.5 rounded bg-[#E4E4E7] dark:bg-[#202020] font-mono text-[11px]"
                  >
                    {part.slice(1, -1)}
                  </code>
                );
              }
              if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
                return <strong key={pIdx}>{part.slice(2, -2)}</strong>;
              }
              return <Fragment key={pIdx}>{part}</Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

function parseCsvMatrix(raw: string): string[][] {
  return raw
    .trim()
    .split(/\r?\n/)
    .slice(0, 60)
    .map((line) => line.split(',').map((cell) => cell.trim()));
}

function hexToRgbHsl(hex: string) {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
    }
    h /= 6;
  }
  return {
    rgb: `rgb(${r}, ${g}, ${b})`,
    hsl: `hsl(${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`,
  };
}

export function DevToolboxView({ onNotify }: DevToolboxViewProps) {
  const [tab, setTab] = useState<DevTab>('text');

  // Text tab
  const [textA, setTextA] = useState('# SENTOOL Release Notes\n- **Local-First** intelligence engine\n- Inline `SHA-256` evidence checks');
  const [textB, setTextB] = useState('# SENTOOL Release Notes\n- **Local-First** intelligence engine\n- Streaming `.pcapng` packet engine');
  const [regexPattern, setRegexPattern] = useState('[A-Za-z0-9._-]+@[A-Za-z0-9.-]+');
  const [regexInput, setRegexInput] = useState('Contact security@example.com or ops@sentool.local for reports.');

  // Data tab
  const [dataInput, setDataInput] = useState('{\n  "platform": "SENTOOL",\n  "version": "1.0.0",\n  "localFirst": true\n}');
  const [dataOutput, setDataOutput] = useState('');
  const [csvPreview, setCsvPreview] = useState<string[][]>([]);

  // Encoding tab
  const [encInput, setEncInput] = useState('SENTOOL / Security & Intelligence Toolkit ✓');
  const [jwtInput, setJwtInput] = useState(
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzZW50b29sIiwicm9sZSI6Im9wZXJhdG9yIn0.signature'
  );

  // Crypto tab
  const [cryptoInput, setCryptoInput] = useState('sentool-integrity-check');
  const [hashOutputs, setHashOutputs] = useState<{ sha256: string; sha512: string; sha1: string } | null>(null);
  const [hashExpected, setHashExpected] = useState('');
  const [randomBundle, setRandomBundle] = useState<{ uuids: string[]; tokensHex: string[]; tokensBase64Url: string[] } | null>(null);
  const [fileChecksum, setFileChecksum] = useState<{ name: string; size: number; sha256: string; sha512: string } | null>(null);

  // Web & QR tab
  const [qrInput, setQrInput] = useState('https://example.com');
  const [decodedQr, setDecodedQr] = useState<string | null>(null);
  const [probeUrl, setProbeUrl] = useState('https://example.com');
  const [probeResult, setProbeResult] = useState<Record<string, unknown> | null>(null);
  const [colorHex, setColorHex] = useState('#38BDF8');
  const qrFileRef = useRef<HTMLInputElement>(null);

  // GitHub tab
  const [repoInput, setRepoInput] = useState('nodejs/node');
  const [githubData, setGithubData] = useState<Awaited<ReturnType<typeof sentoolApi.devGithubRepo>> | null>(null);
  const [ghLoading, setGhLoading] = useState(false);

  const textStats = useMemo(() => {
    const trimmed = textA.trim();
    return {
      chars: textA.length,
      words: trimmed ? trimmed.split(/\s+/).length : 0,
      lines: textA ? textA.split('\n').length : 0,
    };
  }, [textA]);

  const textDiff = useMemo(() => {
    const aLines = textA.split('\n');
    const bLines = textB.split('\n');
    const setA = new Set(aLines);
    const setB = new Set(bLines);
    return {
      removed: aLines.filter((l) => !setB.has(l)),
      added: bLines.filter((l) => !setA.has(l)),
    };
  }, [textA, textB]);

  const regexEval = useMemo(() => {
    try {
      const re = new RegExp(regexPattern, 'g');
      const matches = [...regexInput.matchAll(re)].map((m) => m[0]);
      return { valid: true, matches, error: null as string | null };
    } catch (err) {
      return { valid: false, matches: [] as string[], error: err instanceof Error ? err.message : 'Invalid regex' };
    }
  }, [regexPattern, regexInput]);

  const jwtDecoded = useMemo(() => {
    const parts = jwtInput.trim().split('.');
    if (parts.length < 2) return { error: 'Expected header.payload[.signature] JWT format.' };
    try {
      const decodeB64Url = (s: string) => {
        const norm = s.replace(/-/g, '+').replace(/_/g, '/');
        const pad = norm + '='.repeat((4 - (norm.length % 4)) % 4);
        return JSON.parse(atob(pad)) as Record<string, unknown>;
      };
      return {
        header: decodeB64Url(parts[0]),
        payload: decodeB64Url(parts[1]),
        hasSignature: Boolean(parts[2]),
      };
    } catch {
      return { error: 'Unable to base64url-decode JWT JSON header/payload.' };
    }
  }, [jwtInput]);

  const unicodeRows = useMemo(
    () =>
      Array.from(encInput)
        .slice(0, 32)
        .map((ch) => ({
          ch,
          codePoint: `U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`,
          utf8Hex: Array.from(new TextEncoder().encode(ch))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join(' '),
        })),
    [encInput]
  );

  const qrMatrix = useMemo(() => {
    if (!qrInput.trim()) return null;
    try {
      const writer = new QRCodeWriter();
      const hints = new Map([[EncodeHintType.MARGIN, 1]]);
      const matrix = writer.encode(qrInput.slice(0, 500), BarcodeFormat.QR_CODE, 0, 0, hints);
      const size = matrix.getWidth();
      const cells: { x: number; y: number }[] = [];
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (matrix.get(x, y)) cells.push({ x, y });
        }
      }
      return { size, cells };
    } catch {
      return null;
    }
  }, [qrInput]);

  const colorInfo = useMemo(() => hexToRgbHsl(colorHex), [colorHex]);

  const urlParsed = useMemo(() => {
    try {
      const u = new URL(probeUrl);
      return {
        protocol: u.protocol,
        host: u.host,
        pathname: u.pathname,
        searchParams: [...u.searchParams.entries()],
      };
    } catch {
      return null;
    }
  }, [probeUrl]);

  const computeWebCryptoHashes = async (bytes: ArrayBuffer) => {
    const toHex = (buf: ArrayBuffer) =>
      Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    const [s256, s512, s1] = await Promise.all([
      crypto.subtle.digest('SHA-256', bytes),
      crypto.subtle.digest('SHA-512', bytes),
      crypto.subtle.digest('SHA-1', bytes),
    ]);
    return { sha256: toHex(s256), sha512: toHex(s512), sha1: toHex(s1) };
  };

  const handleHashText = async () => {
    const bytes = new TextEncoder().encode(cryptoInput).buffer;
    const res = await computeWebCryptoHashes(bytes);
    setHashOutputs(res);
  };

  const handleFileChecksum = async (files: FileList | null) => {
    if (!files || !files[0]) return;
    const file = files[0];
    const buf = await file.arrayBuffer();
    const res = await computeWebCryptoHashes(buf);
    setFileChecksum({ name: file.name, size: file.size, sha256: res.sha256, sha512: res.sha512 });
  };

  const handleQrImageDecode = async (files: FileList | null) => {
    if (!files || !files[0]) return;
    const imgUrl = URL.createObjectURL(files[0]);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not decode image.'));
        img.src = imgUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context unavailable');
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, img.width, img.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height);
      if (!code) {
        setDecodedQr('No QR code detected in image.');
        onNotify('No QR symbol found', 'warning');
      } else {
        setDecodedQr(code.data);
        onNotify('QR payload decoded offline', 'success');
      }
    } catch (err) {
      onNotify('QR decode failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  };

  const handleValidateData = async (mode: 'json-fmt' | 'json-min' | 'xml' | 'yaml' | 'csv') => {
    setCsvPreview([]);
    try {
      if (mode === 'json-fmt' || mode === 'json-min') {
        const parsed = JSON.parse(dataInput);
        setDataOutput(JSON.stringify(parsed, null, mode === 'json-fmt' ? 2 : 0));
      } else if (mode === 'xml') {
        const res = await sentoolApi.devXml(dataInput);
        if (!res.valid) throw new Error(res.error || 'Invalid XML');
        setDataOutput(res.formatted);
      } else if (mode === 'yaml') {
        const res = await sentoolApi.devYaml(dataInput);
        if (!res.valid) throw new Error(res.error || 'Invalid YAML');
        setDataOutput(JSON.stringify(res.parsed, null, 2));
      } else {
        const matrix = parseCsvMatrix(dataInput);
        setCsvPreview(matrix);
        setDataOutput(`Parsed ${matrix.length} CSV rows.`);
      }
    } catch (err) {
      onNotify('Parse error', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleFetchGithub = async (e: React.FormEvent) => {
    e.preventDefault();
    setGhLoading(true);
    try {
      const data = await sentoolApi.devGithubRepo(repoInput);
      setGithubData(data);
    } catch (err) {
      onNotify('GitHub lookup failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setGhLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
          Developer Toolbox
        </h1>
        <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
          Local-first text/diff/regex/Markdown tools, JSON/XML/YAML/CSV formatters, Unicode/JWT codecs, WebCrypto hashing, QR encode/decode, and public GitHub repo inspection.
        </p>
      </div>

      {/* Category tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#E4E4E7]/60 dark:bg-[#121212] border border-[#E4E4E7] dark:border-[#202020]">
        {(
          [
            { id: 'text', label: 'Text & Markdown', icon: Type },
            { id: 'data', label: 'JSON / XML / YAML / CSV', icon: FileCode2 },
            { id: 'encoding', label: 'Encoding & JWT', icon: Binary },
            { id: 'crypto', label: 'Crypto & Integrity', icon: KeyRound },
            { id: 'web', label: 'Web, Color & QR', icon: Globe },
            { id: 'github', label: 'GitHub Inspector', icon: Github },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                  : 'text-[#71717A] dark:text-[#929292]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#38BDF8]' : ''}`} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TEXT & MARKDOWN */}
      {tab === 'text' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium">Primary Text / Markdown</span>
                <span className="font-mono text-[11px] text-[#71717A] tabular-nums">
                  {textStats.words} words · {textStats.chars} chars · {textStats.lines} lines
                </span>
              </div>
              <textarea
                rows={7}
                value={textA}
                onChange={(e) => setTextA(e.target.value)}
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 font-mono text-xs"
              />
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => setTextA((s) => s.toUpperCase())} className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] cursor-pointer">
                  UPPER
                </button>
                <button type="button" onClick={() => setTextA((s) => s.toLowerCase())} className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] cursor-pointer">
                  lower
                </button>
                <button
                  type="button"
                  onClick={() => setTextA((s) => s.toLowerCase().replace(/\s+/g, '_'))}
                  className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] cursor-pointer"
                >
                  snake_case
                </button>
              </div>
            </section>

            <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2">
              <span className="text-xs font-medium block">Safe Markdown Preview</span>
              <div className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] p-3 min-h-[140px]">
                <SafeMarkdownPreview source={textA} />
              </div>
            </section>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2">
              <span className="font-medium block">Text Diff Compare Target (vs Primary)</span>
              <textarea
                rows={4}
                value={textB}
                onChange={(e) => setTextB(e.target.value)}
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-2.5 font-mono"
              />
              <div className="font-mono text-[11px] space-y-1">
                {textDiff.removed.map((l, i) => (
                  <div key={`r-${i}`} className="text-[#EF4444]">- {l}</div>
                ))}
                {textDiff.added.map((l, i) => (
                  <div key={`a-${i}`} className="text-[#22C55E]">+ {l}</div>
                ))}
              </div>
            </section>

            <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2">
              <span className="font-medium block">Regex Tester</span>
              <input
                type="text"
                value={regexPattern}
                onChange={(e) => setRegexPattern(e.target.value)}
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-2.5 py-1.5 font-mono"
              />
              <textarea
                rows={3}
                value={regexInput}
                onChange={(e) => setRegexInput(e.target.value)}
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-2.5 font-mono"
              />
              {regexEval.valid ? (
                <div className="font-mono text-[11px] text-[#38BDF8]">
                  Matches ({regexEval.matches.length}): {regexEval.matches.join(' | ') || 'none'}
                </div>
              ) : (
                <div className="text-[#EF4444]">{regexEval.error}</div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* DATA */}
      {tab === 'data' && (
        <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3 text-xs">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void handleValidateData('json-fmt')} className="px-3 py-1.5 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer">
              Format JSON
            </button>
            <button type="button" onClick={() => void handleValidateData('json-min')} className="px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] cursor-pointer">
              Minify JSON
            </button>
            <button type="button" onClick={() => void handleValidateData('xml')} className="px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] cursor-pointer">
              Validate &amp; Format XML
            </button>
            <button type="button" onClick={() => void handleValidateData('yaml')} className="px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] cursor-pointer">
              Parse YAML to JSON
            </button>
            <button type="button" onClick={() => void handleValidateData('csv')} className="px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] cursor-pointer">
              Preview CSV Table
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <textarea
              rows={10}
              value={dataInput}
              onChange={(e) => setDataInput(e.target.value)}
              placeholder="Paste JSON, XML, YAML, or CSV…"
              className="rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 font-mono text-xs"
            />
            <pre className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/70 dark:bg-[#0D0D0D] p-3 font-mono text-[11px] overflow-auto max-h-72">
              {dataOutput || 'Formatted or validated output appears here.'}
            </pre>
          </div>
          {csvPreview.length > 0 ? (
            <div className="overflow-x-auto border border-[#E4E4E7] dark:border-[#202020] rounded">
              <table className="w-full text-left font-mono text-[11px]">
                <tbody>
                  {csvPreview.map((row, ri) => (
                    <tr key={ri} className={ri === 0 ? 'bg-[#F4F4F5] dark:bg-[#171717] font-semibold' : 'border-t border-[#E4E4E7] dark:border-[#202020]'}>
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-3 py-1.5">{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      )}

      {/* ENCODING & JWT */}
      {tab === 'encoding' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
            <span className="font-medium block">Base64 / URL / Unicode Codepoint Inspector</span>
            <textarea
              rows={3}
              value={encInput}
              onChange={(e) => setEncInput(e.target.value)}
              className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-2.5 font-mono"
            />
            <div className="space-y-2 font-mono text-[11px]">
              <div className="p-2 rounded bg-[#F4F4F5] dark:bg-[#0D0D0D] break-all">
                <span className="text-[#71717A]">Base64: </span>
                {btoa(unescape(encodeURIComponent(encInput)))}
              </div>
              <div className="p-2 rounded bg-[#F4F4F5] dark:bg-[#0D0D0D] break-all">
                <span className="text-[#71717A]">URL Encoded: </span>
                {encodeURIComponent(encInput)}
              </div>
            </div>
            <div className="max-h-40 overflow-y-auto border border-[#E4E4E7] dark:border-[#202020] rounded">
              <table className="w-full text-left font-mono text-[11px]">
                <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A]">
                  <tr>
                    <th className="py-1.5 px-2.5">Char</th>
                    <th className="py-1.5 px-2.5">Codepoint</th>
                    <th className="py-1.5 px-2.5">UTF-8 Hex</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                  {unicodeRows.map((u, idx) => (
                    <tr key={idx}>
                      <td className="py-1 px-2.5">{u.ch}</td>
                      <td className="py-1 px-2.5 text-[#38BDF8]">{u.codePoint}</td>
                      <td className="py-1 px-2.5">{u.utf8Hex}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
            <span className="font-medium block">Offline JWT Decoder (No Signature Validation Claimed)</span>
            <textarea
              rows={3}
              value={jwtInput}
              onChange={(e) => setJwtInput(e.target.value)}
              className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-2.5 font-mono"
            />
            <pre className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 font-mono text-[11px] overflow-auto">
              {JSON.stringify(jwtDecoded, null, 2)}
            </pre>
          </section>
        </div>
      )}

      {/* CRYPTO & INTEGRITY */}
      {tab === 'crypto' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
            <span className="font-medium block">WebCrypto Hash &amp; File Integrity Checker</span>
            <div className="flex gap-2">
              <input
                type="text"
                value={cryptoInput}
                onChange={(e) => setCryptoInput(e.target.value)}
                className="flex-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-2.5 py-1.5 font-mono"
              />
              <button
                type="button"
                onClick={() => void handleHashText()}
                className="px-3 py-1.5 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer"
              >
                Hash Text
              </button>
            </div>
            {hashOutputs ? (
              <div className="space-y-1.5 font-mono text-[11px] break-all bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 rounded">
                <p><span className="text-[#38BDF8]">SHA-256:</span> {hashOutputs.sha256}</p>
                <p><span className="text-[#38BDF8]">SHA-512:</span> {hashOutputs.sha512}</p>
                <p><span className="text-[#71717A]">SHA-1:</span> {hashOutputs.sha1}</p>
              </div>
            ) : null}

            <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#202020] space-y-2">
              <label className="block font-medium">Local Browser File Checksum + Verification</label>
              <input type="file" onChange={(e) => void handleFileChecksum(e.target.files)} className="text-xs" />
              <input
                type="text"
                value={hashExpected}
                onChange={(e) => setHashExpected(e.target.value)}
                placeholder="Paste expected SHA-256 digest to compare…"
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-2.5 py-1.5 font-mono"
              />
              {fileChecksum ? (
                <div className="p-2.5 rounded border border-[#E4E4E7] dark:border-[#202020] font-mono text-[11px] break-all space-y-1">
                  <p>{fileChecksum.name} ({fileChecksum.size} bytes)</p>
                  <p>SHA-256: {fileChecksum.sha256}</p>
                  {hashExpected.trim() ? (
                    <p className={hashExpected.trim().toLowerCase() === fileChecksum.sha256 ? 'text-[#22C55E] flex items-center gap-1' : 'text-[#EF4444] flex items-center gap-1'}>
                      {hashExpected.trim().toLowerCase() === fileChecksum.sha256 ? <Check className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                      {hashExpected.trim().toLowerCase() === fileChecksum.sha256 ? 'SHA-256 Match Verified' : 'SHA-256 Does Not Match'}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </section>

          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-medium">CSPRNG UUID v4 &amp; Token Generator</span>
              <button
                type="button"
                onClick={() => void sentoolApi.devRandom(4, 24).then(setRandomBundle)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Generate CSPRNG Batch
              </button>
            </div>
            {randomBundle ? (
              <pre className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 font-mono text-[11px] overflow-auto">
                {JSON.stringify(randomBundle, null, 2)}
              </pre>
            ) : (
              <p className="text-[#71717A]">Generates hardware-seeded Node `crypto.randomUUID()` and `randomBytes(24)` secrets.</p>
            )}
          </section>
        </div>
      )}

      {/* WEB, COLOR & QR */}
      {tab === 'web' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
            <span className="font-medium flex items-center gap-1.5">
              <QrCode className="w-4 h-4 text-[#38BDF8]" />
              Offline QR Code Encoder &amp; Reader
            </span>
            <input
              type="text"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="URL or payload to encode…"
              className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-2.5 py-1.5 font-mono"
            />
            {qrMatrix ? (
              <div className="p-3 bg-white rounded inline-block border border-[#E4E4E7]">
                <svg
                  width={160}
                  height={160}
                  viewBox={`0 0 ${qrMatrix.size} ${qrMatrix.size}`}
                  role="img"
                  aria-label="Generated QR Code"
                >
                  <rect width={qrMatrix.size} height={qrMatrix.size} fill="#FFFFFF" />
                  {qrMatrix.cells.map((c, idx) => (
                    <rect key={idx} x={c.x} y={c.y} width={1} height={1} fill="#080808" />
                  ))}
                </svg>
              </div>
            ) : null}
            <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#202020] space-y-2">
              <input
                ref={qrFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleQrImageDecode(e.target.files)}
              />
              <button
                type="button"
                onClick={() => qrFileRef.current?.click()}
                className="px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] cursor-pointer"
              >
                Decode QR from Image (jsQR)
              </button>
              {decodedQr ? (
                <p className="p-2 rounded bg-[#F4F4F5] dark:bg-[#0D0D0D] font-mono break-all text-[#38BDF8]">
                  {decodedQr}
                </p>
              ) : null}
            </div>
          </section>

          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
            <span className="font-medium block">URL Parser, HTTP Header Probe &amp; Color Converter</span>
            <div className="flex gap-2">
              <input
                type="text"
                value={probeUrl}
                onChange={(e) => setProbeUrl(e.target.value)}
                className="flex-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-2.5 py-1.5 font-mono"
              />
              <button
                type="button"
                onClick={() =>
                  void sentoolApi
                    .devHttpInspect(probeUrl)
                    .then((r) => setProbeResult(r.result))
                    .catch((e) => onNotify('HTTP inspect failed', 'error', e instanceof Error ? e.message : undefined))
                }
                className="px-3 py-1.5 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer"
              >
                Inspect HTTP
              </button>
            </div>
            {urlParsed ? (
              <div className="font-mono text-[11px] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-2.5 rounded">
                Host: {urlParsed.host} · Path: {urlParsed.pathname}
              </div>
            ) : null}
            {probeResult ? (
              <pre className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-2.5 font-mono text-[11px] max-h-40 overflow-auto">
                {JSON.stringify(probeResult, null, 2)}
              </pre>
            ) : null}
            <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#202020] flex items-center gap-3">
              <input type="color" value={colorHex} onChange={(e) => setColorHex(e.target.value)} aria-label="Color picker" />
              <input
                type="text"
                value={colorHex}
                onChange={(e) => setColorHex(e.target.value)}
                className="w-28 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-2 py-1 font-mono"
              />
              {colorInfo ? (
                <span className="font-mono text-[11px] text-[#71717A] dark:text-[#929292]">
                  {colorInfo.rgb} · {colorInfo.hsl}
                </span>
              ) : null}
            </div>
          </section>
        </div>
      )}

      {/* GITHUB */}
      {tab === 'github' && (
        <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4 text-xs">
          <form onSubmit={handleFetchGithub} className="flex gap-2">
            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="owner/repo (e.g. nodejs/node)"
              className="flex-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 font-mono"
            />
            <button
              type="submit"
              disabled={ghLoading}
              className="px-4 py-2 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer"
            >
              {ghLoading ? 'Fetching…' : 'Inspect Public Repo'}
            </button>
          </form>

          {githubData ? (
            <div className="space-y-4">
              <div className="rounded border border-[#E4E4E7] dark:border-[#202020] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <a
                    href={githubData.repository.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-base font-semibold text-[#38BDF8] inline-flex items-center gap-1 hover:underline"
                  >
                    {githubData.repository.fullName}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <p className="text-[#71717A] dark:text-[#929292] mt-1">{githubData.repository.description}</p>
                </div>
                <div className="font-mono text-[11px] flex gap-4 shrink-0 tabular-nums">
                  <span>Stars: {githubData.repository.stars.toLocaleString()}</span>
                  <span>Forks: {githubData.repository.forks.toLocaleString()}</span>
                  <span>{githubData.repository.license || 'No license'}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded border border-[#E4E4E7] dark:border-[#202020] p-3 space-y-2">
                  <h3 className="font-medium">Recent Releases ({githubData.releases.length})</h3>
                  {githubData.releases.map((rel) => (
                    <div key={rel.id} className="font-mono text-[11px] flex justify-between border-t border-[#E4E4E7] dark:border-[#202020] pt-1.5">
                      <a href={rel.htmlUrl} target="_blank" rel="noreferrer" className="text-[#38BDF8] hover:underline">
                        {rel.tagName}
                      </a>
                      <span className="text-[#71717A]">{rel.publishedAt.slice(0, 10)}</span>
                    </div>
                  ))}
                </div>
                <div className="rounded border border-[#E4E4E7] dark:border-[#202020] p-3 space-y-2">
                  <h3 className="font-medium">Recent Commits ({githubData.commits.length})</h3>
                  {githubData.commits.map((c) => (
                    <div key={c.sha} className="font-mono text-[11px] border-t border-[#E4E4E7] dark:border-[#202020] pt-1.5">
                      <a href={c.htmlUrl} target="_blank" rel="noreferrer" className="text-[#38BDF8] hover:underline mr-2">
                        {c.sha}
                      </a>
                      <span>{c.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-[#71717A]">
              <Wrench className="w-4 h-4 text-[#38BDF8]" />
              <span>Queries GitHub public REST API on demand without fabricated repositories or scores.</span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
