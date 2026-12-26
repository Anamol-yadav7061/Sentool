import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSearch,
  Upload,
  ShieldCheck,
  Download,
  Trash2,
  FolderLock,
  Copy,
  Check,
  GitCompare,
  Archive,
  FileText,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import { sentoolApi } from '@/src/services/api';
import { downloadAuthenticated } from '@/src/services/authToken';
import type { ForensicRecord, VaultFile } from '@/src/types/sentool';
import type { EvidenceVerifyResponse } from '@/src/types/mediaOsint';
import type { ToastItem } from '../ToastStack';
import { formatBytes, formatRelativeTime } from '../format';

interface ForensicsViewProps {
  onNotify: (title: string, tone?: ToastItem['tone'], detail?: string) => void;
  onDataChanged: () => void;
}

type ForensicTab = 'overview' | 'metadata' | 'archive' | 'logs' | 'timeline' | 'compare' | 'custody';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read local file.'));
    reader.readAsDataURL(file);
  });
}

export function ForensicsView({ onNotify, onDataChanged }: ForensicsViewProps) {
  const [records, setRecords] = useState<ForensicRecord[]>([]);
  const [vaultFiles, setVaultFiles] = useState<VaultFile[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ForensicTab>('overview');
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);

  const [selectedVaultId, setSelectedVaultId] = useState('');
  const [initialNote, setInitialNote] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [duplicates, setDuplicates] = useState<{ store: string; id: string; fileName: string; createdAt: string }[]>([]);
  const [verifyRes, setVerifyRes] = useState<EvidenceVerifyResponse | null>(null);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  // Compare state
  const [compareBId, setCompareBId] = useState('');
  const [compareResult, setCompareResult] = useState<{
    fileA: { name: string; sizeBytes: number; sha256: string };
    fileB: { name: string; sizeBytes: number; sha256: string };
    identicalBytes: boolean;
    sizeDeltaBytes: number;
    firstDiffOffset: number | null;
    lineSummary: {
      linesA: number;
      linesB: number;
      onlyInACount: number;
      onlyInBCount: number;
      onlyInA: string[];
      onlyInB: string[];
    };
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedRecord = useMemo(
    () => records.find((r) => r.id === selectedId) ?? null,
    [records, selectedId]
  );

  const loadData = useCallback(async () => {
    try {
      const [recRes, vRes] = await Promise.all([sentoolApi.forensicRecords(), sentoolApi.files()]);
      setRecords(recRes.records);
      setVaultFiles(vRes.files);
      if (vRes.files.length > 0) setSelectedVaultId((prev) => prev || vRes.files[0].id);
      if (recRes.records.length > 0) {
        setSelectedId((prev) => (prev && recRes.records.some((r) => r.id === prev) ? prev : recRes.records[0].id));
      }
    } catch (err) {
      onNotify('Failed to load forensic workspace', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedRecord) {
      setDuplicates([]);
      setVerifyRes(null);
      setNoteDraft('');
      return;
    }
    setNoteDraft(selectedRecord.custodyNote || '');
    setVerifyRes(null);
    const other = records.find((r) => r.id !== selectedRecord.id);
    setCompareBId(other?.id ?? selectedRecord.id);
    void sentoolApi
      .forensicDuplicates(selectedRecord.id)
      .then((res) => setDuplicates(res.duplicates))
      .catch(() => setDuplicates([]));
  }, [selectedRecord, records]);

  const handleUploadFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setAnalyzing(true);
    try {
      const contentBase64 = await fileToBase64(file);
      const res = await sentoolApi.analyzeForensic({
        name: file.name,
        contentBase64,
        custodyNote: initialNote.trim(),
      });
      setRecords((prev) => [res.record, ...prev]);
      setSelectedId(res.record.id);
      setDuplicates(res.duplicates);
      setInitialNote('');
      onNotify(
        'Artifact preserved read-only & analyzed',
        'success',
        `${res.record.fileName} (${res.record.signatureType})`
      );
      onDataChanged();
    } catch (err) {
      onNotify('Forensic analysis failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAnalyzeVault = async () => {
    if (!selectedVaultId) return;
    setAnalyzing(true);
    try {
      const res = await sentoolApi.analyzeForensic({
        vaultFileId: selectedVaultId,
        custodyNote: initialNote.trim(),
      });
      setRecords((prev) => [res.record, ...prev]);
      setSelectedId(res.record.id);
      setDuplicates(res.duplicates);
      setInitialNote('');
      onNotify('Vault evidence inspected', 'success', res.record.fileName);
      onDataChanged();
    } catch (err) {
      onNotify('Vault inspection failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleVerifyOnDisk = async () => {
    if (!selectedRecord) return;
    try {
      const res = await sentoolApi.verifyEvidence('forensic', selectedRecord.id);
      setVerifyRes(res);
      onNotify(
        res.verified ? 'SHA-256 disk integrity verified' : 'Integrity mismatch detected',
        res.verified ? 'success' : 'error',
        res.fileName
      );
      onDataChanged();
    } catch (err) {
      onNotify('Verification failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleSaveNote = async () => {
    if (!selectedRecord) return;
    try {
      const res = await sentoolApi.updateForensicNote(selectedRecord.id, noteDraft);
      setRecords((prev) => prev.map((r) => (r.id === res.record.id ? res.record : r)));
      onNotify('Chain-of-custody note saved', 'success');
      onDataChanged();
    } catch (err) {
      onNotify('Note update failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleCompare = async () => {
    if (!selectedRecord || !compareBId) return;
    try {
      const res = await sentoolApi.compareForensics({
        recordIdA: selectedRecord.id,
        recordIdB: compareBId,
      });
      setCompareResult(res.comparison);
    } catch (err) {
      onNotify('Comparison failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await sentoolApi.deleteForensic(id);
      setRecords((prev) => prev.filter((r) => r.id !== id));
      if (selectedId === id) setSelectedId(null);
      onNotify('Forensic record removed', 'info');
      onDataChanged();
    } catch (err) {
      onNotify('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleCopy = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedHash(label);
      window.setTimeout(() => setCopiedHash(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            Digital Forensics Lab
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Non-destructive magic-byte signature analysis, cryptographic digests, EXIF/PDF/ZIP/OOXML inspection, log triage, timeline reconstruction, and hash-chained custody manifests.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(e) => {
              void handleUploadFile(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={analyzing}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Upload className="w-4 h-4" />
            <span>{analyzing ? 'Analyzing…' : 'Ingest Evidence File'}</span>
          </button>
        </div>
      </div>

      {/* Intake bar: Optional Vault Artifact + Custody Note */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
        <div className="lg:col-span-5">
          <label className="block text-[11px] text-[#71717A] dark:text-[#929292] mb-1">
            Inspect Existing Secure Vault Artifact
          </label>
          <div className="flex gap-2">
            <select
              aria-label="Select Vault artifact"
              value={selectedVaultId}
              onChange={(e) => setSelectedVaultId(e.target.value)}
              disabled={vaultFiles.length === 0}
              className="flex-1 min-w-0 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5 text-xs"
            >
              {vaultFiles.length === 0 ? (
                <option value="">No Vault files available</option>
              ) : (
                vaultFiles.map((vf) => (
                  <option key={vf.id} value={vf.id}>
                    {vf.originalName} ({formatBytes(vf.sizeBytes)})
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={() => void handleAnalyzeVault()}
              disabled={!selectedVaultId || analyzing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <FolderLock className="w-3.5 h-3.5 text-[#38BDF8]" />
              Inspect Vault
            </button>
          </div>
        </div>
        <div className="lg:col-span-7">
          <label className="block text-[11px] text-[#71717A] dark:text-[#929292] mb-1">
            Initial Chain-of-Custody Note (applied on next upload or Vault inspect)
          </label>
          <input
            type="text"
            value={initialNote}
            onChange={(e) => setInitialNote(e.target.value)}
            placeholder="e.g. Acquired from staging server /var/log under authorization ticket #402"
            className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-3 py-1.5 text-xs"
          />
        </div>
      </section>

      {loading ? (
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-12 text-center text-sm text-[#71717A]">
          Loading Digital Forensics Lab…
        </div>
      ) : records.length === 0 ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void handleUploadFile(e.dataTransfer.files);
          }}
          className="rounded-xl border border-dashed border-[#D4D4D8] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-12 text-center space-y-3"
        >
          <FileSearch className="w-10 h-10 text-[#38BDF8] mx-auto" />
          <p className="text-base font-medium text-[#18181B] dark:text-[#F5F5F5]">
            Drop any file (PDF, JPEG, PNG, ZIP/DOCX, CSV, JSON, LOG, ELF/PE) for offline forensic triage
          </p>
          <p className="text-xs text-[#71717A] dark:text-[#929292]">
            Preserves uploaded artifacts read-only (0o444 on POSIX) and records SHA-256 / SHA-512 / MD5 / SHA-1 + hash-chained custody logs.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left rail: Records */}
          <div className="xl:col-span-4 space-y-4">
            <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#E4E4E7] dark:border-[#202020] flex items-center justify-between text-xs">
                <span className="font-medium">Preserved Evidence ({records.length})</span>
                <span className="font-mono text-[11px] text-[#22C55E]">Read-Only Storage</span>
              </div>
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020] max-h-80 overflow-y-auto">
                {records.map((r) => {
                  const active = r.id === selectedRecord?.id;
                  return (
                    <div
                      key={r.id}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                        active ? 'bg-[#F4F4F5] dark:bg-[#171717]' : 'hover:bg-[#F4F4F5]/60 dark:hover:bg-[#171717]/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(r.id)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <p className="text-xs font-medium truncate">{r.fileName}</p>
                        <p className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#929292] truncate mt-0.5">
                          {r.signatureType} · {formatBytes(r.sizeBytes)} · {formatRelativeTime(r.createdAt)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(r.id)}
                        className="p-1 text-[#71717A] hover:text-[#EF4444] cursor-pointer"
                        aria-label={`Delete ${r.fileName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {selectedRecord ? (
              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium">Cryptographic Verification</span>
                  <span className="font-mono text-[11px] text-[#22C55E]">
                    {selectedRecord.readOnlyPreserved ? 'chmod 0444 locked' : 'stored'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleVerifyOnDisk()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#22C55E]/15 text-[#22C55E] border border-[#22C55E]/30 hover:bg-[#22C55E]/25 cursor-pointer font-medium"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Verify Disk Integrity
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void downloadAuthenticated(
                        `/api/forensics/records/${encodeURIComponent(selectedRecord.id)}/manifest`,
                        `${selectedRecord.fileName}-manifest.json`
                      ).catch((e) => onNotify('Manifest export failed', 'error', e instanceof Error ? e.message : undefined))
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Manifest JSON
                  </button>
                </div>
                {verifyRes ? (
                  <div
                    className={`p-2.5 rounded border text-[11px] font-mono ${
                      verifyRes.verified
                        ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]'
                        : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]'
                    }`}
                  >
                    {verifyRes.verified
                      ? `INTACT: disk SHA-256 matches ledger (${verifyRes.byteSize} bytes)`
                      : `MISMATCH or MISSING on disk`}
                  </div>
                ) : null}
              </section>
            ) : null}
          </div>

          {/* Right detail workspace */}
          {selectedRecord ? (
            <div className="xl:col-span-8 space-y-4">
              {/* 4 KPI cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5">
                  <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Magic Signature</p>
                  <p className="text-sm font-semibold truncate mt-0.5">{selectedRecord.signatureType}</p>
                  <p className="text-[10px] font-mono text-[#71717A]">{selectedRecord.mimeGuess}</p>
                </div>
                <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5">
                  <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Shannon Entropy</p>
                  <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                    {selectedRecord.detection.entropyBitsPerByte.toFixed(2)} <span className="text-xs font-normal">bits/B</span>
                  </p>
                </div>
                <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5">
                  <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Extension Match</p>
                  <p
                    className={`text-sm font-semibold mt-0.5 ${
                      selectedRecord.detection.extensionMatchesSignature ? 'text-[#22C55E]' : 'text-[#EAB308]'
                    }`}
                  >
                    {selectedRecord.detection.extensionMatchesSignature ? 'Consistent' : 'Mismatch / Spoof Check'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5">
                  <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Cross-Store Matches</p>
                  <p className="text-lg font-semibold font-mono tabular-nums mt-0.5 text-[#38BDF8]">
                    {duplicates.length}
                  </p>
                </div>
              </div>

              {/* Tab switcher */}
              <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#E4E4E7]/60 dark:bg-[#121212] border border-[#E4E4E7] dark:border-[#202020]">
                {(
                  [
                    { id: 'overview', label: 'Hashes & Signature', icon: ShieldCheck },
                    { id: 'metadata', label: 'EXIF / PDF / Data', icon: FileText },
                    { id: 'archive', label: `Archive (${selectedRecord.archive?.totalEntries ?? 0})`, icon: Archive },
                    { id: 'logs', label: 'Log Triage', icon: AlertTriangle },
                    { id: 'timeline', label: `Timeline (${selectedRecord.timeline.length})`, icon: Clock },
                    { id: 'compare', label: 'Diff Compare', icon: GitCompare },
                    { id: 'custody', label: 'Custody Note', icon: FolderLock },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTab(t.id)}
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

              {activeTab === 'overview' && (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4 text-xs">
                  <div className="space-y-2.5">
                    {(
                      [
                        ['SHA-256', selectedRecord.sha256],
                        ['SHA-512', selectedRecord.sha512],
                        ['SHA-1', selectedRecord.sha1],
                        ['MD5', selectedRecord.md5],
                        ['Magic Header Hex', selectedRecord.detection.magicHex],
                      ] as const
                    ).map(([label, val]) => (
                      <div key={label} className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] p-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[10px] font-mono text-[#71717A] uppercase">{label}</span>
                          <p className="font-mono text-[11px] break-all mt-0.5">{val}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopy(label, val)}
                          className="p-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] cursor-pointer shrink-0"
                          title={`Copy ${label}`}
                        >
                          {copiedHash === label ? <Check className="w-3.5 h-3.5 text-[#22C55E]" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    ))}
                  </div>

                  {duplicates.length > 0 ? (
                    <div className="rounded border border-[#38BDF8]/40 bg-[#38BDF8]/5 p-3 space-y-1.5">
                      <p className="font-medium text-[#38BDF8]">Duplicate Hash Sightings Across Stores</p>
                      {duplicates.map((d) => (
                        <div key={`${d.store}-${d.id}`} className="font-mono text-[11px] flex justify-between">
                          <span>
                            [{d.store}] {d.fileName}
                          </span>
                          <span className="text-[#71717A]">{formatRelativeTime(d.createdAt)}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {selectedRecord.metadata.textPreview ? (
                    <div className="space-y-1.5">
                      <p className="font-medium">Extracted Text / Strings Preview</p>
                      <pre className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] p-3 text-[11px] font-mono whitespace-pre-wrap max-h-56 overflow-y-auto">
                        {selectedRecord.metadata.textPreview}
                      </pre>
                    </div>
                  ) : null}
                </section>
              )}

              {activeTab === 'metadata' && (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4 text-xs">
                  {selectedRecord.metadata.exif ? (
                    <div>
                      <h3 className="font-medium mb-2 text-[#38BDF8]">EXIF Camera / Image Tags</h3>
                      <pre className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 font-mono text-[11px] overflow-x-auto max-h-60">
                        {JSON.stringify(selectedRecord.metadata.exif, null, 2)}
                      </pre>
                    </div>
                  ) : null}
                  {selectedRecord.metadata.pdf ? (
                    <div>
                      <h3 className="font-medium mb-2 text-[#38BDF8]">PDF Structural Dictionary</h3>
                      <pre className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 font-mono text-[11px] overflow-x-auto max-h-60">
                        {JSON.stringify(selectedRecord.metadata.pdf, null, 2)}
                      </pre>
                    </div>
                  ) : null}
                  {selectedRecord.metadata.structured ? (
                    <div>
                      <h3 className="font-medium mb-2 text-[#38BDF8]">JSON / CSV Schema Analysis</h3>
                      <pre className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 font-mono text-[11px] overflow-x-auto max-h-60">
                        {JSON.stringify(selectedRecord.metadata.structured, null, 2)}
                      </pre>
                    </div>
                  ) : null}
                  {!selectedRecord.metadata.exif &&
                  !selectedRecord.metadata.pdf &&
                  !selectedRecord.metadata.structured ? (
                    <p className="text-[#71717A]">No structured EXIF, PDF, JSON, or CSV dictionaries detected in this file.</p>
                  ) : null}
                </section>
              )}

              {activeTab === 'archive' && (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3 text-xs">
                  {!selectedRecord.archive ? (
                    <p className="text-[#71717A]">File does not contain a ZIP or OOXML central directory.</p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {selectedRecord.archive.ooxmlDocumentType
                            ? `OOXML Document: ${selectedRecord.archive.ooxmlDocumentType}`
                            : 'ZIP Central Directory Inspection'}
                        </span>
                        <span className="font-mono text-[11px] text-[#71717A]">
                          {selectedRecord.archive.totalEntries} entries · {formatBytes(selectedRecord.archive.totalUncompressed)} uncompressed
                        </span>
                      </div>
                      {selectedRecord.archive.suspiciousRatioWarning ? (
                        <div className="rounded border border-[#EF4444]/40 bg-[#EF4444]/10 p-2.5 text-[#EF4444]">
                          High compression ratio detected — automated inflation aborted for ZIP-bomb safety.
                        </div>
                      ) : null}
                      {selectedRecord.archive.ooxmlCoreMeta ? (
                        <pre className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 font-mono text-[11px]">
                          {JSON.stringify(selectedRecord.archive.ooxmlCoreMeta, null, 2)}
                        </pre>
                      ) : null}
                      <div className="max-h-72 overflow-auto border border-[#E4E4E7] dark:border-[#202020] rounded">
                        <table className="w-full text-left">
                          <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A]">
                            <tr>
                              <th className="py-2 px-3">Path</th>
                              <th className="py-2 px-3">Compressed</th>
                              <th className="py-2 px-3">Uncompressed</th>
                              <th className="py-2 px-3">CRC32</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono text-[11px]">
                            {selectedRecord.archive.entries.map((e, i) => (
                              <tr key={i}>
                                <td className="py-1.5 px-3 truncate max-w-xs">{e.fileName}</td>
                                <td className="py-1.5 px-3">{formatBytes(e.compressedSize)}</td>
                                <td className="py-1.5 px-3">{formatBytes(e.uncompressedSize)}</td>
                                <td className="py-1.5 px-3 text-[#71717A]">{e.crc32}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </section>
              )}

              {activeTab === 'logs' && (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4 text-xs">
                  {!selectedRecord.logSummary ? (
                    <p className="text-[#71717A]">File is not recognized as a readable text/log stream.</p>
                  ) : (
                    <>
                      <div className="grid grid-cols-3 gap-3 font-mono">
                        <div className="p-3 rounded border border-[#E4E4E7] dark:border-[#202020]">
                          <div className="text-[10px] text-[#71717A]">Errors</div>
                          <div className="text-lg font-semibold text-[#EF4444]">
                            {selectedRecord.logSummary.severities.errors}
                          </div>
                        </div>
                        <div className="p-3 rounded border border-[#E4E4E7] dark:border-[#202020]">
                          <div className="text-[10px] text-[#71717A]">Warnings</div>
                          <div className="text-lg font-semibold text-[#EAB308]">
                            {selectedRecord.logSummary.severities.warnings}
                          </div>
                        </div>
                        <div className="p-3 rounded border border-[#E4E4E7] dark:border-[#202020]">
                          <div className="text-[10px] text-[#71717A]">Total Lines</div>
                          <div className="text-lg font-semibold">{selectedRecord.logSummary.totalLines}</div>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="rounded border border-[#E4E4E7] dark:border-[#202020] p-3">
                          <h4 className="font-medium mb-2">Top Extracted IPs</h4>
                          {selectedRecord.logSummary.topIps.length === 0 ? (
                            <p className="text-[#71717A]">None observed.</p>
                          ) : (
                            selectedRecord.logSummary.topIps.map((ip) => (
                              <div key={ip.ip} className="flex justify-between font-mono text-[11px] py-0.5">
                                <span className="text-[#38BDF8]">{ip.ip}</span>
                                <span>{ip.count} hits</span>
                              </div>
                            ))
                          )}
                        </div>
                        <div className="rounded border border-[#E4E4E7] dark:border-[#202020] p-3">
                          <h4 className="font-medium mb-2">HTTP Status Counts</h4>
                          {selectedRecord.logSummary.httpStatuses.length === 0 ? (
                            <p className="text-[#71717A]">No HTTP access status patterns.</p>
                          ) : (
                            selectedRecord.logSummary.httpStatuses.map((s) => (
                              <div key={s.status} className="flex justify-between font-mono text-[11px] py-0.5">
                                <span>HTTP {s.status}</span>
                                <span>{s.count}</span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </section>
              )}

              {activeTab === 'timeline' && (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3 text-xs">
                  {selectedRecord.timeline.length === 0 ? (
                    <p className="text-[#71717A]">No embedded timestamps extracted from metadata or logs.</p>
                  ) : (
                    <div className="border-l-2 border-[#38BDF8]/40 pl-4 space-y-3">
                      {selectedRecord.timeline.map((ev, i) => (
                        <div key={i} className="space-y-0.5">
                          <div className="font-mono text-[11px] text-[#38BDF8]">{ev.timestamp}</div>
                          <div className="font-medium">{ev.source}</div>
                          <div className="text-[#71717A] dark:text-[#929292]">{ev.detail}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {activeTab === 'compare' && (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4 text-xs">
                  <div className="flex flex-col sm:flex-row gap-2 items-center">
                    <span className="font-mono text-[#71717A] shrink-0">Compare against:</span>
                    <select
                      aria-label="Second forensic artifact"
                      value={compareBId}
                      onChange={(e) => setCompareBId(e.target.value)}
                      className="flex-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5"
                    >
                      {records.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.fileName} ({formatBytes(r.sizeBytes)})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleCompare()}
                      className="px-4 py-1.5 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer"
                    >
                      Run Diff
                    </button>
                  </div>
                  {compareResult ? (
                    <div className="space-y-3">
                      <div className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] p-3 font-mono text-[11px] space-y-1">
                        <p>
                          Identical Bytes:{' '}
                          <span className={compareResult.identicalBytes ? 'text-[#22C55E]' : 'text-[#EAB308]'}>
                            {String(compareResult.identicalBytes)}
                          </span>
                        </p>
                        <p>Size Delta: {compareResult.sizeDeltaBytes} bytes</p>
                        <p>
                          First Diff Byte Offset:{' '}
                          {compareResult.firstDiffOffset !== null ? compareResult.firstDiffOffset : 'None'}
                        </p>
                      </div>
                      {!compareResult.identicalBytes ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div className="rounded border border-[#E4E4E7] dark:border-[#202020] p-3">
                            <p className="font-medium mb-1">
                              Only in {compareResult.fileA.name} ({compareResult.lineSummary.onlyInACount})
                            </p>
                            <pre className="font-mono text-[11px] text-[#EF4444] whitespace-pre-wrap max-h-40 overflow-y-auto">
                              {compareResult.lineSummary.onlyInA.join('\n') || 'Binary / no unique text lines'}
                            </pre>
                          </div>
                          <div className="rounded border border-[#E4E4E7] dark:border-[#202020] p-3">
                            <p className="font-medium mb-1">
                              Only in {compareResult.fileB.name} ({compareResult.lineSummary.onlyInBCount})
                            </p>
                            <pre className="font-mono text-[11px] text-[#22C55E] whitespace-pre-wrap max-h-40 overflow-y-auto">
                              {compareResult.lineSummary.onlyInB.join('\n') || 'Binary / no unique text lines'}
                            </pre>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              )}

              {activeTab === 'custody' && (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3 text-xs">
                  <p className="font-medium">Update Chain-of-Custody Note</p>
                  <p className="text-[#71717A]">
                    Updates append a signed SHA-256 entry to the tamper-evident custody ledger.
                  </p>
                  <textarea
                    rows={4}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Record evidence handling remarks, examiner observations, or provenance details…"
                    className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveNote()}
                    className="px-4 py-2 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer"
                  >
                    Save Custody Note
                  </button>
                </section>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
