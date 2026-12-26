import { useState } from 'react';
import { Eye, AlertTriangle } from 'lucide-react';
import type { ImageMetadataResult } from '@/src/types/visual';
import { formatBytes } from '../../format';

interface MetadataTabProps {
  metadata: ImageMetadataResult | null;
  revealedGps: { latitude: number | null; longitude: number | null; altitude: number | null } | null;
  onRevealGps: () => void;
}

export function MetadataTab({ metadata, revealedGps, onRevealGps }: MetadataTabProps) {
  const [filter, setFilter] = useState<'all' | 'present' | 'missing' | 'invalid'>('all');

  if (!metadata) {
    return (
      <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">
        No metadata parsed for this image.
      </div>
    );
  }

  const filteredFields = metadata.fields.filter((f) => filter === 'all' || f.status === filter);

  return (
    <div className="space-y-6">
      {/* Warnings & Inconsistencies */}
      {(metadata.inconsistencies.length > 0 || metadata.warnings.length > 0) && (
        <section className="rounded-lg border border-[#EAB308]/40 bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2 text-xs">
          <p className="font-medium text-[#EAB308] flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" />
            Metadata Warnings &amp; Inconsistencies
          </p>
          <ul className="space-y-1 text-[#71717A] dark:text-[#929292] list-disc pl-5">
            {metadata.inconsistencies.map((item) => (
              <li key={item} className="text-[#EF4444]">
                {item}
              </li>
            ))}
            {metadata.warnings.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      )}

      {/* GPS Privacy Guard */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">GPS Location Privacy</p>
          <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
            {!metadata.gps.present
              ? 'No GPS coordinates present in this image.'
              : revealedGps && revealedGps.latitude !== null
                ? `Latitude ${revealedGps.latitude.toFixed(6)}, Longitude ${revealedGps.longitude?.toFixed(6)}${
                    revealedGps.altitude !== null ? `, Altitude ${revealedGps.altitude}m` : ''
                  }`
                : 'GPS coordinates are present and masked by default to protect privacy.'}
          </p>
        </div>
        {metadata.gps.present && (!revealedGps || revealedGps.latitude === null) ? (
          <button
            type="button"
            onClick={onRevealGps}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#EAB308]/50 text-[#EAB308] text-xs font-medium hover:bg-[#EAB308]/10 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            Reveal GPS Coordinates
          </button>
        ) : null}
      </section>

      {/* Basic Image Properties */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
        <h3 className="text-sm font-medium">Basic Properties</h3>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">File Size</dt>
            <dd className="font-mono tabular-nums mt-0.5">{formatBytes(metadata.basic.fileSizeBytes)}</dd>
          </div>
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">Aspect Ratio</dt>
            <dd className="font-mono tabular-nums mt-0.5">{metadata.basic.aspectRatio}</dd>
          </div>
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">Color / Channels</dt>
            <dd className="font-mono mt-0.5">
              {metadata.basic.colorMode} ({metadata.basic.channels} ch)
            </dd>
          </div>
          <div>
            <dt className="text-[#71717A] dark:text-[#929292]">Bit Depth / Compression</dt>
            <dd className="font-mono mt-0.5">
              {metadata.basic.bitDepth ? `${metadata.basic.bitDepth}-bit` : '—'} ·{' '}
              {metadata.basic.compression || metadata.basic.detectedFormat}
            </dd>
          </div>
        </dl>
      </section>

      {/* Field completeness table */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020] flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium">EXIF / ICC / Header Audit</h3>
          <div className="inline-flex items-center p-0.5 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs">
            {(['all', 'present', 'missing', 'invalid'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-2.5 py-1 rounded capitalize cursor-pointer ${
                  filter === f
                    ? 'bg-[#E4E4E7] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5] font-medium'
                    : 'text-[#71717A] dark:text-[#929292]'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
            <tr>
              <th className="py-2 px-4 font-medium">Field</th>
              <th className="py-2 px-4 font-medium">Group</th>
              <th className="py-2 px-4 font-medium">Value</th>
              <th className="py-2 px-4 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
            {filteredFields.map((f) => {
              const displayVal =
                f.key === 'gps' && revealedGps && revealedGps.latitude !== null
                  ? `${revealedGps.latitude.toFixed(6)}, ${revealedGps.longitude?.toFixed(6)}`
                  : f.value || '—';
              return (
                <tr key={f.key}>
                  <td className="py-2 px-4 font-medium">{f.label}</td>
                  <td className="py-2 px-4 uppercase font-mono text-[#71717A] dark:text-[#929292]">{f.group}</td>
                  <td className="py-2 px-4 font-mono">{displayVal}</td>
                  <td
                    className={`py-2 px-4 capitalize ${
                      f.status === 'present'
                        ? 'text-[#22C55E]'
                        : f.status === 'invalid'
                          ? 'text-[#EF4444]'
                          : 'text-[#71717A] dark:text-[#929292]'
                    }`}
                  >
                    {f.status}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* IPTC, XMP, and Embedded Thumbnail */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2">
          <h3 className="text-sm font-medium">IPTC &amp; XMP Segments</h3>
          {Object.keys(metadata.iptc).length === 0 && Object.keys(metadata.xmp).length === 0 ? (
            <p className="text-xs text-[#71717A] dark:text-[#929292]">No IPTC or XMP tags found.</p>
          ) : (
            <pre className="text-xs font-mono bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 rounded border border-[#E4E4E7] dark:border-[#202020] max-h-48 overflow-auto">
              {JSON.stringify({ iptc: metadata.iptc, xmp: metadata.xmp }, null, 2)}
            </pre>
          )}
        </section>

        <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2">
          <h3 className="text-sm font-medium">Embedded EXIF Thumbnail</h3>
          {metadata.embeddedThumbnail.present && metadata.embeddedThumbnail.dataUrl ? (
            <div className="flex items-center gap-4">
              <img
                src={metadata.embeddedThumbnail.dataUrl}
                alt="Embedded EXIF thumbnail"
                className="w-24 h-24 object-contain rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#080808]"
              />
              <p className="text-xs font-mono text-[#71717A] dark:text-[#929292]">
                {metadata.embeddedThumbnail.width} × {metadata.embeddedThumbnail.height} px
              </p>
            </div>
          ) : (
            <p className="text-xs text-[#71717A] dark:text-[#929292]">No embedded EXIF thumbnail present.</p>
          )}
        </section>
      </div>
    </div>
  );
}
