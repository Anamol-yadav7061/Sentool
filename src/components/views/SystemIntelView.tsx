import { useCallback, useEffect, useState } from 'react';
import {
  Cpu,
  HardDrive,
  RefreshCw,
  Server,
  ShieldAlert,
  CheckCircle2,
  Package,
  Activity,
} from 'lucide-react';
import { sentoolApi } from '@/src/services/api';
import type { SystemSnapshotResponse } from '@/src/types/sentool';
import type { ToastItem } from '../ToastStack';
import { formatBytes } from '../format';

interface SystemIntelViewProps {
  onNotify: (title: string, tone?: ToastItem['tone'], detail?: string) => void;
}

export function SystemIntelView({ onNotify }: SystemIntelViewProps) {
  const [snapshot, setSnapshot] = useState<SystemSnapshotResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedProfileId, setSelectedProfileId] = useState('linux');

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      const data = await sentoolApi.systemInfo();
      setSnapshot(data);
      const active = data.platformProfiles.find((p) => p.activeOnThisHost);
      if (active) setSelectedProfileId(active.id);
    } catch (err) {
      onNotify('Failed to inspect host system', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const activeProfile = snapshot?.platformProfiles.find((p) => p.id === selectedProfileId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            System Intelligence &amp; Host Telemetry
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Live non-privileged host hardware, memory, disk mounts, process inventory, and honest platform capability profiles.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadSnapshot()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Telemetry
        </button>
      </div>

      {!snapshot ? (
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-12 text-center text-sm text-[#71717A]">
          Reading host telemetry…
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-[#71717A]">
                <span>OS &amp; Kernel</span>
                <Server className="w-4 h-4 text-[#38BDF8]" />
              </div>
              <p className="text-sm font-semibold truncate">{snapshot.host.distroName}</p>
              <p className="text-[11px] font-mono text-[#71717A] truncate">
                {snapshot.host.platform}/{snapshot.host.arch} · {snapshot.host.kernelRelease}
              </p>
            </div>

            <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-[#71717A]">
                <span>CPU &amp; Load Average</span>
                <Cpu className="w-4 h-4 text-[#38BDF8]" />
              </div>
              <p className="text-sm font-semibold font-mono tabular-nums">
                {snapshot.host.cpuCores} Cores · Load {snapshot.host.loadAvg.map((n) => n.toFixed(2)).join(' / ')}
              </p>
              <p className="text-[11px] font-mono text-[#71717A] truncate">{snapshot.host.cpuModel}</p>
            </div>

            <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#71717A]">
                <span>System Memory</span>
                <Activity className="w-4 h-4 text-[#38BDF8]" />
              </div>
              <p className="text-sm font-semibold font-mono tabular-nums">
                {formatBytes(snapshot.host.memory.usedBytes)} / {formatBytes(snapshot.host.memory.totalBytes)} (
                {snapshot.host.memory.usedPct}%)
              </p>
              <div className="h-1.5 rounded-full bg-[#E4E4E7] dark:bg-[#202020] overflow-hidden">
                <div
                  className="h-full bg-[#38BDF8]"
                  style={{ width: `${Math.min(100, snapshot.host.memory.usedPct)}%` }}
                />
              </div>
            </div>

            <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-[#71717A]">
                <span>Runtime &amp; Hostname</span>
                <HardDrive className="w-4 h-4 text-[#22C55E]" />
              </div>
              <p className="text-sm font-semibold font-mono truncate">{snapshot.host.hostname}</p>
              <p className="text-[11px] font-mono text-[#71717A]">
                Node {snapshot.host.nodeVersion} · Uptime {Math.floor(snapshot.host.uptimeSeconds / 60)}m
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Storage + Processes */}
            <div className="xl:col-span-7 space-y-4">
              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020] text-xs font-medium">
                  Mounted Filesystems ({snapshot.host.storage.length})
                </div>
                {snapshot.host.storage.length === 0 ? (
                  <p className="p-4 text-xs text-[#71717A]">Filesystem mount table unavailable via df -kP.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A]">
                        <tr>
                          <th className="py-2 px-3">Filesystem</th>
                          <th className="py-2 px-3">Mount</th>
                          <th className="py-2 px-3">Used</th>
                          <th className="py-2 px-3">Available</th>
                          <th className="py-2 px-3">Use%</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono text-[11px]">
                        {snapshot.host.storage.map((s, i) => (
                          <tr key={i}>
                            <td className="py-1.5 px-3 truncate max-w-[160px]">{s.filesystem}</td>
                            <td className="py-1.5 px-3 text-[#38BDF8]">{s.mount}</td>
                            <td className="py-1.5 px-3">{formatBytes(s.usedKb * 1024)}</td>
                            <td className="py-1.5 px-3">{formatBytes(s.availableKb * 1024)}</td>
                            <td className="py-1.5 px-3">{s.usePct}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020] flex items-center justify-between text-xs">
                  <span className="font-medium">Top Host Processes by CPU ({snapshot.host.processes.length})</span>
                  <span className="font-mono text-[11px] text-[#71717A]">ps -eo</span>
                </div>
                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A]">
                      <tr>
                        <th className="py-2 px-3">PID</th>
                        <th className="py-2 px-3">Command</th>
                        <th className="py-2 px-3">CPU%</th>
                        <th className="py-2 px-3">MEM%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono text-[11px]">
                      {snapshot.host.processes.map((p) => (
                        <tr key={p.pid}>
                          <td className="py-1.5 px-3 text-[#38BDF8]">{p.pid}</td>
                          <td className="py-1.5 px-3 truncate max-w-xs">{p.command}</td>
                          <td className="py-1.5 px-3">{p.cpuPct}</td>
                          <td className="py-1.5 px-3">{p.memPct}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            {/* Platform Target Matrix + Packages/Services */}
            <div className="xl:col-span-5 space-y-4">
              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3 text-xs">
                <span className="font-medium block">Target Platform Profiles &amp; Permission Boundaries</span>
                <div className="flex flex-wrap gap-1.5">
                  {snapshot.platformProfiles.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedProfileId(p.id)}
                      className={`px-3 py-1.5 rounded border text-xs cursor-pointer ${
                        selectedProfileId === p.id
                          ? 'border-[#38BDF8] bg-[#38BDF8]/10 text-[#38BDF8] font-medium'
                          : 'border-[#E4E4E7] dark:border-[#292929] text-[#71717A]'
                      }`}
                    >
                      {p.name}
                      {p.activeOnThisHost ? ' (Active)' : ''}
                    </button>
                  ))}
                </div>

                {activeProfile ? (
                  <div className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">{activeProfile.name}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono text-[11px] ${
                          activeProfile.activeOnThisHost ? 'text-[#22C55E]' : 'text-[#EAB308]'
                        }`}
                      >
                        {activeProfile.activeOnThisHost ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5" />
                        )}
                        {activeProfile.activeOnThisHost ? 'Verified Live Host' : 'Target Not Tested on This Host'}
                      </span>
                    </div>
                    <p className="text-[#71717A] dark:text-[#929292]">{activeProfile.notes}</p>
                    <div>
                      <p className="text-[11px] text-[#71717A] mb-1">Supported Capabilities:</p>
                      <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                        {activeProfile.supportedModules.map((m) => (
                          <span key={m} className="px-2 py-0.5 rounded bg-[#FFFFFF] dark:bg-[#171717] border border-[#E4E4E7] dark:border-[#292929]">
                            {m}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#71717A] mb-1">Permission Requirements:</p>
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[#71717A] dark:text-[#929292]">
                        {activeProfile.permissionsRequired.map((req) => (
                          <li key={req}>{req}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ) : null}
              </section>

              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-[#38BDF8]" />
                    Services &amp; Installed Packages
                  </span>
                  <span className="font-mono text-[11px] text-[#71717A]">
                    {snapshot.host.packages.countSampled} sampled
                  </span>
                </div>
                <p className="text-[11px] text-[#71717A]">{snapshot.host.services.note}</p>
                {snapshot.host.services.entries.length > 0 ? (
                  <pre className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-2.5 font-mono text-[11px] max-h-32 overflow-auto">
                    {snapshot.host.services.entries.join('\n')}
                  </pre>
                ) : null}
                <p className="text-[11px] text-[#71717A]">{snapshot.host.packages.note}</p>
                {snapshot.host.packages.entries.length > 0 ? (
                  <pre className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-2.5 font-mono text-[11px] max-h-36 overflow-auto">
                    {snapshot.host.packages.entries.join('\n')}
                  </pre>
                ) : null}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
