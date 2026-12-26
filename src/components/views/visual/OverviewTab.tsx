import type { VisualImageRecord } from '@/src/types/visual';
import { formatBytes, formatTimestamp } from '../../format';

interface OverviewTabProps {
  image: VisualImageRecord;
  history: {
    analyses: Array<{ id: string; analysis_type: string; variant: string; summary: string; created_at: string }>;
    regions: Array<{ id: string; x: number; y: number; width: number; height: number; label: string; createdAt: string }>;
  };
  installedLanguages: string[];
  onRunQuickOcr: () => void;
  onRunSymbols: () => void;
}

export function OverviewTab({
  image,
  history,
  installedLanguages,
  onRunQuickOcr,
  onRunSymbols,
}: OverviewTabProps) {
  return (
    <div className="space-y-6">
      {/* Quick metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
          <p className="text-xs text-[#71717A] dark:text-[#929292]">Dimensions</p>
          <p className="mt-1.5 text-lg font-semibold font-mono tabular-nums">
            {image.width} × {image.height}
          </p>
          <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
            {image.metadata?.basic.detectedFormat.toUpperCase() || image.extension.toUpperCase()} · {formatBytes(image.sizeBytes)}
          </p>
        </div>

        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
          <p className="text-xs text-[#71717A] dark:text-[#929292]">OCR Extraction</p>
          <p className="mt-1.5 text-lg font-semibold font-mono tabular-nums">
            {image.lastOcr ? `${image.lastOcr.wordCount} words` : 'Not run'}
          </p>
          <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
            {image.lastOcr ? `${image.lastOcr.meanConfidence}% confidence` : 'Click Run OCR below'}
          </p>
        </div>

        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
          <p className="text-xs text-[#71717A] dark:text-[#929292]">Symbols &amp; Codes</p>
          <p className="mt-1.5 text-lg font-semibold font-mono tabular-nums">
            {image.lastSymbols.length}
          </p>
          <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
            QR, Barcodes, Unicode &amp; Marks
          </p>
        </div>

        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
          <p className="text-xs text-[#71717A] dark:text-[#929292]">Local OCR Packs</p>
          <p className="mt-1.5 text-lg font-semibold font-mono">
            {installedLanguages.join(' + ') || 'eng'}
          </p>
          <p className="text-xs text-[#22C55E] mt-0.5">Offline ready</p>
        </div>
      </div>

      {/* Quick local pipeline actions */}
      <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Local Analysis Pipeline</p>
          <p className="text-xs text-[#71717A] dark:text-[#929292]">
            All processing runs locally inside SENTOOL. Original image bytes are preserved unmodified.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRunQuickOcr}
            className="px-3.5 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap"
          >
            Run Local OCR
          </button>
          <button
            type="button"
            onClick={onRunSymbols}
            className="px-3.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer whitespace-nowrap"
          >
            Detect Symbols &amp; Barcodes
          </button>
        </div>
      </div>

      {/* Analysis history */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020] flex items-center justify-between">
          <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Analysis History</h3>
          <span className="text-xs font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
            {history.analyses.length} runs
          </span>
        </div>
        {history.analyses.length === 0 ? (
          <div className="p-6 text-xs text-[#71717A] dark:text-[#929292]">
            No OCR or symbol runs recorded for this image yet.
          </div>
        ) : (
          <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
            {history.analyses.map((a) => (
              <div key={a.id} className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs">
                <div className="min-w-0">
                  <span className="font-mono text-[#38BDF8] uppercase">{a.analysis_type}</span>
                  {' · '}
                  <span className="text-[#71717A] dark:text-[#929292]">{a.variant}</span>
                  <p className="text-[#18181B] dark:text-[#F5F5F5] mt-0.5 truncate">{a.summary}</p>
                </div>
                <span className="font-mono tabular-nums text-[#71717A] dark:text-[#929292] shrink-0">
                  {formatTimestamp(a.created_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
