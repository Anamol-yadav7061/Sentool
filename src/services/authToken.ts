// In-memory only Bearer token store (never written to localStorage/sessionStorage)
let activeBearerToken = '';
let authRequiredListener: (() => void) | null = null;

export function setRemoteBearerToken(token: string) {
  activeBearerToken = token.trim();
}

export function getRemoteBearerToken(): string {
  return activeBearerToken;
}

export function getAuthHeaders(): Record<string, string> {
  return activeBearerToken ? { Authorization: `Bearer ${activeBearerToken}` } : {};
}

export function onAuthRequired(listener: () => void) {
  authRequiredListener = listener;
  return () => {
    if (authRequiredListener === listener) authRequiredListener = null;
  };
}

export function notifyIfAuthRequired(status: number, body: unknown) {
  if (status === 401 && typeof body === 'object' && body !== null && 'authRequired' in body) {
    authRequiredListener?.();
  }
}

export async function downloadAuthenticated(url: string, fallbackName: string): Promise<void> {
  const res = await fetch(url, { headers: { ...getAuthHeaders() } });
  if (!res.ok) {
    const txt = await res.text();
    let msg = `Download failed (${res.status})`;
    try {
      const parsed = JSON.parse(txt) as { error?: string };
      notifyIfAuthRequired(res.status, parsed);
      if (parsed.error) msg = parsed.error;
    } catch {
      // keep fallback message
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const match = cd.match(/filename="?([^"]+)"?/i);
  const fileName = match?.[1] || fallbackName;
  const objUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objUrl);
}

