import { useState } from 'react';
import { Download, FilePlus2 } from 'lucide-react';
import type { VisualImageRecord } from '@/src/types/visual';
import { resolveApiUrl } from '@/src/core/apiConfig';

interface VisualReportsTabProps {
  image: VisualImageRecord;
  onSaveToReportCenter: (includeGps: boolean) => void;
}

export function VisualReportsTab({ image, onSaveToReportCenter }: VisualReportsTabProps) {
  const [includeGps, setIncludeGps] = useState(false);

  const exportUrl = (fmt: 'html' | 'pdf' | 'json' | 'txt') =>
    resolveApiUrl(`/api/visual/images/${encodeURIComponent(image.id)}/export?format=${fmt}&includeGps=${includeGps ? 'true' : 'false'}`);

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">
              Export Visual Intelligence Report
            </h3>
            <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
              Includes file information, preview, OCR words/bounding boxes, detected symbols, metadata audit, hashes, and explicit analytical limitations.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSaveToReportCenter(includeGps)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            Save to Report Center
          </button>
        </div>

        {image.metadata?.gps.present ? (
          <label className="inline-flex items-center gap-2 text-xs text-[#EAB308] cursor-pointer">
            <input
              type="checkbox"
              checked={includeGps}
              onChange={(e) => setIncludeGps(e.target.checked)}
            />
            <span>Include unmasked GPS coordinates in exported report</span>
          </label>
        ) : null}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          {(
            [
              ['html', 'Export HTML', 'Formatted self-contained web report'],
              ['pdf', 'Export PDF', 'Printable A4 forensic dossier'],
              ['json', 'Export JSON', 'Machine-readable full payload'],
              ['txt', 'Export TXT', 'Plain-text summary & logs'],
            ] as const
          ).map(([fmt, label, desc]) => (
            <a
              key={fmt}
              href={exportUrl(fmt)}
              className="flex flex-col gap-1 p-3.5 rounded-lg border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] transition-colors"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
                {label}
              </span>
              <span className="text-[11px] text-[#71717A] dark:text-[#929292]">{desc}</span>
            </a>
          ))}
        </div>
      </div>

      {/* Report summary preview */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3 text-xs">
        <h3 className="text-sm font-medium">Report Payload Preview</h3>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono">
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">Asset</dt>
            <dd className="mt-0.5">{image.fileName} ({image.width}×{image.height})</dd>
          </div>
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">SHA-256</dt>
            <dd className="mt-0.5 truncate">{image.sha256}</dd>
          </div>
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">OCR Status</dt>
            <dd className="mt-0.5">
              {image.lastOcr ? `${image.lastOcr.wordCount} words (${image.lastOcr.meanConfidence}%)` : 'Not executed'}
            </dd>
          </div>
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">Symbols &amp; Codes</dt>
            <dd className="mt-0.5">{image.lastSymbols.length} items</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
