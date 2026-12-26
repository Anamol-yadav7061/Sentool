import { useState } from 'react';
import { Flag, X } from 'lucide-react';
import { apkHubApi } from '@/src/services/apkHubApi';

interface ReportModalProps {
  open: boolean;
  appName: string;
  slug: string;
  onClose: () => void;
  onSubmitted: () => void;
  onNotify: (title: string, tone?: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
}

const REASONS = [
  'Suspected malware or trojan',
  'Impersonates another app or publisher',
  'Copyrighted or unauthorized APK',
  'Broken or corrupted package',
  'Misleading description or permissions',
  'Other safety concern',
];

export function ReportModal({ open, appName, slug, onClose, onSubmitted, onNotify }: ReportModalProps) {
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apkHubApi.reportApp(slug, reason, details.trim());
      onNotify('Report submitted', 'success', 'Thank you for flagging this upload for review.');
      setDetails('');
      onSubmitted();
      onClose();
    } catch (err) {
      onNotify('Report failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-label={`Report ${appName}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#18181B] dark:text-[#F5F5F5] flex items-center gap-2">
              <Flag className="w-4 h-4 text-[#EF4444]" />
              Report {appName}
            </h2>
            <p className="text-xs text-[#71717A] dark:text-[#929292] mt-1">
              Flag suspicious, unauthorized, or broken APK uploads for review.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#71717A] hover:text-[#18181B] dark:text-[#929292] dark:hover:text-[#F5F5F5] cursor-pointer"
            aria-label="Close report dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">Reason</span>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs text-[#18181B] dark:text-[#F5F5F5]"
          >
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">Details (optional)</span>
          <textarea
            rows={4}
            maxLength={1200}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Share what looked suspicious, unexpected behavior, or proof of copyright/ownership concern…"
            className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs text-[#18181B] dark:text-[#F5F5F5]"
          />
        </label>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-1.5 rounded-md bg-[#EF4444] text-white text-xs font-semibold hover:bg-[#EF4444]/90 cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'Submitting…' : 'Submit Report'}
          </button>
        </div>
      </form>
    </div>
  );
}
