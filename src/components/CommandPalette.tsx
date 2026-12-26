import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  LayoutDashboard,
  Wrench,
  Terminal,
  Star,
  Activity,
  FileText,
  FolderLock,
  Puzzle,
  Bell,
  Settings,
  BookOpen,
  Sun,
  Moon,
  ArrowRight,
  ScanEye,
  Film,
  Globe,
  Network,
  Briefcase,
  FileSearch,
  Code2,
  Cpu,
  Package,
} from 'lucide-react';
import type { NavSection, SentoolTool } from '@/src/types/sentool';
import { toolStatusLabel } from './format';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  tools: SentoolTool[];
  theme: 'dark' | 'light';
  onNavigate: (section: NavSection) => void;
  onOpenTool: (toolId: string) => void;
  onToggleTheme: () => void;
}

interface PaletteItem {
  id: string;
  label: string;
  hint: string;
  group: 'Navigation' | 'Tools' | 'Actions';
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

export function CommandPalette({
  open,
  onClose,
  tools,
  theme,
  onNavigate,
  onOpenTool,
  onToggleTheme,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const navItems: PaletteItem[] = [
      { id: 'nav-dashboard', label: 'Dashboard', hint: 'System overview', group: 'Navigation', icon: LayoutDashboard, action: () => onNavigate('dashboard') },
      { id: 'nav-visual', label: 'Visual Intelligence Engine', hint: 'OCR, symbols, metadata & forensics', group: 'Navigation', icon: ScanEye, action: () => onNavigate('visual') },
      { id: 'nav-media', label: 'Media & Video Intelligence', hint: 'FFmpeg frames, OCR, subtitles & Whisper', group: 'Navigation', icon: Film, action: () => onNavigate('media') },
      { id: 'nav-osint', label: 'OSINT Recon & Providers', hint: 'Domain, IP, username, email & secrets', group: 'Navigation', icon: Globe, action: () => onNavigate('osint') },
      { id: 'nav-network', label: 'Network & PCAP', hint: 'Host diagnostics & offline packet capture', group: 'Navigation', icon: Network, action: () => onNavigate('network') },
      { id: 'nav-forensics', label: 'Digital Forensics Lab', hint: 'Hashes, signatures, EXIF/PDF/ZIP & custody', group: 'Navigation', icon: FileSearch, action: () => onNavigate('forensics') },
      { id: 'nav-devtools', label: 'Developer Toolbox', hint: 'Text, JSON/XML/YAML, WebCrypto & QR', group: 'Navigation', icon: Code2, action: () => onNavigate('devtools') },
      { id: 'nav-system', label: 'System Intelligence', hint: 'Hardware, storage, processes & platform matrix', group: 'Navigation', icon: Cpu, action: () => onNavigate('system') },
      { id: 'nav-investigations', label: 'Investigation Projects', hint: 'Cases, entity graph, notes & exports', group: 'Navigation', icon: Briefcase, action: () => onNavigate('investigations') },
      { id: 'nav-apkhub', label: 'App Hub (APK Distribution)', hint: 'Upload, verify, share & download Android APKs', group: 'Navigation', icon: Package, action: () => onNavigate('apkhub') },
      { id: 'nav-search', label: 'Search Everything', hint: 'Local, online & hybrid', group: 'Navigation', icon: Search, action: () => onNavigate('search') },
      { id: 'nav-tools', label: 'Tool Explorer', hint: 'Browse all modules', group: 'Navigation', icon: Wrench, action: () => onNavigate('tools') },
      { id: 'nav-terminal', label: 'Integrated Terminal', hint: 'Safe engine console', group: 'Navigation', icon: Terminal, action: () => onNavigate('terminal') },
      { id: 'nav-favorites', label: 'Favorites', hint: 'Pinned tools', group: 'Navigation', icon: Star, action: () => onNavigate('favorites') },
      { id: 'nav-activity', label: 'Recent Activity', hint: 'Audit & error logs', group: 'Navigation', icon: Activity, action: () => onNavigate('activity') },
      { id: 'nav-reports', label: 'Report Center', hint: 'Saved & exported reports', group: 'Navigation', icon: FileText, action: () => onNavigate('reports') },
      { id: 'nav-vault', label: 'Secure Vault', hint: 'Local confined files', group: 'Navigation', icon: FolderLock, action: () => onNavigate('vault') },
      { id: 'nav-plugins', label: 'Plugin Manager', hint: 'Runtime adapters', group: 'Navigation', icon: Puzzle, action: () => onNavigate('plugins') },
      { id: 'nav-notifications', label: 'Notification Center', hint: 'System notices', group: 'Navigation', icon: Bell, action: () => onNavigate('notifications') },
      { id: 'nav-settings', label: 'Settings', hint: 'Backend, cache & providers', group: 'Navigation', icon: Settings, action: () => onNavigate('settings') },
      { id: 'nav-docs', label: 'Documentation', hint: 'Architecture & schema', group: 'Navigation', icon: BookOpen, action: () => onNavigate('docs') },
    ];

    const actionItems: PaletteItem[] = [
      {
        id: 'act-theme',
        label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        hint: 'Appearance preference',
        group: 'Actions',
        icon: theme === 'dark' ? Sun : Moon,
        action: onToggleTheme,
      },
    ];

    const toolItems: PaletteItem[] = tools.map((t) => ({
      id: `tool-${t.id}`,
      label: t.name,
      hint: `${t.category} · ${toolStatusLabel(t.status)}`,
      group: 'Tools',
      icon: Wrench,
      action: () => onOpenTool(t.id),
    }));

    const all = [...navItems, ...actionItems, ...toolItems];
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 18);
    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [query, tools, theme, onNavigate, onOpenTool, onToggleTheme]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].action();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/60"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <div
        className="w-full max-w-xl rounded-xl border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden shadow-lg"
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
          <Search className="w-4 h-4 text-[#71717A] dark:text-[#929292] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a view, tool, or action..."
            className="w-full bg-transparent text-sm text-[#18181B] dark:text-[#F5F5F5] placeholder-[#71717A] dark:placeholder-[#929292] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-mono text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5] px-1.5 py-0.5 border border-[#E4E4E7] dark:border-[#292929] rounded cursor-pointer whitespace-nowrap shrink-0"
          >
            Esc
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto py-2">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-[#71717A] dark:text-[#929292]">
              No matching commands or tools found for “{query}”.
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const isActive = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    item.action();
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#F4F4F5] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                      : 'text-[#18181B] dark:text-[#F5F5F5] hover:bg-[#F4F4F5] dark:hover:bg-[#171717]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#38BDF8]' : 'text-[#71717A] dark:text-[#929292]'}`} />
                    <div className="min-w-0">
                      <p className="font-medium truncate">{item.label}</p>
                      <p className="text-xs text-[#71717A] dark:text-[#929292] truncate">{item.group} · {item.hint}</p>
                    </div>
                  </div>
                  <ArrowRight className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[#38BDF8]' : 'opacity-0'}`} />
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-2 border-t border-[#E4E4E7] dark:border-[#202020] text-xs text-[#71717A] dark:text-[#929292]">
          <span>Use ↑ ↓ to navigate · Enter to open</span>
          <span className="font-mono">Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
