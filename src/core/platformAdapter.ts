import type { PlatformId } from '@/src/types/sentool';

export interface PlatformCapabilities {
  detectedOs: PlatformId | 'unknown';
  isMobileViewport: boolean;
  isTauriNative: boolean;
  isOnline: boolean;
  features: {
    webCrypto: boolean;
    indexedDb: boolean;
    localStorage: boolean;
    clipboardApi: boolean;
    webWorkers: boolean;
    serviceWorker: boolean;
    fileSystemAccess: boolean;
    notificationsApi: boolean;
  };
  userAgentSummary: string;
}

export function detectPlatformCapabilities(): PlatformCapabilities {
  if (typeof window === 'undefined') {
    return {
      detectedOs: 'localhost',
      isMobileViewport: false,
      isTauriNative: false,
      isOnline: true,
      features: {
        webCrypto: false,
        indexedDb: false,
        localStorage: false,
        clipboardApi: false,
        webWorkers: false,
        serviceWorker: false,
        fileSystemAccess: false,
        notificationsApi: false,
      },
      userAgentSummary: 'server',
    };
  }

  const ua = navigator.userAgent || '';
  const lower = ua.toLowerCase();
  let detectedOs: PlatformId | 'unknown' = 'web';
  if (/android/.test(lower)) detectedOs = 'android';
  else if (/iphone|ipad|ipod/.test(lower)) detectedOs = 'ios';
  else if (/win/.test(lower)) detectedOs = 'windows';
  else if (/mac/.test(lower)) detectedOs = 'macos';
  else if (/linux/.test(lower)) detectedOs = 'linux';

  const isTauriNative = '__TAURI__' in window || '__TAURI_INTERNALS__' in window;

  return {
    detectedOs,
    isMobileViewport: window.innerWidth < 768,
    isTauriNative,
    isOnline: navigator.onLine,
    features: {
      webCrypto: Boolean(window.crypto?.subtle),
      indexedDb: 'indexedDB' in window,
      localStorage: (() => {
        try {
          return 'localStorage' in window && window.localStorage !== null;
        } catch {
          return false;
        }
      })(),
      clipboardApi: Boolean(navigator.clipboard?.writeText),
      webWorkers: typeof Worker !== 'undefined',
      serviceWorker: 'serviceWorker' in navigator,
      fileSystemAccess: 'showOpenFilePicker' in window,
      notificationsApi: 'Notification' in window,
    },
    userAgentSummary: ua.slice(0, 96),
  };
}

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  android: 'Android',
  ios: 'iOS / iPadOS',
  web: 'Web',
  localhost: 'Localhost',
};
