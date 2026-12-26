import { useState } from 'react';
import {
  LayoutDashboard,
  Search,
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
  Menu,
  X,
  Sun,
  Moon,
  Shield,
  Wifi,
  WifiOff,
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
import type { NavSection } from '@/src/types/sentool';
import { PWAInstallButton } from './PWAInstallButton';

interface AppShellProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  breadcrumb: string[];
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenPalette: () => void;
  unreadCount: number;
  isOnline: boolean;
  backendReachable: boolean;
  children: React.ReactNode;
}

const PRIMARY_NAV: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'visual', label: 'Visual Intel', icon: ScanEye },
  { id: 'media', label: 'Media Intel', icon: Film },
  { id: 'osint', label: 'OSINT Recon', icon: Globe },
  { id: 'network', label: 'Network & PCAP', icon: Network },
  { id: 'forensics', label: 'Digital Forensics', icon: FileSearch },
  { id: 'devtools', label: 'Dev Toolbox', icon: Code2 },
  { id: 'system', label: 'System Intel', icon: Cpu },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'tools', label: 'Tool Explorer', icon: Wrench },
  { id: 'terminal', label: 'Terminal', icon: Terminal },
  { id: 'favorites', label: 'Favorites', icon: Star },
];

const WORKSPACE_NAV: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'investigations', label: 'Investigations', icon: Briefcase },
  { id: 'apkhub', label: 'App Hub', icon: Package },
  { id: 'activity', label: 'Activity Logs', icon: Activity },
  { id: 'reports', label: 'Report Center', icon: FileText },
  { id: 'vault', label: 'Secure Vault', icon: FolderLock },
  { id: 'plugins', label: 'Plugins', icon: Puzzle },
  { id: 'notifications', label: 'Notifications', icon: Bell },
];

const SYSTEM_NAV: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'docs', label: 'Documentation', icon: BookOpen },
];

export function AppShell({
  activeSection,
  onNavigate,
  breadcrumb,
  theme,
  onToggleTheme,
  onOpenPalette,
  unreadCount,
  isOnline,
  backendReachable,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSelect = (id: NavSection) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const renderGroup = (
    heading: string,
    items: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[]
  ) => (
    <div className="space-y-1">
      <p className="px-3 pb-1 text-xs font-medium text-[#71717A] dark:text-[#929292]">{heading}</p>
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeSection === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => handleSelect(item.id)}
            className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-sm transition-colors cursor-pointer whitespace-nowrap ${
              active
                ? 'bg-[#E4E4E7]/80 dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5] font-medium'
                : 'text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5] hover:bg-[#E4E4E7]/50 dark:hover:bg-[#171717]'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#38BDF8]' : ''}`} />
              <span className="truncate">{item.label}</span>
            </span>
            {item.id === 'notifications' && unreadCount > 0 ? (
              <span className="text-xs font-mono tabular-nums text-[#38BDF8]">{unreadCount}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#F1F1F1] dark:bg-[#0D0D0D] border-r border-[#E4E4E7] dark:border-[#202020]">
      <div className="flex items-center justify-between h-14 px-4 border-b border-[#E4E4E7] dark:border-[#202020] shrink-0">
        <button
          type="button"
          onClick={() => handleSelect('dashboard')}
          className="flex items-center gap-2.5 cursor-pointer text-left"
        >
          <span className="flex items-center justify-center w-7 h-7 rounded-md bg-[#18181B] dark:bg-[#171717] border border-[#292929] text-[#38BDF8] shrink-0">
            <Shield className="w-4 h-4" />
          </span>
          <span className="text-base font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5] whitespace-nowrap">
            SENTOOL
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5] cursor-pointer"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Main navigation">
        {renderGroup('Core', PRIMARY_NAV)}
        {renderGroup('Workspace', WORKSPACE_NAV)}
        {renderGroup('System', SYSTEM_NAV)}
      </nav>

      <div className="p-3 border-t border-[#E4E4E7] dark:border-[#202020] space-y-2 shrink-0">
        <div className="flex items-center justify-between px-2 py-1 text-xs text-[#71717A] dark:text-[#929292]">
          <span className="flex items-center gap-1.5">
            {isOnline && backendReachable ? (
              <Wifi className="w-3.5 h-3.5 text-[#22C55E]" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-[#EAB308]" />
            )}
            <span>{!backendReachable ? 'Offline cache' : isOnline ? 'Online' : 'Offline'}</span>
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenPalette}
            className="flex-1 flex items-center justify-between px-2.5 py-2 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5] transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>Command</span>
            <span className="font-mono">Ctrl+K</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5] transition-colors cursor-pointer shrink-0"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-full bg-[#F4F4F5] dark:bg-[#080808] text-[#18181B] dark:text-[#F5F5F5]">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 h-full">{sidebarContent}</aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-64 max-w-[80vw] h-full relative z-10">{sidebarContent}</div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-black/60"
            aria-label="Close overlay"
          />
        </div>
      ) : null}

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        <header className="h-14 shrink-0 flex items-center justify-between gap-4 px-4 sm:px-6 bg-[#FFFFFF] dark:bg-[#0D0D0D] border-b border-[#E4E4E7] dark:border-[#202020]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5] cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              {breadcrumb.map((crumb, idx) => (
                <span key={`${crumb}-${idx}`} className="flex items-center gap-2 min-w-0">
                  {idx > 0 ? <span className="text-[#71717A] dark:text-[#929292]">/</span> : null}
                  <span
                    className={`truncate whitespace-nowrap ${
                      idx === breadcrumb.length - 1
                        ? 'font-medium text-[#18181B] dark:text-[#F5F5F5]'
                        : 'text-[#71717A] dark:text-[#929292]'
                    }`}
                  >
                    {crumb}
                  </span>
                </span>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onOpenPalette}
              className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Quick jump</span>
              <span className="font-mono text-[11px] opacity-80">Ctrl+K</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('terminal')}
              className="px-3 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">Console</span>
              <span className="hidden sm:inline">Open Console</span>
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="max-w-6xl mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );
}
