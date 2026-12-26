import { Play, Search } from 'lucide-react';
import type { DetectedSymbol } from '@/src/types/visual';

interface SymbolsTabProps {
  symbols: DetectedSymbol[];
  running: boolean;
  highlightedSymbolId: string | null;
  onDetectSymbols: () => void;
  onHighlightSymbol: (sym: DetectedSymbol) => void;
  onSearchSymbol: (query: string, mode: string) => void;
}

export function SymbolsTab({
  symbols,
  running,
  highlightedSymbolId,
  onDetectSymbols,
  onHighlightSymbol,
  onSearchSymbol,
}: SymbolsTabProps) {
  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">
            Symbol, Barcode &amp; Visual Mark Recognition
          </h3>
          <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
            Decodes QR/Barcodes (ZXing + jsQR), classifies Unicode symbols, and matches geometric shapes against a local reference library.
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={onDetectSymbols}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer disabled:opacity-60 whitespace-nowrap"
        >
          <Play className="w-3.5 h-3.5" />
          {running ? 'Scanning…' : 'Scan Symbols & Codes'}
        </button>
      </div>

      {symbols.length === 0 ? (
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">
          No symbols scanned yet or none detected. Run OCR first for Unicode glyph extraction, then click Scan Symbols &amp; Codes.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {symbols.map((sym) => (
            <article
              key={sym.id}
              onClick={() => onHighlightSymbol(sym)}
              className={`rounded-lg border p-4 space-y-3 transition-colors cursor-pointer ${
                highlightedSymbolId === sym.id
                  ? 'border-[#38BDF8] bg-[#38BDF8]/5'
                  : 'border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] hover:border-[#292929]'
              }`}
            >
              <div className="flex items-start gap-3">
                {sym.previewDataUrl ? (
                  <img
                    src={sym.previewDataUrl}
                    alt={sym.name}
                    className="w-14 h-14 object-contain rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#080808] shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] flex items-center justify-center font-mono text-lg shrink-0">
                    {sym.kind === 'unicode' ? sym.value : '◇'}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <p className="text-xs text-[#71717A] dark:text-[#929292]">
                    {sym.category} · {sym.confidence}% confidence
                  </p>
                  <h4 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5] truncate mt-0.5">
                    {sym.name}
                  </h4>
                  <p className="text-xs font-mono text-[#38BDF8] truncate mt-0.5">
                    {sym.unicode ? `${sym.unicode} · ` : ''}
                    {sym.value}
                  </p>
                </div>
              </div>

              <p className="text-xs text-[#71717A] dark:text-[#929292]">{sym.relatedInfo}</p>

              {sym.similarityMatches && sym.similarityMatches.length > 0 ? (
                <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#202020] space-y-1 text-xs">
                  <p className="text-[#71717A] dark:text-[#929292]">Local reference similarity:</p>
                  {sym.similarityMatches.map((m) => (
                    <div key={m.referenceName} className="flex justify-between font-mono">
                      <span className="truncate">{m.referenceName}</span>
                      <span className="tabular-nums text-[#38BDF8]">{m.score}%</span>
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#202020] flex items-center justify-between text-xs">
                <span className="font-mono text-[#71717A] dark:text-[#929292]">
                  {sym.bbox ? `(${sym.bbox.x0},${sym.bbox.y0})–(${sym.bbox.x1},${sym.bbox.y1})` : 'Text-derived'}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const q = sym.unicode ? `${sym.name} ${sym.unicode}` : sym.kind === 'geometric-mark' ? sym.name : sym.value;
                    onSearchSymbol(q, sym.unicode ? 'unicode' : 'exact');
                  }}
                  className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  Search symbol
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
