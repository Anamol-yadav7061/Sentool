import { useCallback, useEffect, useState } from 'react';
import {
  Trash2,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Download,
  Cpu,
  XCircle,
  CheckCircle2,
} from 'lucide-react';
import type { ActivityLog, SentoolTask } from '@/src/types/sentool';
import type {
  CustodyChainVerification,
  CustodyLedgerEntry,
  EvidenceVerifyResponse,
  JobsMetricsResponse,
} from '@/src/types/mediaOsint';
import { sentoolApi } from '@/src/services/api';
import { resolveApiUrl } from '@/src/core/apiConfig';
import { formatTimestamp, taskStatusColor } from '../format';

interface ActivityViewProps {
  onNotify: (title: string, tone: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
}

type ActivityTab = 'logs' | 'custody' | 'jobs';

export function ActivityView({ onNotify }: ActivityViewProps) {
  const [tab, setTab] = useState<ActivityTab>('logs');

  // Logs state
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [level, setLevel] = useState<'all' | 'info' | 'warning' | 'error'>('all');
  const [loadingLogs, setLoadingLogs] = useState(true);

  // Custody state
  const [custodyEntries, setCustodyEntries] = useState<CustodyLedgerEntry[]>([]);
  const [chainVerification, setChainVerification] = useState<CustodyChainVerification | null>(null);
  const [custodyFilter, setCustodyFilter] = useState('all');
  const [loadingCustody, setLoadingCustody] = useState(false);
  const [verifyType, setVerifyType] = useState<'vault' | 'visual' | 'media' | 'pcap'>('vault');
  const [verifyId, setVerifyId] = useState('');
  const [verifyResult, setVerifyResult] = useState<EvidenceVerifyResponse | null>(null);
  const [verifying, setVerifying] = useState(false);

  // Background jobs state
  const [metrics, setMetrics] = useState<JobsMetricsResponse | null>(null);
  const [tasks, setTasks] = useState<SentoolTask[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(false);

  const loadLogs = useCallback(async (lvl: string) => {
    setLoadingLogs(true);
    try {
      const res = await sentoolApi.activity(lvl);
      setLogs(res.logs);
    } catch (err) {
      onNotify('Failed to load activity logs', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingLogs(false);
    }
  }, [onNotify]);

  const loadCustody = useCallback(async (typeFilter: string) => {
    setLoadingCustody(true);
    try {
      const res = await sentoolApi.evidenceLedger(typeFilter, 120);
      setChainVerification(res.verification);
      setCustodyEntries(res.entries);
    } catch (err) {
      onNotify('Failed to load custody ledger', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingCustody(false);
    }
  }, [onNotify]);

  const loadJobs = useCallback(async () => {
    setLoadingJobs(true);
    try {
      const [mRes, tRes] = await Promise.all([sentoolApi.jobsMetrics(), sentoolApi.tasks()]);
      setMetrics(mRes);
      setTasks(tRes.tasks);
    } catch (err) {
      onNotify('Failed to load job queue metrics', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingJobs(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadLogs(level);
  }, [level, loadLogs]);

  useEffect(() => {
    if (tab === 'custody') void loadCustody(custodyFilter);
    else if (tab === 'jobs') void loadJobs();
  }, [tab, custodyFilter, loadCustody, loadJobs]);

  const handleClearLogs = async () => {
    try {
      await sentoolApi.clearActivity();
      onNotify('Activity log cleared', 'success');
      void loadLogs(level);
    } catch (err) {
      onNotify('Could not clear logs', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleVerifyDiskAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = verifyId.trim();
    if (!id) return;
    setVerifying(true);
    try {
      const res = await sentoolApi.verifyEvidence(verifyType, id);
      setVerifyResult(res);
      onNotify(
        res.verified ? 'Disk SHA-256 verified' : 'Integrity mismatch or missing',
        res.verified ? 'success' : 'error',
        res.fileName
      );
      void loadCustody(custodyFilter);
    } catch (err) {
      onNotify('Verification failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setVerifying(false);
    }
  };

  const handleCancelTask = async (taskId: string) => {
    try {
      await sentoolApi.cancelTask(taskId);
      onNotify('Task cancelled', 'warning', taskId);
      void loadJobs();
    } catch (err) {
      onNotify('Cancel failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            Audit Logs, Custody &amp; Job Queue
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Inspect persistent SQLite audit logs, tamper-evident hash-chained evidence custody, and live background worker limits.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (tab === 'logs') void loadLogs(level);
              else if (tab === 'custody') void loadCustody(custodyFilter);
              else void loadJobs();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          {tab === 'logs' ? (
            <button
              type="button"
              onClick={() => void handleClearLogs()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs font-medium text-[#EF4444] hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear log
            </button>
          ) : null}
        </div>
      </div>

      {/* Primary Workspace Tabs */}
      <div className="inline-flex flex-wrap items-center p-1 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] gap-1">
        {(
          [
            { id: 'logs', label: 'Audit Activity' },
            { id: 'custody', label: 'Evidence Custody Ledger' },
            { id: 'jobs', label: 'Background Jobs' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              tab === item.id
                ? 'bg-[#E4E4E7] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                : 'text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB 1: AUDIT LOGS */}
      {tab === 'logs' ? (
        <>
          <div className="inline-flex items-center p-1 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212]">
            {(['all', 'info', 'warning', 'error'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevel(lvl)}
                className={`px-3 py-1 rounded-md text-xs font-medium capitalize cursor-pointer ${
                  level === lvl
                    ? 'bg-[#E4E4E7] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                    : 'text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>

          <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-x-auto">
            {loadingLogs ? (
              <div className="p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">Loading logs…</div>
            ) : logs.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">
                No log entries match the selected severity filter.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Timestamp</th>
                    <th className="py-2.5 px-4 font-medium">Level</th>
                    <th className="py-2.5 px-4 font-medium">Category</th>
                    <th className="py-2.5 px-4 font-medium">Event</th>
                    <th className="py-2.5 px-4 font-medium">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#F4F4F5] dark:hover:bg-[#171717]">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#71717A] dark:text-[#929292] whitespace-nowrap">
                        {formatTimestamp(log.createdAt)}
                      </td>
                      <td
                        className={`py-2.5 px-4 font-medium capitalize whitespace-nowrap ${
                          log.level === 'error'
                            ? 'text-[#EF4444]'
                            : log.level === 'warning'
                              ? 'text-[#EAB308]'
                              : 'text-[#38BDF8]'
                        }`}
                      >
                        {log.level}
                      </td>
                      <td className="py-2.5 px-4 text-[#71717A] dark:text-[#929292] whitespace-nowrap">{log.category}</td>
                      <td className="py-2.5 px-4 font-medium text-[#18181B] dark:text-[#F5F5F5]">{log.event}</td>
                      <td className="py-2.5 px-4 text-[#71717A] dark:text-[#929292]">{log.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      ) : null}

      {/* TAB 2: TAMPER-EVIDENT EVIDENCE CUSTODY LEDGER */}
      {tab === 'custody' ? (
        <div className="space-y-4">
          {chainVerification ? (
            <section
              className={`rounded-lg border p-4 flex flex-wrap items-center justify-between gap-3 text-xs ${
                chainVerification.chainValid
                  ? 'border-[#22C55E]/40 bg-[#FFFFFF] dark:bg-[#121212]'
                  : 'border-[#EF4444]/60 bg-[#FFFFFF] dark:bg-[#121212]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {chainVerification.chainValid ? (
                  <ShieldCheck className="w-5 h-5 text-[#22C55E] shrink-0" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-[#EF4444] shrink-0" />
                )}
                <div>
                  <p className="font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                    {chainVerification.chainValid
                      ? `Custody Chain Intact (${chainVerification.totalEntries} verified entries)`
                      : `Custody Chain Tampering Detected at seq #${chainVerification.brokenAtSeq}`}
                  </p>
                  <p className="font-mono text-[11px] text-[#71717A] dark:text-[#929292] mt-0.5">
                    {chainVerification.reason || 'Every entry SHA-256 link verified sequentially from GENESIS.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={resolveApiUrl('/api/evidence/export?format=json')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8]"
                >
                  <Download className="w-3.5 h-3.5" />
                  JSON
                </a>
                <a
                  href={resolveApiUrl('/api/evidence/export?format=csv')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8]"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </a>
              </div>
            </section>
          ) : null}

          {/* Disk SHA-256 Verifier */}
          <form
            onSubmit={handleVerifyDiskAsset}
            className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-[#18181B] dark:text-[#F5F5F5]">
                Verify Stored Evidence File Against On-Disk SHA-256
              </span>
              <span className="text-[11px] text-[#71717A] dark:text-[#929292]">
                Click any Evidence ID below to populate or paste directly
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Evidence type"
                value={verifyType}
                onChange={(e) => setVerifyType(e.target.value as 'vault' | 'visual' | 'media' | 'pcap')}
                className="rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5"
              >
                <option value="vault">Vault File</option>
                <option value="visual">Visual Image</option>
                <option value="media">Media Video</option>
                <option value="pcap">PCAP Capture</option>
              </select>
              <input
                type="text"
                value={verifyId}
                onChange={(e) => setVerifyId(e.target.value)}
                placeholder="Evidence ID (e.g. fil-xxxxxxxx, vis-..., med-..., pcap-...)"
                className="flex-1 min-w-[220px] rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5 font-mono"
              />
              <button
                type="submit"
                disabled={verifying || !verifyId.trim()}
                className="px-3.5 py-1.5 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer disabled:opacity-50"
              >
                {verifying ? 'Verifying…' : 'Verify SHA-256'}
              </button>
            </div>
            {verifyResult ? (
              <div
                className={`p-2.5 rounded border font-mono text-[11px] flex items-start gap-2 ${
                  verifyResult.verified
                    ? 'border-[#22C55E]/40 text-[#22C55E]'
                    : 'border-[#EF4444]/40 text-[#EF4444]'
                }`}
              >
                {verifyResult.verified ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div>
                  <p>
                    {verifyResult.fileName} ({verifyResult.evidenceId}) —{' '}
                    {verifyResult.verified ? 'DISK CHECKSUM MATCHED' : 'INTEGRITY MISMATCH / MISSING'}
                  </p>
                  <p className="text-[#71717A] dark:text-[#929292]">
                    Expected: {verifyResult.expectedSha256} · Actual: {verifyResult.actualSha256 || 'MISSING'}
                  </p>
                </div>
              </div>
            ) : null}
          </form>

          {/* Filter strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'vault', 'visual', 'media', 'pcap', 'dataset'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setCustodyFilter(t)}
                className={`px-2.5 py-1 rounded text-xs capitalize border cursor-pointer ${
                  custodyFilter === t
                    ? 'border-[#38BDF8] text-[#38BDF8] bg-[#38BDF8]/10 font-medium'
                    : 'border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-x-auto">
            {loadingCustody ? (
              <div className="p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">Loading custody chain…</div>
            ) : custodyEntries.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">
                No evidence custody events recorded yet. Upload a Vault file, Image, Video, PCAP, or Dataset to start the chain.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Seq</th>
                    <th className="py-2.5 px-3 font-medium">Action</th>
                    <th className="py-2.5 px-3 font-medium">Evidence</th>
                    <th className="py-2.5 px-3 font-medium">SHA-256</th>
                    <th className="py-2.5 px-3 font-medium">Chain Entry Hash</th>
                    <th className="py-2.5 px-3 font-medium">Detail</th>
                    <th className="py-2.5 px-3 font-medium">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono text-[11px]">
                  {custodyEntries.map((e) => (
                    <tr key={e.seq} className="hover:bg-[#F4F4F5] dark:hover:bg-[#171717]">
                      <td className="py-2 px-3 text-[#71717A] dark:text-[#929292]">#{e.seq}</td>
                      <td
                        className={`py-2 px-3 uppercase font-medium ${
                          e.action === 'deleted'
                            ? 'text-[#EF4444]'
                            : e.action === 'verified'
                              ? 'text-[#22C55E]'
                              : 'text-[#38BDF8]'
                        }`}
                      >
                        {e.action}
                      </td>
                      <td className="py-2 px-3 font-sans text-xs">
                        <span className="font-mono text-[#71717A] dark:text-[#929292]">[{e.evidenceType}] </span>
                        {['vault', 'visual', 'media', 'pcap'].includes(e.evidenceType) ? (
                          <button
                            type="button"
                            onClick={() => {
                              setVerifyType(e.evidenceType as 'vault' | 'visual' | 'media' | 'pcap');
                              setVerifyId(e.evidenceId);
                            }}
                            className="text-[#38BDF8] hover:underline cursor-pointer text-left"
                            title="Populate SHA-256 disk verifier"
                          >
                            {e.fileName} ({e.evidenceId})
                          </button>
                        ) : (
                          <span>
                            {e.fileName} ({e.evidenceId})
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-[#71717A] dark:text-[#929292]">{e.sha256.slice(0, 14)}…</td>
                      <td className="py-2 px-3 text-[#22C55E]">{e.entryHash.slice(0, 14)}…</td>
                      <td className="py-2 px-3 font-sans text-xs text-[#71717A] dark:text-[#929292]">{e.detail}</td>
                      <td className="py-2 px-3 text-[#71717A] dark:text-[#929292] whitespace-nowrap">
                        {formatTimestamp(e.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : null}

      {/* TAB 3: BACKGROUND JOB MANAGEMENT */}
      {tab === 'jobs' ? (
        <div className="space-y-4">
          {metrics ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5">
                <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Running Tasks</p>
                <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {metrics.running} / {metrics.maxConcurrent}
                </p>
              </div>
              <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5">
                <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Queued Tasks</p>
                <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {metrics.queued} / {metrics.maxQueueDepth}
                </p>
              </div>
              <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5">
                <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Task Timeout</p>
                <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {Math.round(metrics.taskTimeoutMs / 1000)}s
                </p>
              </div>
              <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5">
                <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Whisper Jobs</p>
                <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                  {metrics.whisper.running} / {metrics.whisper.maxConcurrent}
                </p>
              </div>
            </div>
          ) : null}

          <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-x-auto">
            {loadingJobs ? (
              <div className="p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">Loading background tasks…</div>
            ) : tasks.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#71717A] dark:text-[#929292] flex flex-col items-center gap-2">
                <Cpu className="w-6 h-6 text-[#38BDF8]" />
                <span>No background tasks executed yet. Run any tool from Tool Explorer to enqueue tasks.</span>
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A] dark:text-[#929292]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Task ID</th>
                    <th className="py-2.5 px-4 font-medium">Tool</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium">Progress</th>
                    <th className="py-2.5 px-4 font-medium">Created</th>
                    <th className="py-2.5 px-4 font-medium">Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                  {tasks.map((t) => (
                    <tr key={t.id} className="hover:bg-[#F4F4F5] dark:hover:bg-[#171717]">
                      <td className="py-2.5 px-4 font-mono text-[11px]">{t.id}</td>
                      <td className="py-2.5 px-4 font-medium">{t.toolName}</td>
                      <td className={`py-2.5 px-4 font-mono uppercase ${taskStatusColor(t.status)}`}>{t.status}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{t.progress}%</td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-[#71717A] dark:text-[#929292]">
                        {formatTimestamp(t.createdAt)}
                      </td>
                      <td className="py-2.5 px-4">
                        {t.status === 'queued' || t.status === 'running' ? (
                          <button
                            type="button"
                            onClick={() => void handleCancelTask(t.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#EF4444]/60 text-[#EF4444] text-[11px] cursor-pointer"
                          >
                            <XCircle className="w-3 h-3" />
                            Cancel
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#71717A] dark:text-[#929292]">Done</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
