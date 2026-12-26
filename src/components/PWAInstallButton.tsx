import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '@/src/hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstalled, isIOS, showInstructions, setShowInstructions, promptInstall } =
    usePWAInstall();

  if (isInstalled) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => void promptInstall()}
        className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs font-medium text-[#18181B] dark:text-[#F5F5F5] hover:border-[#38BDF8] hover:text-[#38BDF8] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        aria-label="Install SENTOOL app"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install</span>
      </button>

      {showInstructions ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
          onClick={() => setShowInstructions(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Install SENTOOL"
        >
          <div
            className="w-full max-w-md rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4 text-sm text-[#18181B] dark:text-[#F5F5F5]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">Install SENTOOL</h2>
                <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
                  Add SENTOOL to your device as a standalone Progressive Web App.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                className="p-1 text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5] cursor-pointer"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-xs text-[#71717A] dark:text-[#929292] list-decimal list-inside">
                <li>
                  Tap the <Share className="inline w-3.5 h-3.5 text-[#38BDF8]" /> Share button in Safari.
                </li>
                <li>Scroll down and choose &ldquo;Add to Home Screen&rdquo;.</li>
                <li>Tap &ldquo;Add&rdquo; in the top-right corner to launch SENTOOL fullscreen.</li>
              </ol>
            ) : (
              <ol className="space-y-2 text-xs text-[#71717A] dark:text-[#929292] list-decimal list-inside">
                <li>Open your browser menu (Chrome, Edge, or Brave).</li>
                <li>Select &ldquo;Install SENTOOL&rdquo; or &ldquo;Apps &rarr; Install this site as an app&rdquo;.</li>
                <li>For Android Termux local backend mode, run the bundled Termux installer script.</li>
              </ol>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                className="px-3.5 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
