import { useEffect, useState } from 'react';
import { Plus, Play, Trash2, Puzzle, ArrowUpCircle, BookOpen } from 'lucide-react';
import type { PermissionId, PluginSdkInfo, SentoolPlugin } from '@/src/types/sentool';
import { sentoolApi } from '@/src/services/api';
import { PERMISSION_CATALOG } from '@/src/core/permissions';
import { runtimeLabel } from '../format';

interface PluginsViewProps {
  onNotify: (title: string, tone: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
  onDataChanged: () => void;
}

const TRANSFORM_OPTIONS = [
  { value: 'extract-iocs', label: 'IOC Extractor (IPs, Domains, URLs, Emails, Hashes)' },
  { value: 'hash-bundle', label: 'Hash Bundle (MD5, SHA-1, SHA-256, SHA-512)' },
  { value: 'base64-encode', label: 'Base64 Encode' },
  { value: 'base64-decode', label: 'Base64 Decode' },
  { value: 'cidr-summary', label: 'IPv4 CIDR Subnet Summary' },
  { value: 'regex-filter', label: 'Custom Regex Match Filter' },
];

export function PluginsView({ onNotify, onDataChanged }: PluginsViewProps) {
  const [plugins, setPlugins] = useState<SentoolPlugin[]>([]);
  const [sdkInfo, setSdkInfo] = useState<PluginSdkInfo | null>(null);
  const [tab, setTab] = useState<'plugins' | 'sdk'>('plugins');
  const [loading, setLoading] = useState(true);

  // Install plugin form
  const [showInstaller, setShowInstaller] = useState(false);
  const [name, setName] = useState('');
  const [author, setAuthor] = useState('Local Operator');
  const [version, setVersion] = useState('1.0.0');
  const [minVersion, setMinVersion] = useState('1.0.0');
  const [depsRaw, setDepsRaw] = useState('');
  const [changelog, setChangelog] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<'local-transform' | 'local-http-worker'>('local-transform');
  const [transform, setTransform] = useState('extract-iocs');
  const [workerUrl, setWorkerUrl] = useState('http://127.0.0.1:8080/run');
  const [inputHint, setInputHint] = useState('');
  const [selectedPerms, setSelectedPerms] = useState<PermissionId[]>([]);
  const [installing, setInstalling] = useState(false);

  // Version Update state
  const [updatingPluginId, setUpdatingPluginId] = useState<string | null>(null);
  const [nextVersion, setNextVersion] = useState('1.1.0');
  const [nextChangelog, setNextChangelog] = useState('');

  // Plugin Runner state
  const [activePluginId, setActivePluginId] = useState<string | null>(null);
  const [runInput, setRunInput] = useState('');
  const [runPattern, setRunPattern] = useState('');
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<{ pluginId: string; output: Record<string, unknown>; executedAt: string } | null>(
    null
  );

  useEffect(() => {
    Promise.all([sentoolApi.plugins(), sentoolApi.pluginSdk()])
      .then(([pRes, sRes]) => {
        setPlugins(pRes.plugins);
        setSdkInfo(sRes);
      })
      .catch((err) => onNotify('Failed to load plugins', 'error', err instanceof Error ? err.message : undefined))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggle = async (plugin: SentoolPlugin) => {
    try {
      const res = await sentoolApi.togglePlugin(plugin.id, !plugin.enabled);
      setPlugins((prev) => prev.map((p) => (p.id === plugin.id ? res.plugin : p)));
      onDataChanged();
      onNotify(
        `${res.plugin.enabled ? 'Enabled' : 'Disabled'} ${res.plugin.name}`,
        res.plugin.enabled ? 'success' : 'info'
      );
    } catch (err) {
      onNotify('Update failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleInstall = async (e: React.FormEvent) => {
    e.preventDefault();
    setInstalling(true);
    try {
      const dependencies = depsRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await sentoolApi.installPlugin({
        name,
        author,
        version,
        minVersion,
        dependencies,
        changelog,
        description,
        kind,
        transform: kind === 'local-transform' ? transform : undefined,
        workerUrl: kind === 'local-http-worker' ? workerUrl : undefined,
        permissions: selectedPerms,
        inputHint,
      });
      setPlugins((prev) => [res.plugin, ...prev]);
      setShowInstaller(false);
      setName('');
      setDescription('');
      setInputHint('');
      setDepsRaw('');
      setChangelog('');
      setSelectedPerms([]);
      onDataChanged();
      onNotify('Plugin installed', 'success', `${res.plugin.name} v${res.plugin.version} registered.`);
    } catch (err) {
      onNotify('Install failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setInstalling(false);
    }
  };

  const handleVersionUpdate = async (e: React.FormEvent, pluginId: string) => {
    e.preventDefault();
    try {
      const res = await sentoolApi.updatePlugin(pluginId, {
        version: nextVersion.trim(),
        changelog: nextChangelog.trim(),
      });
      setPlugins((prev) => prev.map((p) => (p.id === pluginId ? res.plugin : p)));
      setUpdatingPluginId(null);
      setNextChangelog('');
      onDataChanged();
      onNotify('Plugin updated', 'success', `${res.plugin.name} -> v${res.plugin.version}`);
    } catch (err) {
      onNotify('Version update failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePluginId) return;
    setRunning(true);
    try {
      const res = await sentoolApi.executePlugin(activePluginId, {
        input: runInput,
        pattern: runPattern,
      });
      setRunResult({ pluginId: res.pluginId, output: res.result, executedAt: res.executedAt });
      onNotify('Plugin executed', 'success', res.pluginId);
    } catch (err) {
      onNotify('Execution blocked', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setRunning(false);
    }
  };

  const handleDelete = async (plugin: SentoolPlugin) => {
    try {
      await sentoolApi.deletePlugin(plugin.id);
      setPlugins((prev) => prev.filter((p) => p.id !== plugin.id));
      if (activePluginId === plugin.id) setActivePluginId(null);
      onDataChanged();
      onNotify('Custom plugin uninstalled', 'info', plugin.name);
    } catch (err) {
      onNotify('Uninstall failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const activePlugin = plugins.find((p) => p.id === activePluginId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            Plugin Ecosystem &amp; SDK
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Permission-isolated declarative transforms and SSRF-guarded HTTP workers with version checks, changelogs, and SDK documentation.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#E4E4E7]/60 dark:bg-[#121212] border border-[#E4E4E7] dark:border-[#202020]">
            <button
              type="button"
              onClick={() => setTab('plugins')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                tab === 'plugins' ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]' : 'text-[#71717A]'
              }`}
            >
              Installed ({plugins.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('sdk')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer inline-flex items-center gap-1 ${
                tab === 'sdk' ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]' : 'text-[#71717A]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Plugin SDK
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setTab('plugins');
              setShowInstaller((s) => !s);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{showInstaller ? 'Close Installer' : 'Install Manifest'}</span>
          </button>
        </div>
      </div>

      {tab === 'sdk' && sdkInfo ? (
        <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-6 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">SENTOOL Plugin SDK ({sdkInfo.sdkVersion})</h2>
            <span className="font-mono text-[#38BDF8]">Platform Core v{sdkInfo.platformVersion}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <p className="font-medium">Permission Isolation Guarantees</p>
              <ul className="list-disc pl-5 space-y-1 text-[#71717A] dark:text-[#929292]">
                {sdkInfo.isolationModel.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
            </div>
            <div className="space-y-2">
              <p className="font-medium">Allowed Permissions &amp; Pipelines</p>
              <p className="font-mono text-[11px] text-[#38BDF8]">{sdkInfo.allowedPermissions.join(', ')}</p>
              <p className="font-mono text-[11px] text-[#71717A]">
                Transforms: {sdkInfo.declarativeTransforms.join(', ')}
              </p>
            </div>
          </div>
          <div className="space-y-1">
            <p className="font-medium">Manifest Registration Schema</p>
            <pre className="rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-3 font-mono text-[11px] overflow-x-auto">
              {JSON.stringify(sdkInfo.manifestExample, null, 2)}
            </pre>
          </div>
        </section>
      ) : null}

      {/* Manifest Installer Form */}
      {tab === 'plugins' && showInstaller ? (
        <form
          onSubmit={handleInstall}
          className="rounded-lg border border-[#38BDF8]/40 bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-4 text-xs"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">
            <Puzzle className="w-4 h-4 text-[#38BDF8]" />
            <span>Register Custom Plugin Manifest</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[#71717A] dark:text-[#929292]">Plugin Name *</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Custom IOC Sorter"
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#71717A] dark:text-[#929292]">Version</span>
              <input
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#71717A] dark:text-[#929292]">Min SENTOOL Ver</span>
              <input
                type="text"
                value={minVersion}
                onChange={(e) => setMinVersion(e.target.value)}
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5 font-mono"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-[#71717A] dark:text-[#929292]">Author</span>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#71717A] dark:text-[#929292]">Dependencies (comma IDs)</span>
              <input
                type="text"
                value={depsRaw}
                onChange={(e) => setDepsRaw(e.target.value)}
                placeholder="e.g. plugin.local-crypto"
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#71717A] dark:text-[#929292]">Changelog Note</span>
              <input
                type="text"
                value={changelog}
                onChange={(e) => setChangelog(e.target.value)}
                placeholder="Initial release"
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[#71717A] dark:text-[#929292]">Description *</span>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What this plugin analyzes or transforms locally..."
              className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[#71717A] dark:text-[#929292]">Execution Kind</span>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as 'local-transform' | 'local-http-worker')}
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5"
              >
                <option value="local-transform">Sandboxed Declarative Transform (No eval)</option>
                <option value="local-http-worker">Local FastAPI / HTTP Worker</option>
              </select>
            </label>
            {kind === 'local-transform' ? (
              <label className="space-y-1">
                <span className="text-[#71717A] dark:text-[#929292]">Transform Pipeline</span>
                <select
                  value={transform}
                  onChange={(e) => setTransform(e.target.value)}
                  className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5"
                >
                  {TRANSFORM_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="space-y-1">
                <span className="text-[#71717A] dark:text-[#929292]">Worker Endpoint URL (SSRF-guarded)</span>
                <input
                  type="text"
                  value={workerUrl}
                  onChange={(e) => setWorkerUrl(e.target.value)}
                  placeholder="http://127.0.0.1:8080/run"
                  className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] px-2.5 py-1.5 font-mono"
                />
              </label>
            )}
          </div>

          <div className="space-y-1.5">
            <span className="text-[#71717A] dark:text-[#929292] block">Declared Permissions</span>
            <div className="flex flex-wrap gap-3">
              {(['filesystem:read', 'network:outbound', 'network:passive', 'media:decode', 'ocr:local'] as PermissionId[]).map(
                (perm) => (
                  <label key={perm} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedPerms.includes(perm)}
                      onChange={(e) => {
                        setSelectedPerms((prev) =>
                          e.target.checked ? [...prev, perm] : prev.filter((x) => x !== perm)
                        );
                      }}
                      className="accent-[#38BDF8]"
                    />
                    <span className="font-mono">{perm}</span>
                  </label>
                )
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowInstaller(false)}
              className="px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={installing}
              className="px-4 py-1.5 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer disabled:opacity-50"
            >
              {installing ? 'Installing…' : 'Install Plugin'}
            </button>
          </div>
        </form>
      ) : null}

      {/* Interactive Plugin Runner */}
      {tab === 'plugins' && activePlugin ? (
        <section className="rounded-lg border border-[#38BDF8]/40 bg-[#FFFFFF] dark:bg-[#121212] p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                Execute Plugin: {activePlugin.name}
              </h2>
              <p className="font-mono text-[11px] text-[#71717A] dark:text-[#929292]">
                {activePlugin.id} · Kind: {activePlugin.manifest?.kind || 'builtin'}
                {activePlugin.manifest?.transform ? ` (${activePlugin.manifest.transform})` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActivePluginId(null)}
              className="px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] cursor-pointer"
            >
              Close Runner
            </button>
          </div>

          <form onSubmit={handleExecute} className="space-y-2.5">
            <textarea
              rows={3}
              value={runInput}
              onChange={(e) => setRunInput(e.target.value)}
              placeholder={
                activePlugin.manifest?.inputHint ||
                'Enter text, CIDR (e.g. 192.168.1.0/24), IOC log snippet, or leave blank for diagnostic plugins…'
              }
              className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] p-2.5 font-mono focus:outline-none focus:border-[#38BDF8]"
            />
            {activePlugin.manifest?.transform === 'regex-filter' ? (
              <input
                type="text"
                value={runPattern}
                onChange={(e) => setRunPattern(e.target.value)}
                placeholder="Regex pattern (e.g. https?://[\\w.-]+)"
                className="w-full rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-2.5 py-1.5 font-mono focus:outline-none focus:border-[#38BDF8]"
              />
            ) : null}
            <button
              type="submit"
              disabled={running}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{running ? 'Running…' : 'Execute Plugin'}</span>
            </button>
          </form>

          {runResult && runResult.pluginId === activePlugin.id ? (
            <pre className="p-3 rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] font-mono text-[11px] overflow-x-auto max-h-64">
              {JSON.stringify(runResult.output, null, 2)}
            </pre>
          ) : null}
        </section>
      ) : null}

      {tab === 'plugins' ? (
        loading ? (
          <div className="p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">Loading plugins…</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {plugins.map((p) => (
              <article
                key={p.id}
                className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-[#71717A] dark:text-[#929292] font-mono">
                        {p.author} · v{p.version} (min {p.minVersion || '1.0.0'}) · {runtimeLabel(p.runtime)}
                      </p>
                      <h2 className="text-base font-semibold text-[#18181B] dark:text-[#F5F5F5] mt-0.5">
                        {p.name}{' '}
                        {p.compatible === false ? (
                          <span className="text-xs font-mono text-[#EF4444]">(Incompatible)</span>
                        ) : null}
                      </h2>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggle(p)}
                        className={`px-3 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                          p.enabled
                            ? 'border-[#22C55E]/50 text-[#22C55E] bg-[#22C55E]/10'
                            : 'border-[#E4E4E7] dark:border-[#292929] text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
                        }`}
                      >
                        {p.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                      {p.id.startsWith('plugin.custom-') ? (
                        <button
                          type="button"
                          onClick={() => void handleDelete(p)}
                          className="p-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] text-[#EF4444] hover:bg-[#EF4444]/10 cursor-pointer"
                          aria-label={`Uninstall ${p.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <p className="text-xs text-[#71717A] dark:text-[#929292] leading-relaxed">{p.description}</p>
                  {p.dependencies && p.dependencies.length > 0 ? (
                    <p className="text-[11px] font-mono text-[#71717A]">Deps: {p.dependencies.join(', ')}</p>
                  ) : null}
                  {p.changelog ? (
                    <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Changelog: {p.changelog}</p>
                  ) : null}
                </div>

                {updatingPluginId === p.id ? (
                  <form
                    onSubmit={(e) => void handleVersionUpdate(e, p.id)}
                    className="rounded border border-[#38BDF8]/40 bg-[#F4F4F5] dark:bg-[#0D0D0D] p-2.5 space-y-2 text-xs"
                  >
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={nextVersion}
                        onChange={(e) => setNextVersion(e.target.value)}
                        placeholder="New version (e.g. 1.2.0)"
                        className="w-28 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#171717] px-2 py-1 font-mono"
                      />
                      <input
                        type="text"
                        value={nextChangelog}
                        onChange={(e) => setNextChangelog(e.target.value)}
                        placeholder="Release note…"
                        className="flex-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#171717] px-2 py-1"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setUpdatingPluginId(null)}
                        className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button type="submit" className="px-3 py-1 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer">
                        Apply Update
                      </button>
                    </div>
                  </form>
                ) : null}

                <div className="pt-3 border-t border-[#E4E4E7] dark:border-[#202020] flex flex-wrap items-center justify-between gap-2 text-xs text-[#71717A] dark:text-[#929292]">
                  <div>
                    Permissions:{' '}
                    <span className="text-[#18181B] dark:text-[#F5F5F5]">
                      {p.permissions.length === 0
                        ? 'None required'
                        : p.permissions.map((perm) => PERMISSION_CATALOG[perm]?.label || perm).join(' · ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setUpdatingPluginId(updatingPluginId === p.id ? null : p.id);
                        setNextVersion(p.version);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] cursor-pointer"
                    >
                      <ArrowUpCircle className="w-3 h-3" />
                      Update
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActivePluginId(p.id);
                        setRunResult(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] text-[#38BDF8] hover:border-[#38BDF8] cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      <span>Run</span>
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )
      ) : null}
    </div>
  );
}
