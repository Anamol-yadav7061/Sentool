import { useState } from 'react';
import { Play, Search, GitCompare, SlidersHorizontal, AlertTriangle, Copy, Check } from 'lucide-react';
import type {
  EnhancementOptions,
  EnhancementPreset,
  OcrComparisonEntry,
  OcrResult,
  OcrWord,
  PixelRegion,
} from '@/src/types/visual';

interface OcrTabProps {
  ocr: OcrResult | null;
  installedLanguages: string[];
  selectedRegion: PixelRegion | null;
  highlightedWordId: string | null;
  running: boolean;
  comparing: boolean;
  comparisons: OcrComparisonEntry[];
  onRunOcr: (params: {
    language: string;
    psm: number;
    preset: EnhancementPreset;
    options: Partial<EnhancementOptions>;
    useRegion: boolean;
  }) => void;
  onPreviewEnhance: (preset: EnhancementPreset, options: Partial<EnhancementOptions>) => void;
  onCompareVariants: (language: string, psm: number) => void;
  onHighlightWord: (word: OcrWord) => void;
  onSearchTextOnline: (query: string, mode?: string) => void;
}

const PRESETS: { id: EnhancementPreset; label: string }[] = [
  { id: 'original', label: 'Original' },
  { id: 'enhanced', label: 'Enhanced' },
  { id: 'grayscale', label: 'Grayscale' },
  { id: 'high-contrast', label: 'High-Contrast' },
  { id: 'low-light', label: 'Low-Light Boost' },
  { id: 'small-text', label: 'Small Text (2×)' },
  { id: 'custom', label: 'Custom' },
];

export function OcrTab({
  ocr,
  installedLanguages,
  selectedRegion,
  highlightedWordId,
  running,
  comparing,
  comparisons,
  onRunOcr,
  onPreviewEnhance,
  onCompareVariants,
  onHighlightWord,
  onSearchTextOnline,
}: OcrTabProps) {
  const [language, setLanguage] = useState(
    installedLanguages.includes('eng') && installedLanguages.includes('hin')
      ? 'eng+hin'
      : installedLanguages[0] || 'eng'
  );
  const [psm, setPsm] = useState(3);
  const [preset, setPreset] = useState<EnhancementPreset>('original');
  const [useRegion, setUseRegion] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [copied, setCopied] = useState(false);

  const [customOpts, setCustomOpts] = useState<Partial<EnhancementOptions>>({
    brightness: 1.0,
    contrast: 1.0,
    gamma: 1.0,
    sharpen: false,
    grayscale: false,
    adaptiveThreshold: false,
    denoise: false,
    upscale: 1,
    rotateDeg: 0,
    perspectiveSkewX: 0,
    perspectiveSkewY: 0,
  });

  const handleCopy = async () => {
    if (!ocr?.fullText) return;
    await navigator.clipboard.writeText(ocr.fullText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium">OCR Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-1.5 text-sm"
            >
              <option value="eng">English (eng)</option>
              {installedLanguages.includes('hin') ? <option value="hin">Hindi (hin)</option> : null}
              {installedLanguages.includes('eng') && installedLanguages.includes('hin') ? (
                <option value="eng+hin">Multilingual (eng + hin)</option>
              ) : null}
              {installedLanguages
                .filter((l) => l !== 'eng' && l !== 'hin')
                .map((l) => (
                  <option key={l} value={l}>
                    Installed pack ({l})
                  </option>
                ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium">Layout / Page Segmentation</label>
            <select
              value={psm}
              onChange={(e) => setPsm(Number(e.target.value))}
              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-1.5 text-sm"
            >
              <option value={3}>Auto / Multi-column (PSM 3)</option>
              <option value={6}>Single uniform block (PSM 6)</option>
              <option value={11}>Sparse text / signs / diagrams (PSM 11)</option>
              <option value={4}>Single column (PSM 4)</option>
              <option value={7}>Single text line (PSM 7)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium">Preprocessing Preset</label>
            <select
              value={preset}
              onChange={(e) => {
                const next = e.target.value as EnhancementPreset;
                setPreset(next);
                if (next === 'custom') setShowCustom(true);
                onPreviewEnhance(next, next === 'custom' ? customOpts : {});
              }}
              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-1.5 text-sm"
            >
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Low-visibility discovery custom controls */}
        <div>
          <button
            type="button"
            onClick={() => setShowCustom((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs text-[#38BDF8] hover:underline cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {showCustom ? 'Hide' : 'Show'} Low-Visibility Enhancement &amp; Deskew Controls
          </button>

          {showCustom ? (
            <div className="mt-3 pt-3 border-t border-[#E4E4E7] dark:border-[#202020] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <label className="space-y-1">
                  <span>Brightness ({customOpts.brightness})</span>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={customOpts.brightness ?? 1}
                    onChange={(e) => {
                      setPreset('custom');
                      setCustomOpts({ ...customOpts, brightness: Number(e.target.value) });
                    }}
                    className="w-full accent-[#38BDF8]"
                  />
                </label>
                <label className="space-y-1">
                  <span>Contrast ({customOpts.contrast})</span>
                  <input
                    type="range"
                    min={0.5}
                    max={2.5}
                    step={0.05}
                    value={customOpts.contrast ?? 1}
                    onChange={(e) => {
                      setPreset('custom');
                      setCustomOpts({ ...customOpts, contrast: Number(e.target.value) });
                    }}
                    className="w-full accent-[#38BDF8]"
                  />
                </label>
                <label className="space-y-1">
                  <span>Gamma ({customOpts.gamma})</span>
                  <input
                    type="range"
                    min={1.0}
                    max={3.0}
                    step={0.1}
                    value={customOpts.gamma ?? 1}
                    onChange={(e) => {
                      setPreset('custom');
                      setCustomOpts({ ...customOpts, gamma: Number(e.target.value) });
                    }}
                    className="w-full accent-[#38BDF8]"
                  />
                </label>
                <label className="space-y-1">
                  <span>Deskew / Rotate ({customOpts.rotateDeg}°)</span>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={customOpts.rotateDeg ?? 0}
                    onChange={(e) => {
                      setPreset('custom');
                      setCustomOpts({ ...customOpts, rotateDeg: Number(e.target.value) });
                    }}
                    className="w-full accent-[#38BDF8]"
                  />
                </label>
                <label className="space-y-1">
                  <span>Perspective Skew X ({customOpts.perspectiveSkewX})</span>
                  <input
                    type="range"
                    min={-0.2}
                    max={0.2}
                    step={0.02}
                    value={customOpts.perspectiveSkewX ?? 0}
                    onChange={(e) => {
                      setPreset('custom');
                      setCustomOpts({ ...customOpts, perspectiveSkewX: Number(e.target.value) });
                    }}
                    className="w-full accent-[#38BDF8]"
                  />
                </label>
                <label className="space-y-1">
                  <span>Upscale Factor</span>
                  <select
                    value={customOpts.upscale ?? 1}
                    onChange={(e) => {
                      setPreset('custom');
                      setCustomOpts({ ...customOpts, upscale: Number(e.target.value) });
                    }}
                    className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-2 py-1"
                  >
                    <option value={1}>1× (Native)</option>
                    <option value={2}>2× Lanczos</option>
                    <option value={3}>3× Lanczos</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                {(
                  [
                    ['grayscale', 'Grayscale'],
                    ['sharpen', 'Sharpen'],
                    ['adaptiveThreshold', 'Adaptive Threshold'],
                    ['denoise', 'Noise Reduction'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(customOpts[key])}
                      onChange={(e) => {
                        setPreset('custom');
                        setCustomOpts({ ...customOpts, [key]: e.target.checked });
                      }}
                    />
                    <span>{label}</span>
                  </label>
                ))}
                <button
                  type="button"
                  onClick={() => onPreviewEnhance('custom', customOpts)}
                  className="px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer"
                >
                  Preview Enhancement
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E4E4E7] dark:border-[#202020]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={running}
              onClick={() =>
                onRunOcr({
                  language,
                  psm,
                  preset,
                  options: preset === 'custom' ? customOpts : {},
                  useRegion: useRegion && Boolean(selectedRegion),
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? 'Running OCR…' : useRegion && selectedRegion ? 'Run OCR on Region' : 'Run OCR'}
            </button>

            <button
              type="button"
              disabled={comparing || running}
              onClick={() => onCompareVariants(language, psm)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <GitCompare className="w-3.5 h-3.5" />
              {comparing ? 'Comparing 4 presets…' : 'Compare Presets'}
            </button>
          </div>

          {selectedRegion ? (
            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={useRegion}
                onChange={(e) => setUseRegion(e.target.checked)}
              />
              <span>
                Restrict to selected region ({selectedRegion.width}×{selectedRegion.height})
              </span>
            </label>
          ) : null}
        </div>
      </div>

      {/* Multi-variant comparison table */}
      {comparisons.length > 0 ? (
        <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-x-auto">
          <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
            <h3 className="text-sm font-medium">Preprocessing Comparison</h3>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
              <tr>
                <th className="py-2 px-4 font-medium">Variant</th>
                <th className="py-2 px-4 font-medium text-right">Confidence</th>
                <th className="py-2 px-4 font-medium text-right">Words</th>
                <th className="py-2 px-4 font-medium text-right">Uncertain</th>
                <th className="py-2 px-4 font-medium">Extracted Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
              {comparisons.map((c) => (
                <tr key={c.variant}>
                  <td className="py-2.5 px-4 font-medium whitespace-nowrap">{c.label}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right">{c.meanConfidence}%</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right">{c.wordCount}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-[#EAB308]">
                    {c.uncertainWordCount}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[#71717A] dark:text-[#929292] max-w-md truncate">
                    {c.fullText || '(empty)'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {/* OCR Result */}
      {!ocr ? (
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">
          Run local OCR above to extract text, bounding boxes, entities, and searchable keywords.
        </div>
      ) : (
        <div className="space-y-6">
          {/* Uncertainty notice */}
          <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5 flex items-start gap-2.5 text-xs text-[#71717A] dark:text-[#929292]">
            <AlertTriangle className="w-4 h-4 text-[#EAB308] shrink-0 mt-0.5" />
            <span>{ocr.limitationNotice}</span>
          </div>

          {/* Full extracted text + Search This Text Online */}
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                {ocr.engine} · {ocr.language} · {ocr.meanConfidence}% confidence · {ocr.wordCount} words (
                {ocr.uncertainWordCount} uncertain) · {ocr.processingMs}ms
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#22C55E]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy text'}
                </button>
                {ocr.fullText ? (
                  <button
                    type="button"
                    onClick={() => onSearchTextOnline(ocr.fullText.slice(0, 120), 'exact')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Search className="w-3.5 h-3.5" />
                    Search This Text Online
                  </button>
                ) : null}
              </div>
            </div>

            <pre className="text-xs font-mono whitespace-pre-wrap bg-[#F4F4F5] dark:bg-[#0D0D0D] border border-[#E4E4E7] dark:border-[#202020] rounded-md p-3.5 max-h-60 overflow-y-auto">
              {ocr.fullText || '(No readable text detected in this pass.)'}
            </pre>
          </section>

          {/* Clickable Words table (click word -> highlight on image or search online) */}
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020] flex items-center justify-between">
              <h3 className="text-sm font-medium">Detected Words ({ocr.words.length})</h3>
              <span className="text-xs text-[#71717A] dark:text-[#929292]">
                Click a word to highlight its box on the image
              </span>
            </div>
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292] sticky top-0 bg-[#FFFFFF] dark:bg-[#121212]">
                  <tr>
                    <th className="py-2 px-4 font-medium">Text</th>
                    <th className="py-2 px-4 font-medium">Status</th>
                    <th className="py-2 px-4 font-medium text-right">Confidence</th>
                    <th className="py-2 px-4 font-medium">Bounding Box</th>
                    <th className="py-2 px-4 font-medium text-right">Search</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                  {ocr.words.map((w) => (
                    <tr
                      key={w.id}
                      onClick={() => onHighlightWord(w)}
                      className={`cursor-pointer transition-colors ${
                        highlightedWordId === w.id
                          ? 'bg-[#38BDF8]/15'
                          : 'hover:bg-[#F4F4F5] dark:hover:bg-[#171717]'
                      }`}
                    >
                      <td className="py-2 px-4 font-mono font-medium">{w.text}</td>
                      <td className={`py-2 px-4 ${w.uncertain ? 'text-[#EAB308]' : 'text-[#22C55E]'}`}>
                        {w.uncertain ? 'Uncertain' : 'Detected'}
                      </td>
                      <td className="py-2 px-4 font-mono tabular-nums text-right">{w.confidence}%</td>
                      <td className="py-2 px-4 font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                        ({w.bbox.x0}, {w.bbox.y0})–({w.bbox.x1}, {w.bbox.y1})
                      </td>
                      <td className="py-2 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSearchTextOnline(w.text, 'exact');
                          }}
                          className="text-[#38BDF8] hover:underline cursor-pointer"
                        >
                          Search
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Extracted structured entities */}
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
            <h3 className="text-sm font-medium">Extracted Structured Entities</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {(
                [
                  ['URLs', ocr.entities.urls, 'site'],
                  ['Email Addresses', ocr.entities.emails, 'exact'],
                  ['Phone Numbers', ocr.entities.phones, 'exact'],
                  ['Dates', ocr.entities.dates, 'exact'],
                  ['Identifiers / Hashes', ocr.entities.identifiers, 'exact'],
                  ['Numbers', ocr.entities.numbers, 'keywords'],
                ] as const
              ).map(([label, list, searchMode]) => (
                <div key={label} className="p-3 rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/40 dark:bg-[#0D0D0D]">
                  <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">
                    {label} ({list.length})
                  </p>
                  {list.length === 0 ? (
                    <p className="text-[#71717A] dark:text-[#929292] mt-1">None detected</p>
                  ) : (
                    <div className="mt-1.5 space-y-1">
                      {list.slice(0, 8).map((val) => (
                        <div key={val} className="flex items-center justify-between gap-2 font-mono">
                          <span className="truncate">{val}</span>
                          <button
                            type="button"
                            onClick={() => onSearchTextOnline(val, searchMode)}
                            className="text-[#38BDF8] hover:underline shrink-0 cursor-pointer"
                          >
                            Search
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
