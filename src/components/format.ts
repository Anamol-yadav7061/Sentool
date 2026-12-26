export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val < 10 && idx > 0 ? val.toFixed(1) : Math.round(val)} ${units[idx]}`;
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Never';
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return iso;
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}

export function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function toolStatusLabel(status: string): string {
  if (status === 'ready') return 'Ready';
  if (status === 'adapter-required') return 'Adapter required';
  return 'Planned';
}

export function toolStatusColor(status: string): string {
  if (status === 'ready') return 'text-[#22C55E]';
  if (status === 'adapter-required') return 'text-[#EAB308]';
  return 'text-[#71717A] dark:text-[#929292]';
}

export function runtimeLabel(runtime: string): string {
  switch (runtime) {
    case 'local-node':
      return 'Local Node';
    case 'browser-local':
      return 'Browser';
    case 'tauri-rust':
      return 'Tauri / Rust';
    case 'python-fastapi':
      return 'Python FastAPI';
    case 'ffmpeg':
      return 'FFmpeg';
    case 'local-ocr':
      return 'Local OCR';
    case 'external-provider':
      return 'External Provider';
    default:
      return runtime;
  }
}

export function taskStatusColor(status: string): string {
  switch (status) {
    case 'completed':
      return 'text-[#22C55E]';
    case 'running':
    case 'queued':
      return 'text-[#38BDF8]';
    case 'cancelled':
      return 'text-[#EAB308]';
    case 'failed':
      return 'text-[#EF4444]';
    default:
      return 'text-[#71717A] dark:text-[#929292]';
  }
}
