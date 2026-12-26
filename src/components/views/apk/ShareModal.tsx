import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, QrCode, Share2, X } from 'lucide-react';
import { apkHubApi } from '@/src/services/apkHubApi';
import { buildPublicAppUrl } from './apkFormat';

interface ShareModalProps {
  open: boolean;
  appName: string;
  slug: string;
  versionName?: string | null;
  onClose: () => void;
  onNotify: (title: string, tone?: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
}

export function ShareModal({ open, appName, slug, versionName, onClose, onNotify }: ShareModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const shareUrl = buildPublicAppUrl(slug);
  const shareText = `Download ${appName}${versionName ? ` v${versionName}` : ''} (Android APK) on SENTOOL App Hub:\n${shareUrl}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(
    `${appName}${versionName ? ` v${versionName}` : ''} — Android APK Download`
  )}`;
  const xUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`;

  useEffect(() => {
    if (!open) return;
    let active = true;
    setQrDataUrl(null);
    setQrError(null);
    apkHubApi
      .getQr(shareUrl)
      .then((res) => {
        if (active) setQrDataUrl(res.dataUrl);
      })
      .catch((err) => {
        if (active) setQrError(err instanceof Error ? err.message : 'Unable to generate QR code.');
      });
    return () => {
      active = false;
    };
  }, [open, shareUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onNotify('Download link copied', 'success', shareUrl);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify('Copy failed', 'error', 'Copy the URL manually from the input field.');
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || !navigator.share) return;
    try {
      await navigator.share({
        title: appName,
        text: `${appName}${versionName ? ` v${versionName}` : ''} — Android APK Download`,
        url: shareUrl,
      });
    } catch {
      // user cancelled share sheet
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-label={`Share ${appName}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#18181B] dark:text-[#F5F5F5] flex items-center gap-2">
              <Share2 className="w-4 h-4 text-[#38BDF8]" />
              Share {appName}
            </h2>
            <p className="text-xs text-[#71717A] dark:text-[#929292] mt-1">
              Shares the public download page link so anyone can verify checksums and download the APK safely. This does not upload the raw APK directly into WhatsApp.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#71717A] hover:text-[#18181B] dark:text-[#929292] dark:hover:text-[#F5F5F5] cursor-pointer"
            aria-label="Close share dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            readOnly
            value={shareUrl}
            aria-label="Public download link"
            className="flex-1 min-w-0 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs font-mono text-[#18181B] dark:text-[#F5F5F5]"
          />
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs font-medium hover:border-[#38BDF8] cursor-pointer whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#22C55E]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-md bg-[#22C55E] text-[#080808] text-xs font-semibold hover:bg-[#22C55E]/90 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Share on WhatsApp
          </a>
          <a
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Share on Telegram
          </a>
          <a
            href={xUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs font-medium hover:border-[#38BDF8] transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Share on X
          </a>
          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs font-medium hover:border-[#38BDF8] cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              System Share
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs font-medium hover:border-[#38BDF8] cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy Page Link
            </button>
          )}
        </div>

        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-4 flex flex-col items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#71717A] dark:text-[#929292]">
            <QrCode className="w-3.5 h-3.5 text-[#38BDF8]" />
            Scan to open download page on Android
          </div>
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR code for ${appName} download page`}
              className="w-44 h-44 rounded-md bg-white p-2 border border-[#E4E4E7]"
            />
          ) : qrError ? (
            <p className="text-xs text-[#EF4444] py-8">{qrError}</p>
          ) : (
            <p className="text-xs text-[#71717A] dark:text-[#929292] py-12">Generating QR code…</p>
          )}
        </div>
      </div>
    </div>
  );
}
