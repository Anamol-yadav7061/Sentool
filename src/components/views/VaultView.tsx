import { useEffect, useRef, useState } from 'react';
import { Upload, Download, Trash2, Copy, Check } from 'lucide-react';
import type { VaultFile } from '@/src/types/sentool';
import { sentoolApi } from '@/src/services/api';
import { downloadAuthenticated } from '@/src/services/authToken';
import { formatBytes, formatTimestamp } from '../format';

interface VaultViewProps {
  onNotify: (title: string, tone: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
  onDataChanged: () => void;
}

export function VaultView({ onNotify, onDataChanged }: VaultViewProps) {
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await sentoolApi.files();
      setFiles(res.files);
    } catch (err) {
      onNotify('Failed to load vault files', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFilePick = async (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      onNotify('File too large', 'error', 'Maximum local vault upload size is 10 MB.');
      return;
    }
    setUploading(true);
    try {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const result = String(reader.result || '');
          const base64 = result.includes(',') ? result.split(',')[1] : result;
          const res = await sentoolApi.uploadFile({
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            contentBase64: base64,
          });
          setFiles((prev) => [res.file, ...prev]);
          onDataChanged();
          onNotify('File stored in vault', 'success', `SHA-256: ${res.file.sha256.slice(0, 16)}…`);
        } catch (err) {
          onNotify('Upload failed', 'error', err instanceof Error ? err.message : undefined);
        } finally {
          setUploading(false);
          if (inputRef.current) inputRef.current.value = '';
        }
      };
      reader.readAsDataURL(file);
    } catch {
      setUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await sentoolApi.deleteFile(id);
      setFiles((prev) => prev.filter((f) => f.id !== id));
      onDataChanged();
      onNotify('File removed from vault', 'warning');
    } catch (err) {
      onNotify('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleCopyHash = async (f: VaultFile) => {
    try {
      await navigator.clipboard.writeText(f.sha256);
      setCopiedId(f.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      onNotify('Clipboard unavailable', 'warning');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            Secure Local Vault
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Confined local file storage inside <span className="font-mono text-xs">data/vault/</span> with SHA-256 integrity digests and path-traversal guards.
          </p>
        </div>
        <div>
          <input
            ref={inputRef}
            type="file"
            className="hidden"
            onChange={(e) => void handleFilePick(e.target.files)}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer disabled:opacity-60"
          >
            <Upload className="w-3.5 h-3.5" />
            {uploading ? 'Uploading…' : 'Upload Artifact'}
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">Loading vault…</div>
        ) : files.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Local vault is empty</p>
            <p className="text-xs text-[#71717A] dark:text-[#929292]">
              Upload logs, notes, or evidence samples (up to 10 MB) to compute and verify SHA-256 digests.
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
              <tr>
                <th className="py-2.5 px-4 font-medium">File</th>
                <th className="py-2.5 px-4 font-medium">Size</th>
                <th className="py-2.5 px-4 font-medium">SHA-256 Digest</th>
                <th className="py-2.5 px-4 font-medium">Stored</th>
                <th className="py-2.5 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
              {files.map((f) => (
                <tr key={f.id} className="hover:bg-[#F4F4F5] dark:hover:bg-[#171717]">
                  <td className="py-2.5 px-4 font-medium text-[#18181B] dark:text-[#F5F5F5]">{f.originalName}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-[#71717A] dark:text-[#929292] whitespace-nowrap">
                    {formatBytes(f.sizeBytes)}
                  </td>
                  <td className="py-2.5 px-4">
                    <button
                      type="button"
                      onClick={() => void handleCopyHash(f)}
                      className="inline-flex items-center gap-1.5 font-mono text-[#71717A] dark:text-[#929292] hover:text-[#38BDF8] cursor-pointer"
                      title="Copy full SHA-256 hash"
                    >
                      <span>{f.sha256.slice(0, 16)}…</span>
                      {copiedId === f.id ? (
                        <Check className="w-3 h-3 text-[#22C55E]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-[#71717A] dark:text-[#929292] whitespace-nowrap">
                    {formatTimestamp(f.createdAt)}
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void downloadAuthenticated(
                            `/api/files/${encodeURIComponent(f.id)}/download`,
                            f.originalName
                          ).catch((e) => onNotify('Download failed', 'error', e instanceof Error ? e.message : undefined))
                        }
                        className="text-[#38BDF8] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(f.id)}
                        className="text-[#EF4444] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
