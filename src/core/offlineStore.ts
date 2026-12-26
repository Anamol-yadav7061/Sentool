import type { SentoolTool } from '@/src/types/sentool';

const KEYS = {
  THEME: 'sentool.theme',
  CACHED_TOOLS: 'sentool.cache.tools',
  SEARCH_HISTORY: 'sentool.search.history',
  TERMINAL_HISTORY: 'sentool.terminal.history',
};

export function readStoredTheme(): 'dark' | 'light' {
  try {
    const val = localStorage.getItem(KEYS.THEME);
    return val === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function saveStoredTheme(theme: 'dark' | 'light'): void {
  try {
    localStorage.setItem(KEYS.THEME, theme);
  } catch {
    // ignore storage errors
  }
}

export function cacheToolsLocally(tools: SentoolTool[]): void {
  try {
    localStorage.setItem(KEYS.CACHED_TOOLS, JSON.stringify({ updatedAt: new Date().toISOString(), tools }));
  } catch {
    // ignore
  }
}

export function readCachedTools(): SentoolTool[] {
  try {
    const raw = localStorage.getItem(KEYS.CACHED_TOOLS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { tools?: SentoolTool[] };
    return Array.isArray(parsed.tools) ? parsed.tools : [];
  } catch {
    return [];
  }
}

export function readSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(KEYS.SEARCH_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 10) : [];
  } catch {
    return [];
  }
}

export function pushSearchHistory(query: string): string[] {
  const clean = query.trim();
  if (!clean) return readSearchHistory();
  const existing = readSearchHistory().filter((q) => q.toLowerCase() !== clean.toLowerCase());
  const next = [clean, ...existing].slice(0, 10);
  try {
    localStorage.setItem(KEYS.SEARCH_HISTORY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function readTerminalHistory(): string[] {
  try {
    const raw = localStorage.getItem(KEYS.TERMINAL_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
  } catch {
    return [];
  }
}

export function saveTerminalHistory(commands: string[]): void {
  try {
    localStorage.setItem(KEYS.TERMINAL_HISTORY, JSON.stringify(commands.slice(0, 40)));
  } catch {
    // ignore
  }
}
