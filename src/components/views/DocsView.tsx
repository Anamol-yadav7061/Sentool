import type { HealthInfo } from '@/src/types/sentool';
import type { PlatformCapabilities } from '@/src/core/platformAdapter';

interface DocsViewProps {
  health: HealthInfo | null;
  platform: PlatformCapabilities;
}

const PLATFORM_MATRIX = [
  {
    platform: 'Linux (Verified on Host)',
    mode: 'Node.js 22+ + SQLite WAL + React SPA',
    status: 'Verified Tested',
    notes: 'Live NIC RX/TX (/proc/net/dev), socket inventory (/proc/net/tcp|udp), Sharp + Tesseract OCR, FFmpeg video/audio, PCAP streaming dissector, and Digital Forensics Lab all run natively.',
  },
  {
    platform: 'Docker Container (Hardened Localhost)',
    mode: 'Node 22 Alpine · Non-root · Read-only FS',
    status: 'Packaged (Dockerfile + Compose)',
    notes: 'Binds strictly to 127.0.0.1:3000 with cap_drop: ALL, no-new-privileges, and persistent /app/data volume.',
  },
  {
    platform: 'macOS (Intel & Apple Silicon)',
    mode: 'Node.js Localhost / Homebrew FFmpeg',
    status: 'Architecture Supported (Not Host-Tested Here)',
    notes: 'Web/Node, OCR, Forensics, PCAP, OSINT, and Developer Toolbox run natively via Node; /proc/net socket tables fall back cleanly to os.networkInterfaces().',
  },
  {
    platform: 'Windows 10/11',
    mode: 'Node.js Localhost / WSL2',
    status: 'Architecture Supported (Not Host-Tested Here)',
    notes: 'Supports Node.js + SQLite engine, PCAP offline parsing, and Forensics; Windows native packet capture & systemctl telemetry are absent unless run inside WSL2.',
  },
  {
    platform: 'Android (Termux) / Browser PWA',
    mode: 'Browser WebCrypto + Mobile API Client',
    status: 'Web Client Verified; Termux Native Not Tested',
    notes: 'Responsive SPA works across mobile viewports; raw host sockets require local loopback Termux or remote operator Bearer token.',
  },
];

const SHORTCUTS = [
  { keys: 'Ctrl + K / Cmd + K', desc: 'Open command palette' },
  { keys: 'Esc', desc: 'Close command palette overlay' },
  { keys: '↑ / ↓', desc: 'Navigate palette items or terminal history' },
  { keys: 'Enter', desc: 'Select active command palette item' },
];

export function DocsView({ health, platform }: DocsViewProps) {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
          Documentation &amp; Architecture
        </h1>
        <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
          SENTOOL Universal Intelligence &amp; Security Toolkit — verified adapters, database tables, SSRF boundaries, remote access controls, and hash-chained evidence custody.
        </p>
      </div>

      {/* Platform Matrix */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-[#E4E4E7] dark:border-[#202020]">
          <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">Cross-Platform Compatibility Matrix</h2>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
            <tr>
              <th className="py-2.5 px-5 font-medium">Platform</th>
              <th className="py-2.5 px-5 font-medium">Runtime Mode</th>
              <th className="py-2.5 px-5 font-medium">Status</th>
              <th className="py-2.5 px-5 font-medium">Verified Scope &amp; Honest Limitations</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
            {PLATFORM_MATRIX.map((row) => (
              <tr key={row.platform}>
                <td className="py-2.5 px-5 font-medium text-[#18181B] dark:text-[#F5F5F5] whitespace-nowrap">{row.platform}</td>
                <td className="py-2.5 px-5 font-mono text-[#71717A] dark:text-[#929292] whitespace-nowrap">{row.mode}</td>
                <td className="py-2.5 px-5 text-[#38BDF8] whitespace-nowrap">{row.status}</td>
                <td className="py-2.5 px-5 text-[#71717A] dark:text-[#929292]">{row.notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Runtime adapters */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">Detected Backend &amp; Browser Adapters</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {(health?.adapters ?? []).map((a) => (
            <div key={a.id} className="p-3 rounded-md border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/50 dark:bg-[#171717]">
              <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">
                {a.name}{' '}
                <span className={a.available ? 'text-[#22C55E]' : 'text-[#EAB308]'}>
                  · {a.available ? 'Available' : 'Inactive / Absent'}
                </span>
              </p>
              <p className="font-mono text-[#71717A] dark:text-[#929292] mt-0.5">{a.mode}</p>
              <p className="text-[#71717A] dark:text-[#929292] mt-1">{a.note}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-[#71717A] dark:text-[#929292] pt-2 border-t border-[#E4E4E7] dark:border-[#202020]">
          Browser features detected: WebCrypto ({platform.features.webCrypto ? 'yes' : 'no'}) · IndexedDB (
          {platform.features.indexedDb ? 'yes' : 'no'}) · Clipboard ({platform.features.clipboardApi ? 'yes' : 'no'}) · Web Workers (
          {platform.features.webWorkers ? 'yes' : 'no'}) · Tauri Bridge ({platform.isTauriNative ? 'yes' : 'no'}).
        </p>
      </section>

      {/* Schema & Security */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">SQLite Database Schema</h2>
          <ul className="text-xs font-mono text-[#71717A] dark:text-[#929292] space-y-1.5">
            <li>tools &amp; tasks · Registry, bounded concurrency &amp; cancellation</li>
            <li>activity_logs &amp; reports · Audit history &amp; multi-format exports (PDF/HTML/JSON/CSV/TXT/MD)</li>
            <li>vault_files &amp; visual_images · Read-only binary storage (0o444) &amp; OCR/forensics</li>
            <li>forensic_records · Signature triage, EXIF/PDF/ZIP/OOXML, log stats &amp; timelines</li>
            <li>diagnostic_history · Network DNS/Latency/TLS/HTTP &amp; egress history</li>
            <li>media_videos &amp; media_frames · FFmpeg clips, waveforms &amp; Whisper transcripts</li>
            <li>pcap_captures · Streaming offline PCAP/PCAPNG packets, flows &amp; timelines</li>
            <li>evidence_custody · Tamper-evident SHA-256 hash-chained ledger</li>
            <li>remote_tokens · Revocable scrypt/SHA-256 Bearer tokens with TTL &amp; rotation</li>
            <li>plugins · Manifest-validated transforms, dependencies, versions &amp; permissions</li>
            <li>investigation_projects &amp; provider_secrets · Entity graphs &amp; AES-256-GCM keys</li>
          </ul>
        </section>

        <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">Security, Auth, Backups &amp; Shortcuts</h2>
          <dl className="space-y-2 text-xs">
            {SHORTCUTS.map((s) => (
              <div key={s.keys} className="flex items-center justify-between gap-2">
                <dt className="font-mono text-[#18181B] dark:text-[#F5F5F5]">{s.keys}</dt>
                <dd className="text-[#71717A] dark:text-[#929292]">{s.desc}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-[#71717A] dark:text-[#929292] pt-2 border-t border-[#E4E4E7] dark:border-[#202020] leading-relaxed">
            DNS-rebinding-safe <span className="font-mono">safeFetch</span> blocks RFC1918, loopback, metadata IPs, and unsafe redirects;
            every Vault/Visual/Media/PCAP/Forensic asset is recorded in <span className="font-mono">evidence_custody</span> and stored read-only (<span className="font-mono">0444</span>);
            remote API access supports operator/readonly Bearer tokens (<span className="font-mono">st_</span>) with expiration, rotation, and revocation, and SQLite snapshots export via atomic <span className="font-mono">VACUUM INTO</span>.
          </p>
        </section>
      </div>
    </div>
  );
}
