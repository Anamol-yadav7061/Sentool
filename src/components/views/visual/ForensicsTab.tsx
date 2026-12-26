import { useState } from 'react';
import { Copy, Check, AlertTriangle, GitCompare } from 'lucide-react';
import type { ImageForensicsResult, VisualImageRecord } from '@/src/types/visual';

interface ForensicsTabProps {
  image: VisualImageRecord;
  allImages: VisualImageRecord[];
  onGenerateDiff: (compareImageId?: string) => Promise<{
    dataUrl: string;
    meanDifference: number;
    changedPixelPct: number;
    targetLabel: string;
  } | null>;
}

export function ForensicsTab({ image, allImages, onGenerateDiff }: ForensicsTabProps) {
  const forensics: ImageForensicsResult | null = image.forensics;
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [compareId, setCompareId] = useState<string>('');
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffResult, setDiffResult] = useState<{
    dataUrl: string;
    meanDifference: number;
    changedPixelPct: number;
    targetLabel: string;
  } | null>(null);

  const copyHash = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleDiff = async () => {
    setDiffLoading(true);
    try {
      const res = await onGenerateDiff(compareId || undefined);
      if (res) setDiffResult(res);
    } finally {
      setDiffLoading(false);
    }
  };

  if (!forensics) {
    return (
      <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">
        Forensics metrics not available for this asset.
      </div>
    );
  }

  const otherChoices = allImages.filter((i) => i.id !== image.id);

  return (
    <div className="space-y-6">
      {/* Honest Disclaimer */}
      <div className="rounded-lg border border-[#EAB308]/40 bg-[#FFFFFF] dark:bg-[#121212] p-4 flex items-start gap-2.5 text-xs text-[#71717A] dark:text-[#929292]">
        <AlertTriangle className="w-4 h-4 text-[#EAB308] shrink-0 mt-0.5" />
        <span>{forensics.disclaimer}</span>
      </div>

      {/* Hashes & Format Integrity */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
        <h3 className="text-sm font-medium">Cryptographic &amp; Perceptual Hashes</h3>
        <div className="space-y-2 text-xs font-mono">
          {(
            [
              ['SHA-256', forensics.sha256],
              ['SHA-512', forensics.sha512],
              ['dHash (64-bit)', forensics.dhash],
              ['pHash (DCT 64-bit)', forensics.phash],
              ['Magic Header Bytes', forensics.magicBytesHex],
            ] as const
          ).map(([label, val]) => (
            <div
              key={label}
              className="flex items-center justify-between gap-3 p-2 rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/40 dark:bg-[#0D0D0D]"
            >
              <span className="text-[#71717A] dark:text-[#929292] shrink-0 w-36">{label}</span>
              <span className="truncate flex-1">{val}</span>
              <button
                type="button"
                onClick={() => void copyHash(label, val)}
                className="text-[#71717A] dark:text-[#929292] hover:text-[#38BDF8] cursor-pointer shrink-0"
                aria-label={`Copy ${label}`}
              >
                {copiedKey === label ? <Check className="w-3.5 h-3.5 text-[#22C55E]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
          <div className="p-2.5 rounded border border-[#E4E4E7] dark:border-[#202020]">
            <p className="text-[#71717A] dark:text-[#929292]">Format Verification</p>
            <p className={`font-medium mt-0.5 ${forensics.expectedExtensionMatch ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
              {forensics.detectedFormat.toUpperCase()} ({forensics.expectedExtensionMatch ? 'Extension matches' : 'Extension mismatch'})
            </p>
          </div>
          <div className="p-2.5 rounded border border-[#E4E4E7] dark:border-[#202020]">
            <p className="text-[#71717A] dark:text-[#929292]">Bytes / Pixel</p>
            <p className="font-mono tabular-nums mt-0.5">{forensics.compressionIndicators.bytesPerPixel} B/px</p>
          </div>
          <div className="p-2.5 rounded border border-[#E4E4E7] dark:border-[#202020]">
            <p className="text-[#71717A] dark:text-[#929292]">Embedded Thumbnail Match</p>
            <p className="font-mono tabular-nums mt-0.5">
              {forensics.thumbnailComparison.hasEmbeddedThumbnail
                ? `${forensics.thumbnailComparison.similarityPct}% dHash match`
                : 'No embedded thumbnail'}
            </p>
          </div>
        </div>
      </section>

      {/* Consistency checks */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
          <h3 className="text-sm font-medium">Integrity &amp; Consistency Checks</h3>
        </div>
        <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
          {forensics.metadataConsistencyChecks.map((c, idx) => (
            <div key={idx} className="px-4 py-3 flex items-start justify-between gap-4 text-xs">
              <div>
                <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">{c.check}</p>
                <p className="text-[#71717A] dark:text-[#929292] mt-0.5">{c.detail}</p>
              </div>
              <span
                className={`capitalize shrink-0 font-medium ${
                  c.status === 'pass'
                    ? 'text-[#22C55E]'
                    : c.status === 'warning'
                      ? 'text-[#EAB308]'
                      : 'text-[#38BDF8]'
                }`}
              >
                {c.status}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Experimental ELA + Visual Difference Map */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
          <h3 className="text-sm font-medium">Error Level Analysis (Experimental)</h3>
          {forensics.ela ? (
            <>
              <img
                src={forensics.ela.dataUrl}
                alt="Error Level Analysis residual map"
                className="w-full max-h-64 object-contain rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#080808]"
              />
              <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                <div>
                  <span className="text-[#71717A] dark:text-[#929292] block">Mean Residual</span>
                  {forensics.ela.meanResidual}
                </div>
                <div>
                  <span className="text-[#71717A] dark:text-[#929292] block">Max Residual</span>
                  {forensics.ela.maxResidual}
                </div>
                <div>
                  <span className="text-[#71717A] dark:text-[#929292] block">High Variance</span>
                  {forensics.ela.highVariancePct}%
                </div>
              </div>
              <p className="text-xs text-[#71717A] dark:text-[#929292]">{forensics.ela.disclaimer}</p>
            </>
          ) : (
            <p className="text-xs text-[#71717A] dark:text-[#929292]">ELA map could not be computed for this file.</p>
          )}
        </section>

        <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
          <h3 className="text-sm font-medium">Visual Difference Map</h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={compareId}
              onChange={(e) => setCompareId(e.target.value)}
              className="flex-1 min-w-0 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-2.5 py-1.5 text-xs"
            >
              <option value="">Compare vs Enhanced Version</option>
              {otherChoices.map((o) => (
                <option key={o.id} value={o.id}>
                  Compare vs {o.fileName} ({o.width}×{o.height})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={diffLoading}
              onClick={() => void handleDiff()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <GitCompare className="w-3.5 h-3.5" />
              {diffLoading ? 'Computing…' : 'Compute Diff'}
            </button>
          </div>

          {diffResult ? (
            <div className="space-y-2">
              <img
                src={diffResult.dataUrl}
                alt="Visual pixel difference map"
                className="w-full max-h-56 object-contain rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#080808]"
              />
              <p className="text-xs font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                Target: {diffResult.targetLabel} · Mean delta: {diffResult.meanDifference} · Changed pixels:{' '}
                {diffResult.changedPixelPct}%
              </p>
            </div>
          ) : (
            <p className="text-xs text-[#71717A] dark:text-[#929292]">
              Select another uploaded image or the enhanced preset and click Compute Diff to visualize pixel-level deltas.
            </p>
          )}
        </section>
      </div>

      {/* Duplicate & Similarity Detection */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
          <h3 className="text-sm font-medium">Workspace Perceptual Similarity &amp; Duplicate Detection</h3>
        </div>
        {forensics.similarImages.length === 0 ? (
          <div className="p-5 text-xs text-[#71717A] dark:text-[#929292]">
            No visually similar or duplicate assets found among uploaded Visual Intelligence images.
          </div>
        ) : (
          <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
            {forensics.similarImages.map((sim) => (
              <div key={sim.imageId} className="px-4 py-2.5 flex items-center justify-between text-xs">
                <span className="font-medium">{sim.fileName}</span>
                <span className="font-mono tabular-nums">
                  {sim.similarityPct}% similar (dHash distance {sim.hammingDistance})
                  {sim.isDuplicate ? ' · Probable duplicate' : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
