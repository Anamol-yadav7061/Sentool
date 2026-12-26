import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Network,
  Upload,
  Trash2,
  Download,
  BookmarkPlus,
  AlertTriangle,
  Search,
  CheckCircle2,
  Activity,
  Globe,
  Lock,
  Layers,
  Server,
  ShieldCheck,
  RefreshCw,
  Clock,
} from 'lucide-react';
import { sentoolApi } from '@/src/services/api';
import { mediaOsintApi } from '@/src/services/mediaOsintApi';
import { downloadAuthenticated } from '@/src/services/authToken';
import type { DiagnosticHistoryEntry, HostNetworkInterface } from '@/src/types/sentool';
import type { InvestigationProject, ParsedPacket, PcapCaptureRecord } from '@/src/types/mediaOsint';
import type { ToastItem } from '../ToastStack';
import { formatBytes, formatRelativeTime } from '../format';

interface PcapAnalysisViewProps {
  onNotify: (title: string, tone?: ToastItem['tone'], detail?: string) => void;
  onDataChanged: () => void;
}

type WorkspaceMode = 'diagnostics' | 'pcap';
type PcapTab = 'packets' | 'flows' | 'dns' | 'tls' | 'http';
type DiagToolTab = 'dns' | 'latency' | 'tls' | 'http' | 'ip';

export function PcapAnalysisView({ onNotify, onDataChanged }: PcapAnalysisViewProps) {
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('pcap');

  // PCAP state
  const [captures, setCaptures] = useState<PcapCaptureRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [packets, setPackets] = useState<ParsedPacket[]>([]);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [page, setPage] = useState(1);
  const [protocolFilter, setProtocolFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<PcapTab>('packets');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingPackets, setLoadingPackets] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [projects, setProjects] = useState<InvestigationProject[]>([]);
  const [pinProjectId, setPinProjectId] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Network Diagnostics state
  const [interfaces, setInterfaces] = useState<HostNetworkInterface[]>([]);
  const [procNetDevAvailable, setProcNetDevAvailable] = useState(false);
  const [socketsSupported, setSocketsSupported] = useState(false);
  const [connections, setConnections] = useState<
    { protocol: 'TCP' | 'UDP'; localAddress: string; localPort: number; remoteAddress: string; remotePort: number; state: string }[]
  >([]);
  const [socketNote, setSocketNote] = useState('');
  const [monitoringNotice, setMonitoringNotice] = useState('');
  const [history, setHistory] = useState<DiagnosticHistoryEntry[]>([]);
  const [loadingNet, setLoadingNet] = useState(false);
  const [diagTab, setDiagTab] = useState<DiagToolTab>('dns');

  const [dnsDomain, setDnsDomain] = useState('example.com');
  const [latencyHost, setLatencyHost] = useState('example.com');
  const [latencyPort, setLatencyPort] = useState('443');
  const [tlsHost, setTlsHost] = useState('example.com');
  const [tlsPort, setTlsPort] = useState('443');
  const [httpUrl, setHttpUrl] = useState('https://example.com');
  const [ipInput, setIpInput] = useState('192.168.1.0/24');
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagResult, setDiagResult] = useState<Record<string, unknown> | null>(null);
  const [publicIpInfo, setPublicIpInfo] = useState<{ publicIp: string; source: string; checkedAt: string } | null>(null);

  const selectedCapture = useMemo(
    () => captures.find((c) => c.id === selectedId) ?? null,
    [captures, selectedId]
  );

  const loadCaptures = useCallback(async () => {
    try {
      const [pcapRes, projRes] = await Promise.all([
        mediaOsintApi.listPcaps(),
        mediaOsintApi.listProjects(),
      ]);
      setCaptures(pcapRes.captures);
      setProjects(projRes.projects);
      if (projRes.projects.length > 0) {
        setPinProjectId((prev) => prev || projRes.projects[0].id);
      }
      if (pcapRes.captures.length > 0) {
        setSelectedId((prev) => (prev && pcapRes.captures.some((x) => x.id === prev) ? prev : pcapRes.captures[0].id));
      }
    } catch (err) {
      onNotify('Failed to load PCAP captures', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingList(false);
    }
  }, [onNotify]);

  const loadNetworkDiagnostics = useCallback(async () => {
    setLoadingNet(true);
    try {
      const [ifaceRes, histRes] = await Promise.all([
        sentoolApi.networkInterfaces(),
        sentoolApi.networkHistory(),
      ]);
      setInterfaces(ifaceRes.interfaces);
      setProcNetDevAvailable(ifaceRes.procNetDevAvailable);
      setSocketsSupported(ifaceRes.socketsSupported);
      setConnections(ifaceRes.connections);
      setSocketNote(ifaceRes.socketNote);
      setMonitoringNotice(ifaceRes.monitoringNotice);
      setHistory(histRes.history);
    } catch (err) {
      onNotify('Network diagnostics refresh failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingNet(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadCaptures();
    void loadNetworkDiagnostics();
  }, [loadCaptures, loadNetworkDiagnostics]);

  const loadPackets = useCallback(async (id: string, proto: string, q: string, targetPage: number) => {
    setLoadingPackets(true);
    try {
      const res = await mediaOsintApi.getPcap(id, {
        protocol: proto,
        search: q,
        page: targetPage,
        pageSize: 50,
      });
      setPackets(res.packets);
      setTotalFiltered(res.totalFiltered);
    } catch (err) {
      onNotify('Failed to load packets', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingPackets(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (!selectedId) {
      setPackets([]);
      setTotalFiltered(0);
      return;
    }
    void loadPackets(selectedId, protocolFilter, searchQuery, page);
  }, [selectedId, protocolFilter, searchQuery, page, loadPackets]);

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const res = await mediaOsintApi.uploadPcap(files[0]);
      setCaptures((prev) => [res.capture, ...prev]);
      setSelectedId(res.capture.id);
      setWorkspaceMode('pcap');
      setProtocolFilter('all');
      setSearchQuery('');
      setPage(1);
      onNotify(
        'PCAP parsed offline',
        'success',
        `${res.capture.fileName} (${res.capture.packetCount} packets, ${res.capture.format.toUpperCase()})`
      );
      onDataChanged();
    } catch (err) {
      onNotify('PCAP parse failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteCapture = async (id: string) => {
    try {
      await mediaOsintApi.deletePcap(id);
      setCaptures((prev) => prev.filter((c) => c.id !== id));
      if (selectedId === id) setSelectedId(null);
      onNotify('PCAP capture removed', 'info');
      onDataChanged();
    } catch (err) {
      onNotify('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleExportPcap = async (format: 'json' | 'csv' | 'html') => {
    if (!selectedCapture) return;
    try {
      await downloadAuthenticated(
        `/api/pcap/captures/${encodeURIComponent(selectedCapture.id)}/export?format=${format}`,
        `${selectedCapture.fileName}.${format}`
      );
      onNotify(`Exported PCAP ${format.toUpperCase()}`, 'success');
    } catch (err) {
      onNotify('Export failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handlePinSummary = async () => {
    if (!selectedCapture) return;
    try {
      let targetProjectId = pinProjectId;
      if (!targetProjectId) {
        const created = await mediaOsintApi.createProject(
          'Network Capture Forensics',
          'Packet dissections, DNS queries, TLS SNI hosts, and anomaly notes from SENTOOL.'
        );
        targetProjectId = created.project.id;
        setPinProjectId(targetProjectId);
        setProjects((prev) => [created.project, ...prev]);
      }
      await mediaOsintApi.addProjectItem(targetProjectId, {
        itemType: 'file',
        title: `PCAP: ${selectedCapture.fileName}`,
        sourceName: 'SENTOOL Offline PCAP Analyzer',
        collectedAt: selectedCapture.createdAt,
        noteText: `${selectedCapture.packetCount} packets · ${selectedCapture.summary.dnsQueries.length} DNS queries · ${selectedCapture.summary.tlsSniHosts.length} TLS SNI hosts · ${selectedCapture.summary.anomalies.length} alerts`,
        payload: {
          sha256: selectedCapture.sha256,
          format: selectedCapture.format,
          protocols: selectedCapture.summary.protocols,
          topTalkers: selectedCapture.summary.topTalkers.slice(0, 10),
          anomalies: selectedCapture.summary.anomalies,
        },
      });
      onDataChanged();
      onNotify('PCAP findings pinned to Investigation', 'success', selectedCapture.fileName);
    } catch (err) {
      onNotify('Pin failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleRunDiagnostic = async (e: React.FormEvent) => {
    e.preventDefault();
    setDiagRunning(true);
    try {
      if (diagTab === 'dns') {
        const res = await sentoolApi.networkDns(dnsDomain);
        setDiagResult(res.result);
      } else if (diagTab === 'latency') {
        const res = await sentoolApi.networkLatency(latencyHost, Number(latencyPort) || 443);
        setDiagResult(res.result);
      } else if (diagTab === 'tls') {
        const res = await sentoolApi.networkTls(tlsHost, Number(tlsPort) || 443);
        setDiagResult(res.result);
      } else if (diagTab === 'http') {
        const res = await sentoolApi.networkHttp(httpUrl);
        setDiagResult(res.result);
      } else {
        const res = await sentoolApi.networkIpUtility(ipInput);
        setDiagResult({ kind: res.kind, ...res.detail });
      }
      await loadNetworkDiagnostics();
      onDataChanged();
    } catch (err) {
      onNotify('Diagnostic check failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setDiagRunning(false);
    }
  };

  const handleCheckPublicIp = async () => {
    setDiagRunning(true);
    try {
      const res = await sentoolApi.networkPublicIp();
      setPublicIpInfo(res.result);
      await loadNetworkDiagnostics();
      onNotify('Egress IP retrieved on demand', 'success', res.result.publicIp);
    } catch (err) {
      onNotify('Public IP check failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setDiagRunning(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalFiltered / 50));
  const timelineBuckets = selectedCapture?.summary.timelineBuckets ?? [];
  const maxBucketPackets = Math.max(1, ...timelineBuckets.map((b) => b.packets));
  const latencyHistory = useMemo(
    () => history.filter((h) => h.latencyMs !== null).slice(0, 14).reverse(),
    [history]
  );
  const maxHistoryLatency = Math.max(1, ...latencyHistory.map((h) => h.latencyMs ?? 0));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            Network Intelligence &amp; PCAP Analysis
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Host interfaces, passive socket telemetry, DNS/TLS/HTTP diagnostics, IPv4/IPv6 utilities, and offline streaming <span className="font-mono">.pcap/.pcapng</span> dissection.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#E4E4E7]/60 dark:bg-[#121212] border border-[#E4E4E7] dark:border-[#202020]">
            <button
              type="button"
              onClick={() => setWorkspaceMode('diagnostics')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                workspaceMode === 'diagnostics'
                  ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                  : 'text-[#71717A] dark:text-[#929292]'
              }`}
            >
              Network Diagnostics
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('pcap')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                workspaceMode === 'pcap'
                  ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                  : 'text-[#71717A] dark:text-[#929292]'
              }`}
            >
              PCAP &amp; Flows ({captures.length})
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".pcap,.pcapng,.cap,application/vnd.tcpdump.pcap"
            className="hidden"
            onChange={(e) => {
              void handleUploadFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Upload className="w-4 h-4" />
            <span>{uploading ? 'Parsing PCAP…' : 'Upload PCAP / PCAPNG'}</span>
          </button>
        </div>
      </div>

      {/* NETWORK DIAGNOSTICS MODE */}
      {workspaceMode === 'diagnostics' ? (
        <div className="space-y-6">
          <div className="rounded-lg border border-[#38BDF8]/30 bg-[#FFFFFF] dark:bg-[#121212] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-[#71717A] dark:text-[#929292]">
              <ShieldCheck className="w-4 h-4 text-[#22C55E] shrink-0 mt-0.5" />
              <span>
                {monitoringNotice ||
                  'Passive non-privileged interface statistics and on-demand public SSRF-safe diagnostics. Packet injection and credential sniffing are prohibited.'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCheckPublicIp()}
                disabled={diagRunning}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs font-medium hover:border-[#38BDF8] cursor-pointer whitespace-nowrap"
              >
                <Globe className="w-3.5 h-3.5 text-[#38BDF8]" />
                {publicIpInfo ? `Egress IP: ${publicIpInfo.publicIp}` : 'Check Public IP (On-Demand)'}
              </button>
              <button
                type="button"
                onClick={() => void loadNetworkDiagnostics()}
                disabled={loadingNet}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs hover:border-[#38BDF8] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingNet ? 'animate-spin' : ''}`} />
                Refresh Host
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Diagnostics Workbench */}
            <div className="xl:col-span-7 space-y-4">
              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-4">
                <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-md bg-[#F4F4F5] dark:bg-[#0D0D0D] border border-[#E4E4E7] dark:border-[#202020]">
                  {(
                    [
                      { id: 'dns', label: 'DNS Lookup' },
                      { id: 'latency', label: 'TCP Latency' },
                      { id: 'tls', label: 'TLS Inspector' },
                      { id: 'http', label: 'HTTP Headers' },
                      { id: 'ip', label: 'IPv4 CIDR & IPv6' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setDiagTab(t.id);
                        setDiagResult(null);
                      }}
                      className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer ${
                        diagTab === t.id
                          ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                          : 'text-[#71717A] dark:text-[#929292]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleRunDiagnostic} className="flex flex-col sm:flex-row gap-2">
                  {diagTab === 'dns' ? (
                    <input
                      type="text"
                      value={dnsDomain}
                      onChange={(e) => setDnsDomain(e.target.value)}
                      placeholder="Domain (e.g. example.com)"
                      className="flex-1 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-3 py-2 text-xs font-mono"
                    />
                  ) : diagTab === 'latency' ? (
                    <>
                      <input
                        type="text"
                        value={latencyHost}
                        onChange={(e) => setLatencyHost(e.target.value)}
                        placeholder="Public host (e.g. example.com)"
                        className="flex-1 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-3 py-2 text-xs font-mono"
                      />
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        value={latencyPort}
                        onChange={(e) => setLatencyPort(e.target.value)}
                        placeholder="Port"
                        className="w-24 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-3 py-2 text-xs font-mono"
                      />
                    </>
                  ) : diagTab === 'tls' ? (
                    <>
                      <input
                        type="text"
                        value={tlsHost}
                        onChange={(e) => setTlsHost(e.target.value)}
                        placeholder="TLS hostname (e.g. example.com)"
                        className="flex-1 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-3 py-2 text-xs font-mono"
                      />
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        value={tlsPort}
                        onChange={(e) => setTlsPort(e.target.value)}
                        placeholder="Port"
                        className="w-24 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-3 py-2 text-xs font-mono"
                      />
                    </>
                  ) : diagTab === 'http' ? (
                    <input
                      type="text"
                      value={httpUrl}
                      onChange={(e) => setHttpUrl(e.target.value)}
                      placeholder="https://example.com"
                      className="flex-1 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-3 py-2 text-xs font-mono"
                    />
                  ) : (
                    <input
                      type="text"
                      value={ipInput}
                      onChange={(e) => setIpInput(e.target.value)}
                      placeholder="192.168.1.0/24 or 2001:4860:4860::8888"
                      className="flex-1 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-3 py-2 text-xs font-mono"
                    />
                  )}
                  <button
                    type="submit"
                    disabled={diagRunning}
                    className="px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    {diagRunning ? 'Running…' : 'Execute Probe'}
                  </button>
                </form>

                {diagResult ? (
                  <div className="rounded-md border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/70 dark:bg-[#0D0D0D] p-3 overflow-x-auto">
                    <pre className="text-[11px] font-mono text-[#18181B] dark:text-[#F5F5F5] whitespace-pre-wrap">
                      {JSON.stringify(diagResult, null, 2)}
                    </pre>
                  </div>
                ) : (
                  <p className="text-xs text-[#71717A] dark:text-[#929292]">
                    All outbound network probes enforce strict SSRF protection against private, loopback, and metadata IP ranges.
                  </p>
                )}
              </section>

              {/* Host Socket Inventory */}
              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">
                    <Server className="w-4 h-4 text-[#38BDF8]" />
                    <span>Host TCP/UDP Socket Inventory ({connections.length})</span>
                  </div>
                  <span className="text-[11px] text-[#71717A] dark:text-[#929292]">
                    {socketsSupported ? '/proc/net passive table' : 'Unsupported on host'}
                  </span>
                </div>
                {!socketsSupported ? (
                  <div className="p-4 text-xs text-[#71717A] dark:text-[#929292]">{socketNote}</div>
                ) : connections.length === 0 ? (
                  <div className="p-4 text-xs text-[#71717A] dark:text-[#929292]">No sockets listed.</div>
                ) : (
                  <div className="max-h-72 overflow-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
                        <tr>
                          <th className="py-2 px-3 font-medium">Proto</th>
                          <th className="py-2 px-3 font-medium">Local Endpoint</th>
                          <th className="py-2 px-3 font-medium">Remote Endpoint</th>
                          <th className="py-2 px-3 font-medium">State</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono tabular-nums text-[11px]">
                        {connections.slice(0, 40).map((c, idx) => (
                          <tr key={idx} className="hover:bg-[#F4F4F5] dark:hover:bg-[#171717]">
                            <td className="py-1.5 px-3 text-[#38BDF8]">{c.protocol}</td>
                            <td className="py-1.5 px-3">
                              {c.localAddress}:{c.localPort}
                            </td>
                            <td className="py-1.5 px-3 text-[#71717A] dark:text-[#929292]">
                              {c.remoteAddress}:{c.remotePort}
                            </td>
                            <td className="py-1.5 px-3">{c.state}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>

            {/* Right column: Interfaces + Traffic Counters + History Chart */}
            <div className="xl:col-span-5 space-y-4">
              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#18181B] dark:text-[#F5F5F5]">
                    Host Network Interfaces ({interfaces.length})
                  </span>
                  <span className="font-mono text-[11px] text-[#71717A] dark:text-[#929292]">
                    {procNetDevAvailable ? '/proc/net/dev RX/TX' : 'os.networkInterfaces()'}
                  </span>
                </div>
                <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                  {interfaces.map((iface) => {
                    const rx = iface.rxBytes ?? 0;
                    const tx = iface.txBytes ?? 0;
                    const total = Math.max(1, rx + tx);
                    return (
                      <div
                        key={iface.name}
                        className="rounded-md border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] p-3 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between font-mono">
                          <span className="font-semibold text-[#38BDF8]">{iface.name}</span>
                          {iface.rxBytes !== null && iface.txBytes !== null ? (
                            <span className="text-[11px] text-[#71717A] dark:text-[#929292] tabular-nums">
                              RX {formatBytes(iface.rxBytes)} / TX {formatBytes(iface.txBytes)}
                            </span>
                          ) : null}
                        </div>
                        {iface.rxBytes !== null && iface.txBytes !== null ? (
                          <div className="h-1.5 rounded-full bg-[#E4E4E7] dark:bg-[#202020] overflow-hidden flex">
                            <div className="h-full bg-[#38BDF8]" style={{ width: `${(rx / total) * 100}%` }} />
                            <div className="h-full bg-[#22C55E]" style={{ width: `${(tx / total) * 100}%` }} />
                          </div>
                        ) : null}
                        <div className="space-y-0.5 font-mono text-[11px] text-[#71717A] dark:text-[#929292]">
                          {iface.addresses.map((a, idx) => (
                            <div key={idx} className="flex items-center justify-between gap-2">
                              <span className="truncate">{a.cidr || a.address}</span>
                              <span className="shrink-0">{a.family}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Latency History Chart & Log */}
              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#18181B] dark:text-[#F5F5F5] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#38BDF8]" />
                    Diagnostic Probe History ({history.length})
                  </span>
                </div>

                {latencyHistory.length > 0 ? (
                  <div className="space-y-1">
                    <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Recent Probe Latency (ms)</p>
                    <svg viewBox="0 0 280 54" className="w-full h-14 overflow-visible" role="img" aria-label="Probe latency history chart">
                      {latencyHistory.map((h, i) => {
                        const barW = Math.max(8, Math.floor(260 / latencyHistory.length) - 3);
                        const x = i * (260 / latencyHistory.length) + 4;
                        const val = h.latencyMs ?? 0;
                        const barH = Math.max(4, Math.round((val / maxHistoryLatency) * 40));
                        return (
                          <g key={h.id}>
                            <rect
                              x={x}
                              y={44 - barH}
                              width={barW}
                              height={barH}
                              rx={2}
                              fill="#38BDF8"
                            />
                            <title>{`${h.kind} ${h.target}: ${val}ms`}</title>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                ) : null}

                {history.length === 0 ? (
                  <p className="text-xs text-[#71717A] dark:text-[#929292]">No diagnostic probes recorded yet.</p>
                ) : (
                  <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020] max-h-56 overflow-y-auto text-xs">
                    {history.slice(0, 15).map((item) => (
                      <div key={item.id} className="py-2 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-mono text-[11px] text-[#18181B] dark:text-[#F5F5F5] truncate">
                            <span className="uppercase text-[#38BDF8] mr-1.5">{item.kind}</span>
                            {item.target}
                          </p>
                          <p className="text-[11px] text-[#71717A] dark:text-[#929292] truncate">{item.summary}</p>
                        </div>
                        <span className="text-[10px] font-mono tabular-nums text-[#71717A] shrink-0">
                          {item.latencyMs !== null ? `${item.latencyMs}ms` : formatRelativeTime(item.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      ) : loadingList ? (
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-12 text-center text-sm text-[#71717A] dark:text-[#929292]">
          Loading packet capture workspace…
        </div>
      ) : captures.length === 0 ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void handleUploadFiles(e.dataTransfer.files);
          }}
          className="rounded-xl border border-dashed border-[#D4D4D8] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-12 text-center space-y-4"
        >
          <Network className="w-10 h-10 text-[#38BDF8] mx-auto" />
          <div>
            <p className="text-base font-medium text-[#18181B] dark:text-[#F5F5F5]">
              Drop a .pcap or .pcapng capture file here to dissect packets offline
            </p>
            <p className="text-xs text-[#71717A] dark:text-[#929292] mt-1">
              Streams safely without tshark or cloud uploads · Max 25 MB / 25,000 packets · Read-only SHA-256 chain-of-custody recorded
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs font-medium hover:border-[#38BDF8] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Select Capture File</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Rail: Captures list + Breakdown */}
          <div className="xl:col-span-4 space-y-4">
            <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#E4E4E7] dark:border-[#202020] flex items-center justify-between">
                <span className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">
                  Stored Captures ({captures.length})
                </span>
                <span className="text-[11px] font-mono text-[#71717A] dark:text-[#929292]">Read-Only Streaming</span>
              </div>
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020] max-h-60 overflow-y-auto">
                {captures.map((c) => {
                  const active = c.id === selectedCapture?.id;
                  return (
                    <div
                      key={c.id}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                        active ? 'bg-[#F4F4F5] dark:bg-[#171717]' : 'hover:bg-[#F4F4F5]/60 dark:hover:bg-[#171717]/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(c.id);
                          setPage(1);
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <p className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">{c.fileName}</p>
                        <p className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#929292] mt-0.5 truncate">
                          {c.format.toUpperCase()} · {c.packetCount} pkts · {formatBytes(c.sizeBytes)} ·{' '}
                          {formatRelativeTime(c.createdAt)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCapture(c.id)}
                        className="p-1.5 text-[#71717A] dark:text-[#929292] hover:text-[#EF4444] cursor-pointer shrink-0"
                        aria-label={`Delete ${c.fileName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {selectedCapture ? (
              <>
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#18181B] dark:text-[#F5F5F5]">Protocol Breakdown</span>
                    <span className="font-mono text-[11px] text-[#71717A] dark:text-[#929292]">
                      {selectedCapture.summary.linkLayerName}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {selectedCapture.summary.protocols.slice(0, 8).map((pr) => (
                      <div key={pr.protocol} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between font-mono tabular-nums text-[11px]">
                          <span className="text-[#18181B] dark:text-[#F5F5F5]">{pr.protocol}</span>
                          <span className="text-[#71717A] dark:text-[#929292]">
                            {pr.count} ({pr.sharePct}%) · {formatBytes(pr.bytes)}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#E4E4E7] dark:bg-[#202020] overflow-hidden">
                          <div className="h-full bg-[#38BDF8]" style={{ width: `${Math.max(4, pr.sharePct)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2.5">
                  <h2 className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">Top Endpoints</h2>
                  {selectedCapture.summary.topTalkers.length === 0 ? (
                    <p className="text-xs text-[#71717A] dark:text-[#929292]">No IP talkers extracted.</p>
                  ) : (
                    <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020] text-xs font-mono tabular-nums">
                      {selectedCapture.summary.topTalkers.slice(0, 8).map((t) => (
                        <div key={t.ip} className="py-1.5 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSearchQuery(t.ip);
                              setActiveTab('packets');
                              setPage(1);
                            }}
                            className="text-[#38BDF8] hover:underline truncate cursor-pointer text-left"
                            title="Filter packets for this IP"
                          >
                            {t.ip}
                          </button>
                          <span className="text-[11px] text-[#71717A] dark:text-[#929292] shrink-0">
                            {t.packets} pkts · {formatBytes(t.bytes)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3 text-xs">
                  <div>
                    <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Evidence SHA-256</p>
                    <p className="font-mono text-[11px] break-all text-[#18181B] dark:text-[#F5F5F5] mt-0.5">
                      {selectedCapture.sha256}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {(['json', 'csv', 'html'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => void handleExportPcap(fmt)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] uppercase cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {fmt}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => void handlePinSummary()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] text-[#38BDF8] cursor-pointer ml-auto"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      Pin to Case
                    </button>
                  </div>
                  {projects.length > 0 ? (
                    <select
                      aria-label="Target investigation project"
                      value={pinProjectId}
                      onChange={(e) => setPinProjectId(e.target.value)}
                      className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2 py-1 text-xs"
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          Target project: {p.title}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </section>
              </>
            ) : null}
          </div>

          {/* Main Dissection Column */}
          {selectedCapture ? (
            <div className="xl:col-span-8 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5">
                  <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Packets</p>
                  <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                    {selectedCapture.packetCount.toLocaleString()}
                  </p>
                  {selectedCapture.summary.truncated ? (
                    <p className="text-[10px] text-[#EAB308]">Capped at 25k pkts</p>
                  ) : null}
                </div>
                <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5">
                  <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Wire Bytes</p>
                  <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                    {formatBytes(selectedCapture.summary.totalBytes)}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5">
                  <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Duration</p>
                  <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                    {selectedCapture.durationSec.toFixed(2)}s
                  </p>
                </div>
                <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5">
                  <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Heuristic Alerts</p>
                  <p
                    className={`text-lg font-semibold font-mono tabular-nums mt-0.5 ${
                      selectedCapture.summary.anomalies.length > 0 ? 'text-[#EAB308]' : 'text-[#22C55E]'
                    }`}
                  >
                    {selectedCapture.summary.anomalies.length}
                  </p>
                </div>
              </div>

              {/* Traffic Timeline Buckets SVG */}
              {timelineBuckets.length > 0 ? (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#18181B] dark:text-[#F5F5F5]">Capture Traffic Timeline</span>
                    <span className="font-mono text-[11px] text-[#71717A] dark:text-[#929292]">
                      {timelineBuckets.length} time bucket(s)
                    </span>
                  </div>
                  <svg viewBox="0 0 600 64" className="w-full h-16 overflow-visible" role="img" aria-label="PCAP traffic timeline chart">
                    {timelineBuckets.map((b, i) => {
                      const slot = 590 / timelineBuckets.length;
                      const barW = Math.max(8, slot - 4);
                      const x = 5 + i * slot;
                      const barH = Math.max(3, Math.round((b.packets / maxBucketPackets) * 46));
                      return (
                        <g key={b.label + i}>
                          <rect x={x} y={50 - barH} width={barW} height={barH} rx={2} fill="#38BDF8" />
                          <title>{`${b.label}: ${b.packets} pkts (${formatBytes(b.bytes)})`}</title>
                        </g>
                      );
                    })}
                  </svg>
                </section>
              ) : null}

              {selectedCapture.summary.anomalies.length > 0 ? (
                <section className="rounded-lg border border-[#EAB308]/40 bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#EAB308]">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Heuristic Anomalies Detected ({selectedCapture.summary.anomalies.length})</span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {selectedCapture.summary.anomalies.map((a, idx) => (
                      <div key={idx} className="flex items-start gap-2.5">
                        <span
                          className={`font-mono uppercase text-[10px] mt-0.5 shrink-0 ${
                            a.severity === 'high'
                              ? 'text-[#EF4444]'
                              : a.severity === 'medium'
                                ? 'text-[#EAB308]'
                                : 'text-[#38BDF8]'
                          }`}
                        >
                          {a.severity}
                        </span>
                        <span className="font-medium text-[#18181B] dark:text-[#F5F5F5] shrink-0">{a.type}:</span>
                        <span className="text-[#71717A] dark:text-[#929292]">{a.detail}</span>
                      </div>
                    ))}
                  </div>
                </section>
              ) : (
                <div className="rounded-lg border border-[#22C55E]/30 bg-[#FFFFFF] dark:bg-[#121212] px-4 py-2.5 flex items-center gap-2 text-xs text-[#22C55E]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>No cleartext Basic auth, SYN scan bursts, or high-entropy port scan heuristics triggered.</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#E4E4E7]/60 dark:bg-[#121212] border border-[#E4E4E7] dark:border-[#202020]">
                {(
                  [
                    { id: 'packets', label: `Packet Dissector (${selectedCapture.packetCount})`, icon: Layers },
                    { id: 'flows', label: `Flows (${selectedCapture.summary.flows.length})`, icon: Activity },
                    { id: 'dns', label: `DNS (${selectedCapture.summary.dnsQueries.length})`, icon: Globe },
                    { id: 'tls', label: `TLS SNI (${selectedCapture.summary.tlsSniHosts.length})`, icon: Lock },
                    { id: 'http', label: `HTTP (${selectedCapture.summary.httpRequests.length})`, icon: Search },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                          : 'text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#38BDF8]' : ''}`} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {activeTab === 'packets' ? (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
                  <div className="p-3 border-b border-[#E4E4E7] dark:border-[#202020] flex flex-wrap items-center gap-2">
                    <div className="flex-1 min-w-[200px] flex items-center gap-2 px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717]">
                      <Search className="w-3.5 h-3.5 text-[#71717A] dark:text-[#929292]" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setPage(1);
                        }}
                        placeholder="Filter by IP, port, DNS query, TLS SNI, or packet info…"
                        className="w-full bg-transparent text-xs focus:outline-none"
                      />
                    </div>
                    <select
                      aria-label="Filter by protocol"
                      value={protocolFilter}
                      onChange={(e) => {
                        setProtocolFilter(e.target.value);
                        setPage(1);
                      }}
                      className="rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5 text-xs"
                    >
                      <option value="all">All Protocols</option>
                      {selectedCapture.summary.protocols.map((p) => (
                        <option key={p.protocol} value={p.protocol}>
                          {p.protocol} ({p.count})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="overflow-x-auto">
                    {loadingPackets ? (
                      <div className="p-8 text-center text-xs text-[#71717A] dark:text-[#929292]">Loading packets…</div>
                    ) : packets.length === 0 ? (
                      <div className="p-8 text-center text-xs text-[#71717A] dark:text-[#929292]">No packets match current filter.</div>
                    ) : (
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
                          <tr>
                            <th className="py-2 px-3 font-medium">#</th>
                            <th className="py-2 px-3 font-medium">Time (s)</th>
                            <th className="py-2 px-3 font-medium">Proto</th>
                            <th className="py-2 px-3 font-medium">Source</th>
                            <th className="py-2 px-3 font-medium">Destination</th>
                            <th className="py-2 px-3 font-medium">Len</th>
                            <th className="py-2 px-3 font-medium">Info</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono tabular-nums text-[11px]">
                          {packets.map((pkt) => (
                            <tr key={pkt.index} className="hover:bg-[#F4F4F5] dark:hover:bg-[#171717]">
                              <td className="py-2 px-3 text-[#71717A] dark:text-[#929292]">{pkt.index}</td>
                              <td className="py-2 px-3 text-[#71717A] dark:text-[#929292]">{pkt.timestampSec.toFixed(4)}</td>
                              <td className="py-2 px-3 text-[#38BDF8] font-medium">{pkt.protocol}</td>
                              <td className="py-2 px-3">
                                {pkt.srcIp}
                                {pkt.srcPort !== null ? `:${pkt.srcPort}` : ''}
                              </td>
                              <td className="py-2 px-3">
                                {pkt.dstIp}
                                {pkt.dstPort !== null ? `:${pkt.dstPort}` : ''}
                              </td>
                              <td className="py-2 px-3 text-[#71717A] dark:text-[#929292]">{pkt.length}</td>
                              <td className="py-2 px-3 font-sans text-xs text-[#18181B] dark:text-[#F5F5F5] max-w-md truncate">
                                {pkt.info}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  {totalPages > 1 ? (
                    <div className="px-4 py-2.5 border-t border-[#E4E4E7] dark:border-[#202020] flex items-center justify-between text-xs text-[#71717A] dark:text-[#929292]">
                      <span>
                        Page {page} of {totalPages} ({totalFiltered} packets)
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={page <= 1}
                          onClick={() => setPage((p) => Math.max(1, p - 1))}
                          className="px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] disabled:opacity-40 cursor-pointer"
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          disabled={page >= totalPages}
                          onClick={() => setPage((p) => p + 1)}
                          className="px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] disabled:opacity-40 cursor-pointer"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  ) : null}
                </section>
              ) : null}

              {activeTab === 'flows' ? (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Proto</th>
                        <th className="py-2.5 px-4 font-medium">Source</th>
                        <th className="py-2.5 px-4 font-medium">Destination</th>
                        <th className="py-2.5 px-4 font-medium">App Hint</th>
                        <th className="py-2.5 px-4 font-medium">Packets</th>
                        <th className="py-2.5 px-4 font-medium">Bytes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono tabular-nums text-[11px]">
                      {selectedCapture.summary.flows.map((f) => (
                        <tr key={f.key} className="hover:bg-[#F4F4F5] dark:hover:bg-[#171717]">
                          <td className="py-2 px-4 text-[#38BDF8]">{f.protocol}</td>
                          <td className="py-2 px-4">
                            {f.srcIp}
                            {f.srcPort !== null ? `:${f.srcPort}` : ''}
                          </td>
                          <td className="py-2 px-4">
                            {f.dstIp}
                            {f.dstPort !== null ? `:${f.dstPort}` : ''}
                          </td>
                          <td className="py-2 px-4 text-[#71717A] dark:text-[#929292]">{f.appHint}</td>
                          <td className="py-2 px-4">{f.packets}</td>
                          <td className="py-2 px-4">{formatBytes(f.bytes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ) : null}

              {activeTab === 'dns' ? (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-x-auto">
                  {selectedCapture.summary.dnsQueries.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#71717A] dark:text-[#929292]">
                      No DNS queries observed in this capture.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Query Domain</th>
                          <th className="py-2.5 px-4 font-medium">Type</th>
                          <th className="py-2.5 px-4 font-medium">Source IP</th>
                          <th className="py-2.5 px-4 font-medium">Count</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono tabular-nums text-[11px]">
                        {selectedCapture.summary.dnsQueries.map((d, i) => (
                          <tr key={`${d.query}-${i}`} className="hover:bg-[#F4F4F5] dark:hover:bg-[#171717]">
                            <td className="py-2 px-4 text-[#38BDF8]">{d.query}</td>
                            <td className="py-2 px-4">{d.qtype}</td>
                            <td className="py-2 px-4">{d.srcIp}</td>
                            <td className="py-2 px-4">{d.count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              ) : null}

              {activeTab === 'tls' ? (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-x-auto">
                  {selectedCapture.summary.tlsSniHosts.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#71717A] dark:text-[#929292]">
                      No TLS ClientHello SNI hostnames found in this capture.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Server Name (SNI)</th>
                          <th className="py-2.5 px-4 font-medium">Destination IP</th>
                          <th className="py-2.5 px-4 font-medium">Handshakes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono tabular-nums text-[11px]">
                        {selectedCapture.summary.tlsSniHosts.map((s, i) => (
                          <tr key={`${s.serverName}-${i}`} className="hover:bg-[#F4F4F5] dark:hover:bg-[#171717]">
                            <td className="py-2 px-4 text-[#22C55E]">{s.serverName}</td>
                            <td className="py-2 px-4">{s.dstIp}</td>
                            <td className="py-2 px-4">{s.count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              ) : null}

              {activeTab === 'http' ? (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-x-auto">
                  {selectedCapture.summary.httpRequests.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#71717A] dark:text-[#929292]">
                      No cleartext HTTP requests extracted in this capture.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Method</th>
                          <th className="py-2.5 px-4 font-medium">Host</th>
                          <th className="py-2.5 px-4 font-medium">Path</th>
                          <th className="py-2.5 px-4 font-medium">Client -&gt; Server</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono tabular-nums text-[11px]">
                        {selectedCapture.summary.httpRequests.map((h, i) => (
                          <tr key={i} className="hover:bg-[#F4F4F5] dark:hover:bg-[#171717]">
                            <td className="py-2 px-4 text-[#38BDF8]">{h.method}</td>
                            <td className="py-2 px-4">{h.host || '—'}</td>
                            <td className="py-2 px-4 truncate max-w-xs">{h.path}</td>
                            <td className="py-2 px-4 text-[#71717A] dark:text-[#929292]">
                              {h.srcIp} -&gt; {h.dstIp}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
