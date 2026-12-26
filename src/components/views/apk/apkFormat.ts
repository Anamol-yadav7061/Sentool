export function formatApkBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatApkDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function buildPublicAppUrl(slug: string): string {
  if (typeof window === 'undefined') return `/apps/${encodeURIComponent(slug)}`;
  return `${window.location.origin}/apps/${encodeURIComponent(slug)}`;
}

export function apkStatusMeta(status: string): {
  label: string;
  toneClass: string;
  description: string;
} {
  if (status === 'checks-passed-unverified') {
    return {
      label: 'Checks passed · Unverified publisher',
      toneClass: 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#15803D] dark:text-[#4ADE80]',
      description: 'Structural archive and signature presence checks passed. Publisher identity is not independently verified.',
    };
  }
  if (status === 'warning') {
    return {
      label: 'Warnings detected · Review carefully',
      toneClass: 'border-[#EAB308]/40 bg-[#EAB308]/10 text-[#A16207] dark:text-[#FACC15]',
      description: 'One or more checks raised cautions (for example missing signature block or optional malware scanner unavailable).',
    };
  }
  return {
    label: 'Rejected',
    toneClass: 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#B91C1C] dark:text-[#F87171]',
    description: 'This upload failed mandatory structural or safety validation.',
  };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}
