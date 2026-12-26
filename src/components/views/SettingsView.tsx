import { useCallback, useEffect, useState } from 'react';
import {
  Save,
  Trash2,
  Shield,
  KeyRound,
  RotateCw,
  Ban,
  DatabaseBackup,
  CheckCircle2,
  Download,
} from 'lucide-react';
import type {
  AuthStatusResponse,
  CacheStats,
  HealthInfo,
  RemoteAccessToken,
  SearchProvider,
} from '@/src/types/sentool';
import { sentoolApi } from '@/src/services/api';
import { downloadAuthenticated, getRemoteBearerToken, setRemoteBearerToken } from '@/src/services/authToken';
import { formatBytes, formatRelativeTime } from '../format';

interface SettingsViewProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  health: HealthInfo | null;
  onNotify: (title: string, tone: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
  onDataChanged: () => void;
}

export function SettingsView({ theme, onToggleTheme, health, onNotify, onDataChanged }: SettingsViewProps) {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [providers, setProviders] = useState<SearchProvider[]>([]);
  const [cache, setCache] = useState<CacheStats | null>(null);
  const [saving, setSaving] = useState(false);

  // Remote Auth & Tokens
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [tokens, setTokens] = useState<RemoteAccessToken[]>([]);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [mintLabel, setMintLabel] = useState('Remote Operator');
  const [mintTtl, setMintTtl] = useState('24');
  const [mintScope, setMintScope] = useState<'operator' | 'readonly'>('operator');
  const [revealedToken, setRevealedToken] = useState<string | null>(null);

  // Backup Verification
  const [backupReport, setBackupReport] = useState<Awaited<ReturnType<typeof sentoolApi.verifyBackup>> | null>(null);
  const [verifyingBackup, setVerifyingBackup] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [sRes, pRes, cRes, aRes, tRes] = await Promise.all([
        sentoolApi.settings(),
        sentoolApi.providers(),
        sentoolApi.cacheStats(),
        sentoolApi.authStatus(),
        sentoolApi.listTokens(),
      ]);
      setSettings(sRes.settings);
      setProviders(pRes.providers);
      setCache(cRes.stats);
      setAuthStatus(aRes);
      setTokens(tRes.tokens);
    } catch (err) {
      onNotify('Failed to load settings', 'error', err instanceof Error ? err.message : undefined);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await sentoolApi.saveSettings({
        offlineMode: settings.offlineMode || 'auto',
        defaultSearchScope: settings.defaultSearchScope || 'hybrid',
        logRetentionDays: settings.logRetentionDays || '30',
        theme,
      });
      setSettings(res.settings);
      onNotify('Settings saved', 'success', 'Persisted to SQLite database.');
    } catch (err) {
      onNotify('Save failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleClearCache = async () => {
    try {
      await sentoolApi.clearCache();
      await loadAll();
      onDataChanged();
      onNotify('Cache cleared', 'success', 'Completed task history pruned and database vacuumed.');
    } catch (err) {
      onNotify('Cache clear failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleUpdateProvider = async (prov: SearchProvider, patch: { enabled?: boolean; endpointUrl?: string }) => {
    try {
      const res = await sentoolApi.updateProvider(prov.id, patch);
      setProviders((prev) => prev.map((p) => (p.id === prov.id ? res.provider : p)));
      onNotify('Provider updated', 'success', `${res.provider.name}: ${res.provider.status}`);
    } catch (err) {
      onNotify('Invalid provider update', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleSetPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await sentoolApi.configurePasscode({ passcode: passcodeInput });
      setPasscodeInput('');
      if (res.plainTextToken) setRevealedToken(res.plainTextToken);
      await loadAll();
      onNotify('Remote access passcode enabled', 'success', 'Non-loopback requests now require Bearer authentication.');
    } catch (err) {
      onNotify('Passcode update failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDisablePasscode = async () => {
    try {
      await sentoolApi.configurePasscode({ disable: true });
      await loadAll();
      onNotify('Operator passcode cleared', 'warning');
    } catch (err) {
      onNotify('Failed to clear passcode', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleMintToken = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await sentoolApi.mintToken(mintLabel.trim() || 'Remote Session', Number(mintTtl) || 24, mintScope);
      setRevealedToken(res.plainTextToken);
      await loadAll();
      onNotify('Remote access token minted', 'success', `${res.token.label} (${res.token.scope})`);
    } catch (err) {
      onNotify('Token mint failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleRotateToken = async (id: string) => {
    try {
      const res = await sentoolApi.rotateToken(id, 24);
      setRevealedToken(res.plainTextToken);
      await loadAll();
      onNotify('Token rotated', 'success', 'Previous token immediately revoked.');
    } catch (err) {
      onNotify('Rotation failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleRevokeToken = async (id: string) => {
    try {
      await sentoolApi.revokeToken(id);
      await loadAll();
      onNotify('Token revoked', 'warning');
    } catch (err) {
      onNotify('Revocation failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleVerifyBackup = async () => {
    setVerifyingBackup(true);
    try {
      const rep = await sentoolApi.verifyBackup();
      setBackupReport(rep);
      onNotify(
        rep.sqliteHealthy && rep.custody.chainValid ? 'Database & custody verified OK' : 'Integrity issue flagged',
        rep.sqliteHealthy && rep.custody.chainValid ? 'success' : 'error'
      );
    } catch (err) {
      onNotify('Verification failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setVerifyingBackup(false);
    }
  };

  const handleDownloadSnapshot = async () => {
    try {
      await downloadAuthenticated('/api/backup/export', `sentool-backup-${Date.now()}.sqlite`);
      onNotify('Verified SQLite snapshot downloaded', 'success');
    } catch (err) {
      onNotify('Backup download failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">Settings</h1>
        <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
          Configure appearance, offline behavior, remote Bearer token security, SQLite backups, and search provider endpoints.
        </p>
      </div>

      {/* Remote Access Security & Token Lifecycle */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E4E4E7] dark:border-[#202020]">
          <div className="flex items-start gap-2.5">
            <Shield className="w-5 h-5 text-[#38BDF8] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                Localhost Open Access &amp; Remote Bearer Token Security
              </h2>
              <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
                Open on localhost by default; when a passcode or <span className="font-mono">SENTOOL_ACCESS_TOKEN</span> is active, remote clients must present a revocable <span className="font-mono">st_</span> Bearer token stored strictly in memory.
              </p>
            </div>
          </div>
          {authStatus ? (
            <div className="font-mono text-[11px] text-right shrink-0">
              <div className={authStatus.protected ? 'text-[#22C55E]' : 'text-[#EAB308]'}>
                {authStatus.protected ? 'Remote Auth Protected' : 'Open (No Remote Secret)'}
              </div>
              <div className="text-[#71717A]">
                {authStatus.isLoopback ? 'Loopback Session' : 'Remote Origin'} · Active Tokens: {authStatus.activeDbTokens}
              </div>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
          <form onSubmit={handleSetPasscode} className="space-y-2.5">
            <label className="block font-medium">Configure / Rotate Operator Passcode (min 8 chars)</label>
            <div className="flex gap-2">
              <input
                type="password"
                minLength={8}
                required
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder="Enter new operator passcode…"
                className="flex-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-1.5 font-mono"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer whitespace-nowrap"
              >
                Enable Passcode
              </button>
              {authStatus?.passcodeConfigured ? (
                <button
                  type="button"
                  onClick={() => void handleDisablePasscode()}
                  className="px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] text-[#EF4444] cursor-pointer"
                >
                  Clear
                </button>
              ) : null}
            </div>
          </form>

          <form onSubmit={handleMintToken} className="space-y-2.5">
            <label className="block font-medium">Mint Remote Access Token</label>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={mintLabel}
                onChange={(e) => setMintLabel(e.target.value)}
                placeholder="Token label"
                className="flex-1 min-w-[120px] rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-2.5 py-1.5"
              />
              <select
                aria-label="Token scope"
                value={mintScope}
                onChange={(e) => setMintScope(e.target.value as 'operator' | 'readonly')}
                className="rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-2 py-1.5"
              >
                <option value="operator">operator</option>
                <option value="readonly">readonly</option>
              </select>
              <input
                type="number"
                min={1}
                max={720}
                value={mintTtl}
                onChange={(e) => setMintTtl(e.target.value)}
                title="TTL Hours"
                className="w-20 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-2 py-1.5 font-mono"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#18181B] dark:bg-[#F5F5F5] text-[#FFFFFF] dark:text-[#080808] font-semibold cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Mint Token
              </button>
            </div>
          </form>
        </div>

        {revealedToken ? (
          <div className="rounded border border-[#22C55E]/40 bg-[#22C55E]/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="font-mono break-all">
              <span className="text-[#22C55E] font-semibold">One-Time Token: </span>
              {revealedToken}
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setRemoteBearerToken(revealedToken);
                  onNotify('Loaded Bearer token into memory', 'success');
                }}
                className="px-2.5 py-1 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer"
              >
                Use in Current Tab
              </button>
              <button
                type="button"
                onClick={() => setRevealedToken(null)}
                className="px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : null}

        {getRemoteBearerToken() ? (
          <div className="flex items-center justify-between text-xs text-[#22C55E]">
            <span>Active remote Bearer token loaded in memory for this session.</span>
            <button
              type="button"
              onClick={() => {
                setRemoteBearerToken('');
                onNotify('Cleared in-memory session token', 'info');
              }}
              className="text-[#EF4444] hover:underline cursor-pointer"
            >
              Lock Session
            </button>
          </div>
        ) : null}

        {tokens.length > 0 ? (
          <div className="overflow-x-auto border border-[#E4E4E7] dark:border-[#202020] rounded">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E4E4E7] dark:border-[#202020] text-[#71717A]">
                <tr>
                  <th className="py-2 px-3">Label</th>
                  <th className="py-2 px-3">Prefix</th>
                  <th className="py-2 px-3">Scope</th>
                  <th className="py-2 px-3">Expires</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#202020] font-mono text-[11px]">
                {tokens.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 px-3 font-sans font-medium">{t.label}</td>
                    <td className="py-2 px-3">{t.tokenPrefix}…</td>
                    <td className="py-2 px-3">{t.scope}</td>
                    <td className="py-2 px-3">{formatRelativeTime(t.expiresAt)}</td>
                    <td className={`py-2 px-3 ${t.active ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                      {t.revokedAt ? 'Revoked' : t.expired ? 'Expired' : 'Active'}
                    </td>
                    <td className="py-2 px-3 text-right space-x-2">
                      {t.active ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleRotateToken(t.id)}
                            className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline cursor-pointer"
                          >
                            <RotateCw className="w-3 h-3" /> Rotate
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRevokeToken(t.id)}
                            className="inline-flex items-center gap-1 text-[#EF4444] hover:underline cursor-pointer"
                          >
                            <Ban className="w-3 h-3" /> Revoke
                          </button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {/* General settings */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">Appearance</h2>
            <p className="text-xs text-[#71717A] dark:text-[#929292]">Switch between Dark (#080808) and Light (#F4F4F5) palettes.</p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="px-3.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer capitalize"
          >
            Current: {theme}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#E4E4E7] dark:border-[#202020]">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium">Offline Mode</label>
            <select
              value={settings.offlineMode || 'auto'}
              onChange={(e) => setSettings({ ...settings, offlineMode: e.target.value })}
              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-sm"
            >
              <option value="auto">Auto-detect connectivity</option>
              <option value="offline">Force local-only mode</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium">Default Search Scope</label>
            <select
              value={settings.defaultSearchScope || 'hybrid'}
              onChange={(e) => setSettings({ ...settings, defaultSearchScope: e.target.value })}
              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-sm"
            >
              <option value="local">Local index only</option>
              <option value="hybrid">Hybrid (Local + configured)</option>
              <option value="online">Online providers only</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium">Log Retention (days)</label>
            <input
              type="number"
              min={1}
              max={365}
              value={settings.logRetentionDays || '30'}
              onChange={(e) => setSettings({ ...settings, logRetentionDays: e.target.value })}
              className="w-full rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-3 py-2 text-sm font-mono tabular-nums"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer disabled:opacity-60"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving…' : 'Save Preferences'}
        </button>
      </section>

      {/* Local backend & Verified SQLite Backup */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">Localhost Backend &amp; SQLite Backup</h2>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-[#71717A] dark:text-[#929292]">Bound Address</dt>
              <dd className="font-mono tabular-nums">
                {health ? `${health.boundHost}:${health.boundPort}` : 'Unavailable'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#71717A] dark:text-[#929292]">Database Engine</dt>
              <dd className="font-mono">{health?.database.engine || 'SQLite WAL'}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-2 pt-2 border-t border-[#E4E4E7] dark:border-[#202020]">
            <button
              type="button"
              onClick={() => void handleVerifyBackup()}
              disabled={verifyingBackup}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] text-xs font-medium cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E]" />
              {verifyingBackup ? 'Checking…' : 'Verify DB & Custody'}
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadSnapshot()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer"
            >
              <DatabaseBackup className="w-3.5 h-3.5" />
              <Download className="w-3 h-3" />
              Export SQLite Backup
            </button>
          </div>
          {backupReport ? (
            <div className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-2.5 font-mono text-[11px] space-y-0.5">
              <div>SQLite PRAGMA integrity_check: {backupReport.sqliteIntegrity}</div>
              <div>
                Custody Ledger: {backupReport.custody.chainValid ? 'VALID' : 'BROKEN'} ({backupReport.custody.totalEntries} entries)
              </div>
              <div>DB Size: {formatBytes(backupReport.dbBytes)}</div>
            </div>
          ) : null}
        </div>

        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">Storage &amp; Cache Management</h2>
          {cache ? (
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-[#71717A] dark:text-[#929292]">SQLite File Size</dt>
                <dd className="font-mono tabular-nums">{formatBytes(cache.sqliteBytes)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#71717A] dark:text-[#929292]">Vault Storage ({cache.vaultFiles} files)</dt>
                <dd className="font-mono tabular-nums">{formatBytes(cache.vaultBytes)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#71717A] dark:text-[#929292]">Tasks / Logs / Index Rows</dt>
                <dd className="font-mono tabular-nums">
                  {cache.taskRows} / {cache.activityRows} / {cache.indexRows}
                </dd>
              </div>
            </dl>
          ) : null}
          <button
            type="button"
            onClick={() => void handleClearCache()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs font-medium text-[#EF4444] hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Prune Finished Tasks &amp; Vacuum DB
          </button>
        </div>
      </section>

      {/* Search provider registry */}
      <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E4E7] dark:border-[#202020]">
          <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">Search Provider Registry</h2>
          <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
            Register HTTPS endpoints for online search connectors. Private and loopback URLs are blocked by policy.
          </p>
        </div>
        <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
          {providers.map((prov) => (
            <ProviderRow key={prov.id} provider={prov} onUpdate={handleUpdateProvider} />
          ))}
        </div>
      </section>
    </div>
  );
}

function ProviderRow({
  provider,
  onUpdate,
}: {
  provider: SearchProvider;
  onUpdate: (prov: SearchProvider, patch: { enabled?: boolean; endpointUrl?: string }) => Promise<void>;
}) {
  const [url, setUrl] = useState(provider.endpointUrl);

  return (
    <div className="px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">{provider.name}</p>
        <p className="text-xs text-[#71717A] dark:text-[#929292]">
          {provider.modality} · {provider.scope} ·{' '}
          <span className={provider.status === 'ready' ? 'text-[#22C55E]' : 'text-[#EAB308]'}>{provider.status}</span>
          {' · '}
          {provider.note}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://api.example.com"
          className="w-52 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/50 dark:bg-[#0D0D0D] px-2.5 py-1.5 text-xs font-mono"
        />
        <button
          type="button"
          onClick={() => void onUpdate(provider, { endpointUrl: url, enabled: Boolean(url.trim()) })}
          className="px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer whitespace-nowrap"
        >
          Save
        </button>
      </div>
    </div>
  );
}
