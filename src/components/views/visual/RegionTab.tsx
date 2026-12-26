import { useState } from 'react';
import { Crop, Download, Search, Play } from 'lucide-react';
import type { PixelRegion, RegionAnalysisResult } from '@/src/types/visual';

interface RegionTabProps {
  selectedRegion: PixelRegion | null;
  installedLanguages: string[];
  onAnalyzeRegion: (region: PixelRegion, language: string) => Promise<RegionAnalysisResult | null>;
  onSearchText: (query: string) => void;
}

export function RegionTab({
  selectedRegion,
  installedLanguages,
  onAnalyzeRegion,
  onSearchText,
}: RegionTabProps) {
  const [language, setLanguage] = useState(
    installedLanguages.includes('eng') && installedLanguages.includes('hin') ? 'eng+hin' : 'eng'
  );
  const [running, setRunning] = useState(false);
  const [current, setCurrent] = useState<RegionAnalysisResult | null>(null);
  const [savedCompare, setSavedCompare] = useState<RegionAnalysisResult[]>([]);

  const handleAnalyze = async () => {
    if (!selectedRegion) return;
    setRunning(true);
    try {
      const res = await onAnalyzeRegion(selectedRegion, language);
      if (res) {
        setCurrent(res);
        setSavedCompare((prev) => [res, ...prev].slice(0, 4));
      }
    } finally {
      setRunning(false);
    }
  };

  if (!selectedRegion && !current) {
    return (
      <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-10 text-center space-y-2">
        <Crop className="w-6 h-6 text-[#38BDF8] mx-auto" />
        <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">No Region Selected</p>
        <p className="text-xs text-[#71717A] dark:text-[#929292]">
          Click and drag directly on the image preview above to draw a selection box, then analyze its crop, colors, OCR text, and symbols.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {selectedRegion ? (
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-mono tabular-nums">
            Selected Region: <span className="text-[#38BDF8]">({selectedRegion.x}, {selectedRegion.y})</span> ·{' '}
            {selectedRegion.width} × {selectedRegion.height} px
          </div>
          <div className="flex items-center gap-2">
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-2.5 py-1.5 text-xs"
            >
              <option value="eng">English (eng)</option>
              {installedLanguages.includes('hin') ? <option value="hin">Hindi (hin)</option> : null}
              {installedLanguages.includes('eng') && installedLanguages.includes('hin') ? (
                <option value="eng+hin">eng + hin</option>
              ) : null}
            </select>
            <button
              type="button"
              disabled={running}
              onClick={() => void handleAnalyze()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? 'Analyzing Region…' : 'Analyze Region'}
            </button>
          </div>
        </div>
      ) : null}

      {current ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Crop + Dominant Colors */}
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">Region Crop &amp; Color Profile</h3>
              <a
                href={current.cropDataUrl}
                download={`region-${current.region.width}x${current.region.height}.png`}
                className="inline-flex items-center gap-1 text-xs text-[#38BDF8] hover:underline"
              >
                <Download className="w-3.5 h-3.5" />
                Download Crop
              </a>
            </div>
            <img
              src={current.cropDataUrl}
              alt="Cropped region"
              className="max-h-56 w-auto mx-auto rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#080808]"
            />
            <p className="text-xs font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
              Bounds: ({current.region.x}, {current.region.y}) {current.region.width}×{current.region.height}px · Mean luminance: {current.meanLuminance}
            </p>
            <div className="space-y-1.5">
              <p className="text-xs font-medium">Dominant Colors</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {current.dominantColors.map((c) => (
                  <div
                    key={c.hex}
                    className="flex items-center gap-2 p-2 rounded border border-[#E4E4E7] dark:border-[#202020] text-xs font-mono"
                  >
                    <span
                      className="w-4 h-4 rounded border border-white/20 shrink-0"
                      style={{ backgroundColor: c.hex }}
                    />
                    <div className="min-w-0">
                      <p className="truncate">{c.hex}</p>
                      <p className="text-[11px] text-[#71717A] dark:text-[#929292] tabular-nums">{c.percentage}%</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Region OCR & Symbols */}
          <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">Region OCR &amp; Symbols</h3>
              {current.ocr?.fullText ? (
                <button
                  type="button"
                  onClick={() => onSearchText(current.ocr!.fullText.slice(0, 120))}
                  className="inline-flex items-center gap-1 text-xs text-[#38BDF8] hover:underline cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  Search Text
                </button>
              ) : null}
            </div>

            {current.ocr ? (
              <div className="space-y-2">
                <p className="text-xs font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                  {current.ocr.wordCount} words · {current.ocr.meanConfidence}% confidence
                </p>
                <pre className="text-xs font-mono whitespace-pre-wrap bg-[#F4F4F5] dark:bg-[#0D0D0D] border border-[#E4E4E7] dark:border-[#202020] rounded p-3 max-h-40 overflow-y-auto">
                  {current.ocr.fullText || '(No text found in selected region)'}
                </pre>
              </div>
            ) : null}

            <div className="space-y-2 pt-2 border-t border-[#E4E4E7] dark:border-[#202020]">
              <p className="text-xs font-medium">Symbols in Region ({current.symbols.length})</p>
              {current.symbols.length === 0 ? (
                <p className="text-xs text-[#71717A] dark:text-[#929292]">No barcodes or distinct symbols detected inside this crop.</p>
              ) : (
                <ul className="space-y-1 text-xs font-mono">
                  {current.symbols.map((s) => (
                    <li key={s.id}>
                      {s.name}: {s.value} ({s.confidence}%)
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      ) : null}

      {/* Compare analyzed regions */}
      {savedCompare.length > 1 ? (
        <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-x-auto">
          <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
            <h3 className="text-sm font-medium">Analyzed Region Comparison</h3>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
              <tr>
                <th className="py-2 px-4 font-medium">Coordinates</th>
                <th className="py-2 px-4 font-medium text-right">Luminance</th>
                <th className="py-2 px-4 font-medium">Top Color</th>
                <th className="py-2 px-4 font-medium">OCR Snippet</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
              {savedCompare.map((item, idx) => (
                <tr key={idx}>
                  <td className="py-2 px-4 font-mono tabular-nums whitespace-nowrap">
                    ({item.region.x},{item.region.y}) {item.region.width}×{item.region.height}
                  </td>
                  <td className="py-2 px-4 font-mono tabular-nums text-right">{item.meanLuminance}</td>
                  <td className="py-2 px-4 font-mono">{item.dominantColors[0]?.hex || '—'}</td>
                  <td className="py-2 px-4 font-mono truncate max-w-sm">
                    {item.ocr?.fullText || '(no text)'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </div>
  );
}
