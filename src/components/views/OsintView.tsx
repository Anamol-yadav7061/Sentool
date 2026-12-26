import { useCallback, useEffect, useState } from 'react';
import {
  Globe,
  Server,
  UserSearch,
  Mail,
  KeyRound,
  History,
  ShieldCheck,
  ShieldAlert,
  Play,
  BookmarkPlus,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Plus,
  Trash2,
  RefreshCw,
  Lock,
  Share2,
} from 'lucide-react';
import { mediaOsintApi } from '@/src/services/mediaOsintApi';
import type {
  DomainIntelResult,
  EmailOrgIntelResult,
  EnrichedProvider,
  InvestigationProject,
  IpIntelResult,
  SocialSearchResult,
  UsernameIntelResult,
} from '@/src/types/mediaOsint';
import { formatRelativeTime } from '../format';

interface OsintViewProps {
  onNotify: (title: string, tone: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
  onDataChanged: () => void;
  onOpenInvestigations: () => void;
}

type OsintTab = 'domain' | 'ip' | 'username' | 'email' | 'social' | 'providers' | 'history';

export function OsintView({ onNotify, onDataChanged, onOpenInvestigations }: OsintViewProps) {
  const [tab, setTab] = useState<OsintTab>('domain');

  // Target inputs
  const [domainInput, setDomainInput] = useState('example.org');
  const [ipInput, setIpInput] = useState('1.1.1.1');
  const [usernameInput, setUsernameInput] = useState('octocat');
  const [emailInput, setEmailInput] = useState('security@github.com');
  const [socialInput, setSocialInput] = useState('octocat');

  // Loading & results
  const [busy, setBusy] = useState(false);
  const [domainRes, setDomainRes] = useState<DomainIntelResult | null>(null);
  const [ipRes, setIpRes] = useState<IpIntelResult | null>(null);
  const [usernameRes, setUsernameRes] = useState<UsernameIntelResult | null>(null);
  const [emailRes, setEmailRes] = useState<EmailOrgIntelResult | null>(null);
  const [socialRes, setSocialRes] = useState<SocialSearchResult | null>(null);

  // Providers & History & Investigations
  const [providers, setProviders] = useState<EnrichedProvider[]>([]);
  const [history, setHistory] = useState<Array<{ id: string; kind: string; target: string; result: Record<string, unknown>; createdAt: string }>>([]);
  const [projects, setProjects] = useState<InvestigationProject[]>([]);
  const [pinProjectId, setPinProjectId] = useState<string>('');

  // Provider edit / create state
  const [editingProvId, setEditingProvId] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState('');
  const [editKey, setEditKey] = useState('');
  const [editAuthMethod, setEditAuthMethod] = useState<'none' | 'bearer' | 'header' | 'query'>('bearer');
  const [editAuthHeader, setEditAuthHeader] = useState('Authorization');
  const [editTier, setEditTier] = useState<'free' | 'paid' | 'freemium'>('free');
  const [editRpm, setEditRpm] = useState('30');
  const [testingProvId, setTestingProvId] = useState<string | null>(null);

  const [newProvOpen, setNewProvOpen] = useState(false);
  const [newProvName, setNewProvName] = useState('');
  const [newProvUrl, setNewProvUrl] = useState('');
  const [newProvModality, setNewProvModality] = useState('website');
  const [newProvKey, setNewProvKey] = useState('');
  const [newProvAuthMethod, setNewProvAuthMethod] = useState<'none' | 'bearer' | 'header' | 'query'>('bearer');
  const [newProvTier, setNewProvTier] = useState<'free' | 'paid' | 'freemium'>('free');

  const refreshMeta = useCallback(async () => {
    try {
      const [provRes, histRes, invRes] = await Promise.all([
        mediaOsintApi.listProviders(),
        mediaOsintApi.osintHistory(),
        mediaOsintApi.listProjects(),
      ]);
      setProviders(provRes.providers);
      setHistory(histRes.history);
      setProjects(invRes.projects);
      if (invRes.projects.length > 0) {
        setPinProjectId((prev) => prev || invRes.projects[0].id);
      }
    } catch {
      // background metadata refresh
    }
  }, []);

  useEffect(() => {
    void refreshMeta();
  }, [refreshMeta]);

  const pinToProject = async (
    itemType: 'domain' | 'ip' | 'username' | 'email',
    title: string,
    sourceName: string,
    payload: Record<string, unknown>,
    sourceUrl?: string
  ) => {
    try {
      let targetProjectId = pinProjectId;
      if (!targetProjectId) {
        const created = await mediaOsintApi.createProject(
          'OSINT Research Session',
          'Authorized public technical & digital media research project.'
        );
        targetProjectId = created.project.id;
        setPinProjectId(targetProjectId);
        setProjects((prev) => [created.project, ...prev]);
      }
      await mediaOsintApi.addProjectItem(targetProjectId, {
        itemType,
        title,
        sourceName,
        sourceUrl: sourceUrl || '',
        payload,
      });
      onDataChanged();
      onNotify('Pinned to Investigation', 'success', `${title} saved with source timestamp.`);
    } catch (err) {
      onNotify('Could not pin finding', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const runDomainLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await mediaOsintApi.lookupDomain(domainInput);
      setDomainRes(res.result);
      void refreshMeta();
      onDataChanged();
      onNotify('Domain reconnaissance complete', 'success', res.result.domain);
    } catch (err) {
      onNotify('Domain lookup failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const runIpLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await mediaOsintApi.lookupIp(ipInput);
      setIpRes(res.result);
      void refreshMeta();
      onDataChanged();
      onNotify('IP intelligence complete', 'success', res.result.ip);
    } catch (err) {
      onNotify('IP lookup failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const runUsernameLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await mediaOsintApi.lookupUsername(usernameInput);
      setUsernameRes(res.result);
      void refreshMeta();
      onDataChanged();
      onNotify('Public username lookup complete', 'success', res.result.username);
    } catch (err) {
      onNotify('Username lookup failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const runEmailLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await mediaOsintApi.lookupEmail(emailInput);
      setEmailRes(res.result);
      void refreshMeta();
      onDataChanged();
      onNotify('Email & Org analysis complete', 'success', res.result.domain);
    } catch (err) {
      onNotify('Email analysis failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const runSocialLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await mediaOsintApi.lookupSocial(socialInput);
      setSocialRes(res.result);
      void refreshMeta();
      onDataChanged();
      onNotify('Public social check complete', 'success', res.result.query);
    } catch (err) {
      onNotify('Social lookup failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const openEditProvider = (p: EnrichedProvider) => {
    setEditingProvId(p.id);
    setEditUrl(p.endpointUrl);
    setEditKey('');
    setEditAuthMethod(p.authMethod);
    setEditAuthHeader(p.authHeader || 'Authorization');
    setEditTier(p.tier);
    setEditRpm(String(p.rateLimitRpm));
  };

  const saveProviderEdit = async (id: string) => {
    try {
      await mediaOsintApi.updateProvider(id, {
        endpointUrl: editUrl,
        ...(editKey.trim() ? { apiKey: editKey.trim() } : {}),
        authMethod: editAuthMethod,
        authHeader: editAuthHeader,
        tier: editTier,
        rateLimitRpm: Number(editRpm) || 30,
      });
      setEditingProvId(null);
      setEditKey('');
      await refreshMeta();
      onNotify('Provider updated', 'success', 'Credentials stored encrypted with AES-256-GCM.');
    } catch (err) {
      onNotify('Provider update failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleToggleProvider = async (p: EnrichedProvider) => {
    try {
      await mediaOsintApi.updateProvider(p.id, { enabled: !p.enabled });
      await refreshMeta();
    } catch (err) {
      onNotify('Toggle failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleTestProvider = async (id: string) => {
    setTestingProvId(id);
    try {
      const res = await mediaOsintApi.testProvider(id);
      await refreshMeta();
      onNotify(res.ok ? 'Provider reachable' : 'Provider check returned notice', res.ok ? 'success' : 'warning', res.statusMsg);
    } catch (err) {
      onNotify('Test failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setTestingProvId(null);
    }
  };

  const handleCreateCustomProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await mediaOsintApi.createProvider({
        name: newProvName,
        endpointUrl: newProvUrl,
        modality: newProvModality,
        apiKey: newProvKey || undefined,
        authMethod: newProvAuthMethod,
        tier: newProvTier,
      });
      setNewProvOpen(false);
      setNewProvName('');
      setNewProvUrl('');
      setNewProvKey('');
      await refreshMeta();
      onNotify('Custom provider added', 'success');
    } catch (err) {
      onNotify('Could not add provider', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const renderProjectSelector = (
    onPin: () => void,
    disabled = false
  ) => (
    <div className="flex flex-wrap items-center gap-2">
      <select
        value={pinProjectId}
        onChange={(e) => setPinProjectId(e.target.value)}
        aria-label="Target investigation project"
        className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#171717] px-2.5 py-1.5 text-xs text-[#18181B] dark:text-[#F5F5F5]"
      >
        {projects.length === 0 ? (
          <option value="">Auto-create project on pin</option>
        ) : (
          projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))
        )}
      </select>
      <button
        type="button"
        disabled={disabled}
        onClick={onPin}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#38BDF8]/50 text-xs font-medium text-[#38BDF8] hover:bg-[#38BDF8]/10 cursor-pointer whitespace-nowrap"
      >
        <BookmarkPlus className="w-3.5 h-3.5" />
        Pin to Investigation
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            OSINT Reconnaissance &amp; Providers
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Zero-key public technical lookups (DNS, RDAP, TLS, crt.sh, headers, ASN, official APIs) and AES-256-GCM encrypted provider integrations.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenInvestigations}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs font-medium text-[#18181B] dark:text-[#F5F5F5] hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer whitespace-nowrap self-start"
        >
          Open Investigations Workspace
        </button>
      </div>

      {/* Responsible public OSINT notice */}
      <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] px-4 py-3 flex items-start gap-2.5 text-xs text-[#71717A] dark:text-[#929292]">
        <ShieldCheck className="w-4 h-4 text-[#22C55E] shrink-0 mt-0.5" />
        <span>
          All queries execute strictly against public infrastructure records and authorized APIs on demand. SENTOOL never bypasses authentication, probes internal private IPs, or builds unauthorized personal dossiers.
        </span>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E4E4E7] dark:border-[#202020] pb-3">
        {[
          { id: 'domain' as OsintTab, label: 'Domain Intel', icon: Globe },
          { id: 'ip' as OsintTab, label: 'IP & ASN Intel', icon: Server },
          { id: 'username' as OsintTab, label: 'Username & Profiles', icon: UserSearch },
          { id: 'email' as OsintTab, label: 'Email & Org', icon: Mail },
          { id: 'social' as OsintTab, label: 'Social Public', icon: Share2 },
          { id: 'providers' as OsintTab, label: `Provider Manager (${providers.length})`, icon: KeyRound },
          { id: 'history' as OsintTab, label: `Lookup History (${history.length})`, icon: History },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#38BDF8] text-[#080808]'
                  : 'border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 1. DOMAIN INTEL */}
      {tab === 'domain' && (
        <div className="space-y-5">
          <form onSubmit={runDomainLookup} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              placeholder="Enter hostname or domain (e.g. example.org or https://example.org)"
              className="flex-1 rounded-lg border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] px-3.5 py-2.5 text-sm font-mono text-[#18181B] dark:text-[#F5F5F5] focus:border-[#38BDF8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#38BDF8] text-[#080808] text-sm font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Play className="w-4 h-4" />
              {busy ? 'Resolving…' : 'Analyze Domain'}
            </button>
          </form>

          {domainRes ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
                <div>
                  <h2 className="text-base font-semibold font-mono text-[#18181B] dark:text-[#F5F5F5]">{domainRes.domain}</h2>
                  <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
                    {domainRes.availabilityHint} · Collected {formatRelativeTime(domainRes.collectedAt)}
                  </p>
                </div>
                {renderProjectSelector(() =>
                  void pinToProject('domain', `Domain: ${domainRes.domain}`, 'SENTOOL Domain OSINT', domainRes as unknown as Record<string, unknown>, `https://${domainRes.domain}`)
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* DNS + Email Security */}
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                  <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">DNS &amp; Mail Security</h3>
                  <dl className="space-y-2 text-xs">
                    <div>
                      <dt className="text-[#71717A] dark:text-[#929292]">A / AAAA Records</dt>
                      <dd className="font-mono text-[#18181B] dark:text-[#F5F5F5] mt-0.5">
                        {[...domainRes.dns.a, ...domainRes.dns.aaaa].join(', ') || 'None resolved'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A] dark:text-[#929292]">Nameservers (NS)</dt>
                      <dd className="font-mono text-[#18181B] dark:text-[#F5F5F5] mt-0.5">
                        {domainRes.dns.ns.join(', ') || 'None'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#71717A] dark:text-[#929292]">Mail Exchangers (MX)</dt>
                      <dd className="font-mono text-[#18181B] dark:text-[#F5F5F5] mt-0.5">
                        {domainRes.dns.mx.map((m) => `${m.exchange} (${m.priority})`).join(', ') || 'None'}
                      </dd>
                    </div>
                    <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#202020]">
                      <dt className="text-[#71717A] dark:text-[#929292]">SPF / DMARC / DKIM</dt>
                      <dd className="mt-1 space-y-1 font-mono text-[11px] text-[#18181B] dark:text-[#F5F5F5] break-all">
                        <p>SPF: {domainRes.emailSecurity.spfRecord || 'Not found'}</p>
                        <p>DMARC ({domainRes.emailSecurity.dmarcPolicy || 'none'}): {domainRes.emailSecurity.dmarcRecord || 'Not found'}</p>
                        <p>
                          DKIM Selectors Found:{' '}
                          {domainRes.emailSecurity.dkimSelectorsFound.map((d) => d.selector).join(', ') || 'None of common selectors'}
                        </p>
                      </dd>
                    </div>
                  </dl>
                </section>

                {/* TLS & RDAP */}
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                  <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">TLS Certificate &amp; RDAP</h3>
                  <dl className="space-y-2 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#71717A] dark:text-[#929292]">TLS Subject / Issuer</dt>
                      <dd className="font-mono text-right text-[#18181B] dark:text-[#F5F5F5]">
                        {domainRes.tls.available ? `${domainRes.tls.subjectCN || '—'} (${domainRes.tls.issuerOrg || '—'})` : domainRes.tls.error || 'Unavailable'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#71717A] dark:text-[#929292]">Certificate Expiry</dt>
                      <dd className="font-mono tabular-nums text-[#18181B] dark:text-[#F5F5F5]">
                        {domainRes.tls.validTo ? `${domainRes.tls.daysRemaining ?? '?'}d remaining` : '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#71717A] dark:text-[#929292]">RDAP Registrar</dt>
                      <dd className="text-right text-[#18181B] dark:text-[#F5F5F5]">
                        {domainRes.rdap.registrar || domainRes.rdap.error || 'Not reported'}
                      </dd>
                    </div>
                    {domainRes.rdap.events.length > 0 ? (
                      <div>
                        <dt className="text-[#71717A] dark:text-[#929292]">RDAP Registration Events</dt>
                        <dd className="font-mono text-[11px] text-[#18181B] dark:text-[#F5F5F5] mt-1 space-y-0.5">
                          {domainRes.rdap.events.map((ev, i) => (
                            <p key={i}>
                              {ev.action}: {ev.date}
                            </p>
                          ))}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </section>

                {/* HTTP Security Headers & Tech */}
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                  <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">HTTP Surface &amp; Security Headers</h3>
                  {!domainRes.http.reachable ? (
                    <p className="text-xs text-[#71717A] dark:text-[#929292]">{domainRes.http.error || 'HTTP probe did not connect.'}</p>
                  ) : (
                    <div className="space-y-2.5 text-xs">
                      <p className="font-mono text-[#18181B] dark:text-[#F5F5F5]">
                        HTTP {domainRes.http.statusCode} · {domainRes.http.finalUrl}
                      </p>
                      {domainRes.http.title ? (
                        <p className="text-[#71717A] dark:text-[#929292]">Title: {domainRes.http.title}</p>
                      ) : null}
                      {domainRes.http.technologies.length > 0 ? (
                        <p className="text-[#71717A] dark:text-[#929292]">
                          Detected Signals: <span className="text-[#18181B] dark:text-[#F5F5F5]">{domainRes.http.technologies.join(' · ')}</span>
                        </p>
                      ) : null}
                      <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020] border border-[#E4E4E7] dark:border-[#202020] rounded-md">
                        {domainRes.http.securityHeaders.map((h) => (
                          <div key={h.name} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-mono text-[#18181B] dark:text-[#F5F5F5] truncate">{h.name}</span>
                            <span className={h.present ? 'text-[#22C55E] shrink-0' : 'text-[#EF4444] shrink-0'}>
                              {h.present ? 'Present' : 'Missing'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>

                {/* Certificate Transparency Subdomains */}
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Certificate Transparency (crt.sh)</h3>
                    <span className="text-xs font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                      {domainRes.certTransparency.subdomains.length} hosts
                    </span>
                  </div>
                  {!domainRes.certTransparency.available ? (
                    <p className="text-xs text-[#71717A] dark:text-[#929292]">
                      {domainRes.certTransparency.error || 'CT log unavailable.'}
                    </p>
                  ) : domainRes.certTransparency.subdomains.length === 0 ? (
                    <p className="text-xs text-[#71717A] dark:text-[#929292]">No public CT subdomain entries returned.</p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto rounded-md bg-[#F4F4F5] dark:bg-[#0D0D0D] border border-[#E4E4E7] dark:border-[#202020] p-2.5 space-y-1 font-mono text-xs text-[#18181B] dark:text-[#F5F5F5]">
                      {domainRes.certTransparency.subdomains.map((sub) => (
                        <div key={sub} className="truncate">{sub}</div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {domainRes.publicThreatIntel && domainRes.publicThreatIntel.length > 0 ? (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">
                      Zero-Key Public Threat Intelligence &amp; Handoffs
                    </h3>
                    <span className="text-[11px] font-mono text-[#71717A] dark:text-[#929292]">No API key required</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {domainRes.publicThreatIntel.map((entry) => (
                      <div
                        key={entry.source}
                        className="rounded-md border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#171717] p-3 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#18181B] dark:text-[#F5F5F5]">{entry.source}</span>
                          <span
                            className={`font-mono text-[11px] ${
                              entry.status === 'queried'
                                ? 'text-[#22C55E]'
                                : entry.status === 'rate-limited'
                                  ? 'text-[#EAB308]'
                                  : 'text-[#71717A] dark:text-[#929292]'
                            }`}
                          >
                            {entry.status}
                            {typeof entry.urlCount === 'number' ? ` (${entry.urlCount})` : ''}
                          </span>
                        </div>
                        <p className="text-[#71717A] dark:text-[#929292]">{entry.summary}</p>
                        <a
                          href={entry.referenceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline"
                        >
                          Open official page <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {/* 2. IP & ASN INTEL */}
      {tab === 'ip' && (
        <div className="space-y-5">
          <form onSubmit={runIpLookup} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={ipInput}
              onChange={(e) => setIpInput(e.target.value)}
              placeholder="Enter IPv4 or IPv6 address (e.g. 1.1.1.1)"
              className="flex-1 rounded-lg border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] px-3.5 py-2.5 text-sm font-mono text-[#18181B] dark:text-[#F5F5F5] focus:border-[#38BDF8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#38BDF8] text-[#080808] text-sm font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Play className="w-4 h-4" />
              {busy ? 'Querying…' : 'Inspect IP'}
            </button>
          </form>

          {ipRes ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
                <div>
                  <h2 className="text-base font-semibold font-mono text-[#18181B] dark:text-[#F5F5F5]">
                    {ipRes.ip} (IPv{ipRes.ipVersion})
                  </h2>
                  <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
                    Scope: {ipRes.scope} · PTR: {ipRes.reversePtr.join(', ') || 'None'}
                  </p>
                </div>
                {renderProjectSelector(() =>
                  void pinToProject('ip', `IP: ${ipRes.ip}`, 'SENTOOL IP & ASN OSINT', ipRes as unknown as Record<string, unknown>)
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2.5 text-xs">
                  <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">ASN &amp; RDAP Registry</h3>
                  <dl className="space-y-1.5">
                    <div className="flex justify-between">
                      <dt className="text-[#71717A] dark:text-[#929292]">AS Number / Name</dt>
                      <dd className="font-mono text-[#18181B] dark:text-[#F5F5F5]">{ipRes.asn.number || '—'} · {ipRes.asn.asName || '—'}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#71717A] dark:text-[#929292]">BGP Prefix / Registry</dt>
                      <dd className="font-mono text-[#18181B] dark:text-[#F5F5F5]">{ipRes.asn.bgpPrefix || ipRes.rdap.cidr || '—'} ({ipRes.asn.registry || '—'})</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#71717A] dark:text-[#929292]">RDAP Network / Org</dt>
                      <dd className="text-[#18181B] dark:text-[#F5F5F5]">{ipRes.rdap.networkName || '—'} ({ipRes.rdap.orgName || '—'})</dd>
                    </div>
                  </dl>
                </section>

                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2.5 text-xs">
                  <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Approximate ISP / Regional Geo</h3>
                  {ipRes.approximateLocation.available ? (
                    <dl className="space-y-1.5">
                      <div className="flex justify-between">
                        <dt className="text-[#71717A] dark:text-[#929292]">Region</dt>
                        <dd className="text-[#18181B] dark:text-[#F5F5F5]">
                          {[ipRes.approximateLocation.city, ipRes.approximateLocation.region, ipRes.approximateLocation.country].filter(Boolean).join(', ')}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[#71717A] dark:text-[#929292]">ISP / Org</dt>
                        <dd className="text-[#18181B] dark:text-[#F5F5F5]">{ipRes.approximateLocation.isp || ipRes.approximateLocation.org || '—'}</dd>
                      </div>
                    </dl>
                  ) : null}
                  <p className="text-[11px] text-[#EAB308] leading-relaxed">{ipRes.approximateLocation.accuracyNotice}</p>
                </section>
              </div>

              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2.5">
                <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Threat Reputation Hooks</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {ipRes.reputation.map((rep) => (
                    <div key={rep.provider} className="rounded-md border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#171717] p-3 text-xs">
                      <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">
                        {rep.provider} · <span className="font-mono text-[#38BDF8]">{rep.status}</span>
                      </p>
                      <p className="text-[#71717A] dark:text-[#929292] mt-1">{rep.summary}</p>
                    </div>
                  ))}
                </div>
              </section>

              {(ipRes.shodanInternetDb || ipRes.ripeStat) ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {ipRes.shodanInternetDb ? (
                    <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Shodan InternetDB (Zero-Key Passive)</h3>
                        <span className={`font-mono text-[11px] ${ipRes.shodanInternetDb.available ? 'text-[#22C55E]' : 'text-[#71717A] dark:text-[#929292]'}`}>
                          {ipRes.shodanInternetDb.available ? 'available' : 'no-data'}
                        </span>
                      </div>
                      {ipRes.shodanInternetDb.available ? (
                        <dl className="space-y-1.5">
                          <div>
                            <dt className="text-[#71717A] dark:text-[#929292]">Open Ports (passive cache)</dt>
                            <dd className="font-mono text-[#18181B] dark:text-[#F5F5F5] mt-0.5">
                              {ipRes.shodanInternetDb.ports.join(', ') || 'None listed'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[#71717A] dark:text-[#929292]">Hostnames</dt>
                            <dd className="font-mono text-[#18181B] dark:text-[#F5F5F5] mt-0.5 break-all">
                              {ipRes.shodanInternetDb.hostnames.join(', ') || 'None listed'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[#71717A] dark:text-[#929292]">Tags / Known CVEs</dt>
                            <dd className="font-mono text-[#18181B] dark:text-[#F5F5F5] mt-0.5 break-all">
                              {[...ipRes.shodanInternetDb.tags, ...ipRes.shodanInternetDb.vulns].join(', ') || 'None listed'}
                            </dd>
                          </div>
                          {ipRes.shodanInternetDb.cpes.length > 0 ? (
                            <div>
                              <dt className="text-[#71717A] dark:text-[#929292]">CPE Fingerprints</dt>
                              <dd className="font-mono text-[11px] text-[#71717A] dark:text-[#929292] mt-0.5 break-all">
                                {ipRes.shodanInternetDb.cpes.slice(0, 8).join(', ')}
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                      ) : (
                        <p className="text-[#71717A] dark:text-[#929292]">{ipRes.shodanInternetDb.error || 'No passive InternetDB record returned.'}</p>
                      )}
                    </section>
                  ) : null}

                  {ipRes.ripeStat ? (
                    <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">RIPEstat BGP Network Info</h3>
                        <span className={`font-mono text-[11px] ${ipRes.ripeStat.available ? 'text-[#22C55E]' : 'text-[#71717A] dark:text-[#929292]'}`}>
                          {ipRes.ripeStat.available ? 'available' : 'unavailable'}
                        </span>
                      </div>
                      {ipRes.ripeStat.available ? (
                        <dl className="space-y-1.5">
                          <div>
                            <dt className="text-[#71717A] dark:text-[#929292]">Announced Prefix</dt>
                            <dd className="font-mono text-[#18181B] dark:text-[#F5F5F5] mt-0.5">{ipRes.ripeStat.prefix || '—'}</dd>
                          </div>
                          <div>
                            <dt className="text-[#71717A] dark:text-[#929292]">Origin ASNs</dt>
                            <dd className="font-mono text-[#18181B] dark:text-[#F5F5F5] mt-0.5">
                              {ipRes.ripeStat.asns.join(', ') || '—'}
                            </dd>
                          </div>
                        </dl>
                      ) : (
                        <p className="text-[#71717A] dark:text-[#929292]">{ipRes.ripeStat.error || 'RIPEstat returned no BGP record.'}</p>
                      )}
                    </section>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {/* 3. USERNAME & PROFILES */}
      {tab === 'username' && (
        <div className="space-y-5">
          <form onSubmit={runUsernameLookup} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="Enter public username / handle (e.g. octocat)"
              className="flex-1 rounded-lg border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] px-3.5 py-2.5 text-sm font-mono text-[#18181B] dark:text-[#F5F5F5] focus:border-[#38BDF8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#38BDF8] text-[#080808] text-sm font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Play className="w-4 h-4" />
              {busy ? 'Checking…' : 'Check Public Handles'}
            </button>
          </form>

          {usernameRes ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
                <div>
                  <h2 className="text-base font-semibold font-mono text-[#18181B] dark:text-[#F5F5F5]">@{usernameRes.username}</h2>
                  <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
                    Handle variations: {usernameRes.variations.join(' · ')}
                  </p>
                </div>
                {renderProjectSelector(() =>
                  void pinToProject('username', `Username: @${usernameRes.username}`, 'SENTOOL Username Recon', usernameRes as unknown as Record<string, unknown>, usernameRes.github.htmlUrl || '')
                )}
              </div>

              {usernameRes.github.found ? (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">
                        GitHub Profile · {usernameRes.github.name || usernameRes.github.login}
                      </h3>
                      <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
                        {usernameRes.github.bio || 'No public bio'} · {usernameRes.github.publicRepos} public repos · {usernameRes.github.followers} followers
                      </p>
                    </div>
                    {usernameRes.github.htmlUrl ? (
                      <a
                        href={usernameRes.github.htmlUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-[#38BDF8] hover:underline whitespace-nowrap"
                      >
                        Open GitHub <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : null}
                  </div>
                  {usernameRes.github.repositories.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                      {usernameRes.github.repositories.map((repo) => (
                        <a
                          key={repo.fullName}
                          href={repo.url}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-md border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/50 dark:bg-[#171717] p-2.5 text-xs hover:border-[#38BDF8]/60"
                        >
                          <p className="font-mono font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">{repo.fullName}</p>
                          <p className="text-[#71717A] dark:text-[#929292] mt-0.5 truncate">
                            {repo.language || 'Repo'} · ★{repo.stars} · {repo.description || 'No description'}
                          </p>
                        </a>
                      ))}
                    </div>
                  ) : null}
                </section>
              ) : null}

              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E4E4E7] dark:border-[#202020]">
                  <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Public Platform Checks</h3>
                </div>
                <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
                  {usernameRes.platformChecks.map((p) => (
                    <div key={p.platform} className="px-4 py-3 flex items-center justify-between gap-4 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">{p.platform}</p>
                        <p className="text-[#71717A] dark:text-[#929292] truncate">{p.note}</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`font-mono ${
                            p.status === 'exists'
                              ? 'text-[#22C55E]'
                              : p.status === 'available-or-not-found'
                                ? 'text-[#71717A] dark:text-[#929292]'
                                : 'text-[#EAB308]'
                          }`}
                        >
                          {p.status}
                        </span>
                        <a
                          href={p.profileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                        >
                          Open <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {usernameRes.externalToolHandoffs && usernameRes.externalToolHandoffs.length > 0 ? (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">
                      Open-Source OSINT Tool &amp; Public Search Handoffs
                    </h3>
                    <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
                      An HTTP 200 match alone does not prove two accounts belong to the same person. Verify manually using official public pages.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {usernameRes.externalToolHandoffs.map((tool) => (
                      <a
                        key={tool.name}
                        href={tool.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#171717] p-3 text-xs hover:border-[#38BDF8]/60 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 font-medium text-[#18181B] dark:text-[#F5F5F5]">
                          <span>{tool.name}</span>
                          <ExternalLink className="w-3.5 h-3.5 text-[#38BDF8]" />
                        </div>
                        <p className="text-[#71717A] dark:text-[#929292]">{tool.note}</p>
                      </a>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {/* 4. EMAIL & ORG */}
      {tab === 'email' && (
        <div className="space-y-5">
          <form onSubmit={runEmailLookup} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="Enter email address (e.g. security@example.org)"
              className="flex-1 rounded-lg border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] px-3.5 py-2.5 text-sm font-mono text-[#18181B] dark:text-[#F5F5F5] focus:border-[#38BDF8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#38BDF8] text-[#080808] text-sm font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Play className="w-4 h-4" />
              {busy ? 'Checking…' : 'Analyze Domain & Mail Auth'}
            </button>
          </form>

          {emailRes ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
                <div>
                  <h2 className="text-base font-semibold font-mono text-[#18181B] dark:text-[#F5F5F5]">{emailRes.email}</h2>
                  <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
                    Syntax: {emailRes.syntaxValid ? 'Valid' : 'Invalid'} · Domain: {emailRes.domain} · Disposable heuristic: {emailRes.disposableHint ? 'Disposable domain' : 'Standard'}
                  </p>
                </div>
                {renderProjectSelector(() =>
                  void pinToProject('email', `Email Org: ${emailRes.email}`, 'SENTOOL Email & Org Recon', emailRes as unknown as Record<string, unknown>)
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2 text-xs">
                  <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">MX, SPF, DMARC &amp; Org Surface</h3>
                  <p className="font-mono text-[#18181B] dark:text-[#F5F5F5]">
                    MX: {emailRes.mxRecords.map((m) => `${m.exchange} (${m.priority})`).join(', ') || 'None'}
                  </p>
                  <p className="font-mono text-[11px] text-[#71717A] dark:text-[#929292] break-all">
                    SPF: {emailRes.spfRecord || 'Not detected'}
                  </p>
                  <p className="font-mono text-[11px] text-[#71717A] dark:text-[#929292] break-all">
                    DMARC: {emailRes.dmarcRecord || 'Not detected'}
                  </p>
                  <p className="text-[#18181B] dark:text-[#F5F5F5] pt-1">
                    TLS Org: {emailRes.organization.tlsOrg || '—'} · RDAP Registrar: {emailRes.organization.registrar || '—'}
                  </p>
                  {emailRes.dkimSelectorsFound && emailRes.dkimSelectorsFound.length > 0 ? (
                    <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#202020] space-y-1">
                      <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">DKIM Selectors Found ({emailRes.dkimSelectorsFound.length})</p>
                      {emailRes.dkimSelectorsFound.map((d) => (
                        <p key={d.host} className="font-mono text-[11px] text-[#71717A] dark:text-[#929292] break-all">
                          {d.selector}: {d.host}
                        </p>
                      ))}
                    </div>
                  ) : null}
                </section>

                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-2 text-xs">
                  <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">Authorized Breach API Status</h3>
                  <p className="font-mono text-[#38BDF8]">
                    {emailRes.breachCheck.provider} · {emailRes.breachCheck.status}
                  </p>
                  <p className="text-[#71717A] dark:text-[#929292]">{emailRes.breachCheck.note}</p>
                  {emailRes.breachCheck.breaches.length > 0 ? (
                    <ul className="space-y-1 pt-1">
                      {emailRes.breachCheck.breaches.map((b) => (
                        <li key={b.name} className="font-mono text-[#18181B] dark:text-[#F5F5F5]">
                          {b.title} ({b.breachDate})
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {emailRes.officialHandoffs && emailRes.officialHandoffs.length > 0 ? (
                    <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#202020] space-y-1.5">
                      <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">Official Zero-Key Verification Links</p>
                      <div className="flex flex-wrap gap-2">
                        {emailRes.officialHandoffs.map((h) => (
                          <a
                            key={h.name}
                            href={h.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={h.note}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] text-[#38BDF8]"
                          >
                            {h.name} <ExternalLink className="w-3 h-3" />
                          </a>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </section>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* 4B. SOCIAL MEDIA PUBLIC SEARCH */}
      {tab === 'social' && (
        <div className="space-y-5">
          <form onSubmit={runSocialLookup} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={socialInput}
              onChange={(e) => setSocialInput(e.target.value)}
              placeholder="Enter public handle, channel name, or topic (e.g. octocat)"
              className="flex-1 rounded-lg border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] px-3.5 py-2.5 text-sm font-mono text-[#18181B] dark:text-[#F5F5F5] focus:border-[#38BDF8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#38BDF8] text-[#080808] text-sm font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Play className="w-4 h-4" />
              {busy ? 'Checking…' : 'Check Public Platforms'}
            </button>
          </form>

          <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] px-4 py-3 text-xs text-[#71717A] dark:text-[#929292]">
            GitHub and Reddit are queried via permitted zero-key public JSON endpoints. Platforms that restrict automated access (YouTube, X, Instagram, Facebook, LinkedIn, TikTok, Telegram) provide direct official browser handoffs with zero login or anti-bot bypass.
          </div>

          {socialRes ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4">
                <div>
                  <h2 className="text-base font-semibold font-mono text-[#18181B] dark:text-[#F5F5F5]">
                    Query: {socialRes.query}
                  </h2>
                  <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
                    {socialRes.platforms.length} public sources prepared · {formatRelativeTime(socialRes.collectedAt)}
                  </p>
                </div>
                {renderProjectSelector(() =>
                  void pinToProject('username', `Social: ${socialRes.query}`, 'SENTOOL Public Social Search', socialRes as unknown as Record<string, unknown>)
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {socialRes.platforms.map((p) => (
                  <div
                    key={p.platform}
                    className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 flex flex-col justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">{p.platform}</span>
                        <span
                          className={`font-mono text-[11px] ${
                            p.status === 'found'
                              ? 'text-[#22C55E]'
                              : p.status === 'handoff-only'
                                ? 'text-[#38BDF8]'
                                : p.status === 'rate-limited' || p.status === 'error'
                                  ? 'text-[#EAB308]'
                                  : 'text-[#71717A] dark:text-[#929292]'
                          }`}
                        >
                          {p.status}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-[#71717A] dark:text-[#929292]">
                        {p.mode === 'public-api-verified' ? 'Public API check' : 'Official browser handoff'}
                      </p>
                      <p className="text-[#71717A] dark:text-[#929292] leading-relaxed">{p.summary}</p>
                    </div>
                    <div className="flex items-center gap-3 pt-2 border-t border-[#E4E4E7] dark:border-[#202020]">
                      <a
                        href={p.profileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline font-medium"
                      >
                        Profile <ExternalLink className="w-3 h-3" />
                      </a>
                      <a
                        href={p.searchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#71717A] dark:text-[#929292] hover:text-[#38BDF8]"
                      >
                        Public Search <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* 5. ENCRYPTED PROVIDER MANAGER */}
      {tab === 'providers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[#71717A] dark:text-[#929292] flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-[#22C55E]" />
              API keys are encrypted at rest with AES-256-GCM and never returned in plaintext.
            </div>
            <button
              type="button"
              onClick={() => setNewProvOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Custom Provider
            </button>
          </div>

          {newProvOpen ? (
            <form
              onSubmit={handleCreateCustomProvider}
              className="rounded-lg border border-[#38BDF8]/50 bg-[#FFFFFF] dark:bg-[#121212] p-4 grid grid-cols-1 md:grid-cols-3 gap-3"
            >
              <input
                type="text"
                required
                value={newProvName}
                onChange={(e) => setNewProvName(e.target.value)}
                placeholder="Provider Name (e.g. Custom Threat Feed)"
                className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] px-3 py-2 text-xs"
              />
              <input
                type="url"
                required
                value={newProvUrl}
                onChange={(e) => setNewProvUrl(e.target.value)}
                placeholder="https://api.example.com/search?q={query}"
                className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] px-3 py-2 text-xs font-mono"
              />
              <input
                type="password"
                value={newProvKey}
                onChange={(e) => setNewProvKey(e.target.value)}
                placeholder="Optional API Key (AES-256-GCM)"
                className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] px-3 py-2 text-xs font-mono"
              />
              <select
                value={newProvModality}
                onChange={(e) => setNewProvModality(e.target.value)}
                className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] px-3 py-2 text-xs"
              >
                <option value="website">Website / Advisory Search</option>
                <option value="domain">Domain</option>
                <option value="ip">IP</option>
                <option value="document">Document</option>
              </select>
              <select
                value={newProvAuthMethod}
                onChange={(e) => setNewProvAuthMethod(e.target.value as 'none' | 'bearer' | 'header' | 'query')}
                className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] px-3 py-2 text-xs"
              >
                <option value="bearer">Bearer Token</option>
                <option value="header">Custom Header</option>
                <option value="query">Query Parameter</option>
                <option value="none">No Auth</option>
              </select>
              <div className="flex items-center gap-2">
                <select
                  value={newProvTier}
                  onChange={(e) => setNewProvTier(e.target.value as 'free' | 'paid' | 'freemium')}
                  className="flex-1 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] px-3 py-2 text-xs"
                >
                  <option value="free">Free</option>
                  <option value="freemium">Freemium</option>
                  <option value="paid">Paid / Keyed</option>
                </select>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Save
                </button>
              </div>
            </form>
          ) : null}

          <div className="space-y-2.5">
            {providers.map((p) => (
              <div
                key={p.id}
                className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[#18181B] dark:text-[#F5F5F5]">{p.name}</span>
                      <span className="text-[11px] font-mono text-[#71717A] dark:text-[#929292]">
                        {p.scope} · {p.modality} · {p.tier} · {p.rateLimitRpm} RPM
                      </span>
                      {p.hasApiKey ? (
                        <span className="text-[11px] font-mono text-[#22C55E]">Key Encrypted ({p.keyHint})</span>
                      ) : p.requiresApiKey ? (
                        <span className="text-[11px] font-mono text-[#EAB308]">Key Required</span>
                      ) : (
                        <span className="text-[11px] font-mono text-[#38BDF8]">Zero-Key Public</span>
                      )}
                    </div>
                    <p className="text-xs text-[#71717A] dark:text-[#929292] mt-1">{p.docsNote || p.note}</p>
                    {p.lastTestStatus ? (
                      <p className="text-[11px] font-mono text-[#71717A] dark:text-[#929292] mt-1">
                        Last test: {p.lastTestStatus} ({formatRelativeTime(p.lastTestedAt)})
                      </p>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => void handleTestProvider(p.id)}
                      disabled={testingProvId === p.id}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${testingProvId === p.id ? 'animate-spin' : ''}`} />
                      Test
                    </button>
                    <button
                      type="button"
                      onClick={() => (editingProvId === p.id ? setEditingProvId(null) : openEditProvider(p))}
                      className="px-2.5 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer whitespace-nowrap"
                    >
                      {editingProvId === p.id ? 'Close' : 'Configure'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleProvider(p)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                        p.enabled
                          ? 'bg-[#22C55E]/15 text-[#22C55E]'
                          : 'bg-[#E4E4E7]/70 dark:bg-[#202020] text-[#71717A] dark:text-[#929292]'
                      }`}
                    >
                      {p.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                    {p.id.startsWith('prov.custom-') ? (
                      <button
                        type="button"
                        onClick={() => {
                          void mediaOsintApi.deleteProvider(p.id).then(() => refreshMeta());
                        }}
                        className="p-1.5 text-[#EF4444] hover:bg-[#EF4444]/10 rounded cursor-pointer"
                        aria-label={`Delete ${p.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>

                {editingProvId === p.id ? (
                  <div className="pt-3 border-t border-[#E4E4E7] dark:border-[#202020] grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      value={editUrl}
                      onChange={(e) => setEditUrl(e.target.value)}
                      placeholder="HTTPS Endpoint URL"
                      className="md:col-span-2 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] px-3 py-1.5 text-xs font-mono"
                    />
                    <input
                      type="password"
                      value={editKey}
                      onChange={(e) => setEditKey(e.target.value)}
                      placeholder={p.hasApiKey ? 'Replace encrypted API key…' : 'Enter new API key…'}
                      className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] px-3 py-1.5 text-xs font-mono"
                    />
                    <select
                      value={editAuthMethod}
                      onChange={(e) => setEditAuthMethod(e.target.value as 'none' | 'bearer' | 'header' | 'query')}
                      className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] px-3 py-1.5 text-xs"
                    >
                      <option value="none">No Auth Header</option>
                      <option value="bearer">Bearer Token</option>
                      <option value="header">Header Value</option>
                      <option value="query">Query Param</option>
                    </select>
                    <input
                      type="text"
                      value={editAuthHeader}
                      onChange={(e) => setEditAuthHeader(e.target.value)}
                      placeholder="Header / param name (e.g. x-apikey)"
                      className="rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] px-3 py-1.5 text-xs font-mono"
                    />
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={editRpm}
                        onChange={(e) => setEditRpm(e.target.value)}
                        className="w-20 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D] px-2.5 py-1.5 text-xs font-mono tabular-nums"
                        title="Rate limit RPM"
                      />
                      <button
                        type="button"
                        onClick={() => void saveProviderEdit(p.id)}
                        className="flex-1 px-3 py-1.5 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Save Secret Config
                      </button>
                      {p.hasApiKey ? (
                        <button
                          type="button"
                          onClick={() => {
                            void mediaOsintApi.updateProvider(p.id, { clearApiKey: true }).then(() => refreshMeta());
                          }}
                          className="px-2.5 py-1.5 rounded-md border border-[#EF4444]/40 text-xs text-[#EF4444] cursor-pointer whitespace-nowrap"
                        >
                          Clear Key
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6. LOOKUP HISTORY */}
      {tab === 'history' && (
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
          {history.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-[#71717A] dark:text-[#929292]">
              No OSINT lookups saved yet. Run any Domain, IP, Username, or Email check above.
            </div>
          ) : (
            <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
              {history.map((item) => (
                <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <p className="font-mono font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">
                      [{item.kind.toUpperCase()}] {item.target}
                    </p>
                    <p className="text-[#71717A] dark:text-[#929292] mt-0.5 tabular-nums">
                      {formatRelativeTime(item.createdAt)} · Stored locally in SQLite
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (item.kind === 'domain') {
                          setDomainRes(item.result as unknown as DomainIntelResult);
                          setTab('domain');
                        } else if (item.kind === 'ip') {
                          setIpRes(item.result as unknown as IpIntelResult);
                          setTab('ip');
                        } else if (item.kind === 'username') {
                          setUsernameRes(item.result as unknown as UsernameIntelResult);
                          setTab('username');
                        } else if (item.kind === 'email') {
                          setEmailRes(item.result as unknown as EmailOrgIntelResult);
                          setTab('email');
                        } else if (item.kind === 'social') {
                          setSocialRes(item.result as unknown as SocialSearchResult);
                          setTab('social');
                        }
                      }}
                      className="px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs hover:text-[#38BDF8] cursor-pointer"
                    >
                      Inspect
                    </button>
                    <button
                      type="button"
                      onClick={() => void mediaOsintApi.deleteOsintHistory(item.id).then(() => refreshMeta())}
                      className="p-1 text-[#EF4444] hover:bg-[#EF4444]/10 rounded cursor-pointer"
                      aria-label="Delete lookup"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
