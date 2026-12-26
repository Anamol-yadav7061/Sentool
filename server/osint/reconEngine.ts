import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import { db } from '../db.ts';
import {
  assertSafeOutboundUrl,
  decryptSecret,
  isPrivateOrReservedIp,
  safeFetch,
} from '../security.ts';
import type {
  DomainIntelResult,
  EmailOrgIntelResult,
  IpIntelResult,
  SocialPlatformHandoff,
  SocialSearchResult,
  UsernameIntelResult,
} from '../../src/types/mediaOsint.ts';

function getProviderCred(providerId: string): { enabled: boolean; endpointUrl: string; apiKey: string; authHeader: string } {
  let row:
    | { enabled: number; endpoint_url: string; encrypted_key: string | null; auth_header: string | null }
    | undefined;
  try {
    row = db
      .prepare(
        `SELECT p.enabled, p.endpoint_url, s.encrypted_key, s.auth_header
         FROM search_providers p
         LEFT JOIN provider_secrets s ON s.provider_id = p.id
         WHERE p.id = ?`
      )
      .get(providerId) as typeof row;
  } catch {
    // Engine can be imported before initDatabase() (e.g. standalone unit tests);
    // fail closed with no credentials rather than crashing.
    return { enabled: false, endpointUrl: '', apiKey: '', authHeader: 'Authorization' };
  }
  if (!row) return { enabled: false, endpointUrl: '', apiKey: '', authHeader: 'Authorization' };
  return {
    enabled: Boolean(row.enabled),
    endpointUrl: row.endpoint_url || '',
    apiKey: row.encrypted_key ? decryptSecret(row.encrypted_key) : '',
    authHeader: row.auth_header || 'Authorization',
  };
}

function normalizeDomainInput(raw: string): string {
  let clean = raw.trim().toLowerCase();
  if (!clean) throw new Error('Domain name is required.');
  if (clean.includes('://')) {
    clean = new URL(clean).hostname.toLowerCase();
  }
  clean = clean.replace(/\/.*$/, '').replace(/:\d+$/, '').replace(/^\.+|\.+$/g, '');
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(clean)) {
    throw new Error('Enter a valid public domain name such as example.org.');
  }
  if (clean.endsWith('.local') || clean.endsWith('.internal') || clean === 'localhost') {
    throw new Error('Local and internal hostnames are blocked from public OSINT lookups.');
  }
  return clean;
}

async function inspectTlsCert(domain: string): Promise<DomainIntelResult['tls']> {
  const fallback: DomainIntelResult['tls'] = {
    available: false,
    subjectCN: null,
    issuerOrg: null,
    validFrom: null,
    validTo: null,
    daysRemaining: null,
    fingerprint256: null,
    sanCount: 0,
    sanSample: [],
    error: null,
  };
  try {
    await assertSafeOutboundUrl(`https://${domain}:443/`);
  } catch (err) {
    return { ...fallback, error: err instanceof Error ? err.message : 'Blocked TLS target.' };
  }

  return new Promise((resolve) => {
    try {
      const socket = tls.connect(
        {
          host: domain,
          port: 443,
          servername: domain,
          rejectUnauthorized: false,
          timeout: 4500,
        },
        () => {
          try {
            const cert = socket.getPeerCertificate(false);
            if (!cert || Object.keys(cert).length === 0) {
              socket.destroy();
              resolve({ ...fallback, error: 'No TLS peer certificate returned.' });
              return;
            }
            const sanRaw = typeof cert.subjectaltname === 'string' ? cert.subjectaltname : '';
            const sans = sanRaw
              .split(',')
              .map((s) => s.trim().replace(/^DNS:/i, ''))
              .filter(Boolean);
            const validToMs = cert.valid_to ? Date.parse(cert.valid_to) : NaN;
            const daysRemaining = Number.isFinite(validToMs)
              ? Math.round((validToMs - Date.now()) / (1000 * 60 * 60 * 24))
              : null;

            const issuerObj = cert.issuer as unknown as Record<string, string | undefined> | undefined;
            const subjectObj = cert.subject as unknown as Record<string, string | undefined> | undefined;
            socket.destroy();
            resolve({
              available: true,
              subjectCN: subjectObj?.CN || null,
              issuerOrg: issuerObj?.O || issuerObj?.CN || null,
              validFrom: cert.valid_from || null,
              validTo: cert.valid_to || null,
              daysRemaining,
              fingerprint256: cert.fingerprint256 || null,
              sanCount: sans.length,
              sanSample: sans.slice(0, 12),
              error: null,
            });
          } catch (err) {
            socket.destroy();
            resolve({ ...fallback, error: err instanceof Error ? err.message : 'TLS inspection error.' });
          }
        }
      );

      socket.on('timeout', () => {
        socket.destroy();
        resolve({ ...fallback, error: 'TLS handshake timed out (port 443).' });
      });
      socket.on('error', (err) => {
        socket.destroy();
        resolve({ ...fallback, error: err.message || 'TLS connection failed.' });
      });
    } catch (err) {
      resolve({ ...fallback, error: err instanceof Error ? err.message : 'TLS connection failed.' });
    }
  });
}

async function inspectHttpHeadersAndTech(domain: string): Promise<DomainIntelResult['http']> {
  const target = `https://${domain}/`;
  try {
    const resp = await safeFetch(target, {
      method: 'GET',
      headers: { 'User-Agent': 'SENTOOL-OSINT-Inspector/3.0' },
      timeoutMs: 5000,
    });
    const html = (await resp.text()).slice(0, 60000);
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 160) : null;
    const serverHeader = resp.headers.get('server');
    const poweredBy = resp.headers.get('x-powered-by');

    const headerNames = [
      'strict-transport-security',
      'content-security-policy',
      'x-frame-options',
      'x-content-type-options',
      'referrer-policy',
      'permissions-policy',
    ];
    const securityHeaders = headerNames.map((name) => {
      const v = resp.headers.get(name);
      return { name, value: v ? v.slice(0, 140) : null, present: Boolean(v) };
    });

    const techs = new Set<string>();
    if (serverHeader) techs.add(`Server: ${serverHeader}`);
    if (poweredBy) techs.add(`Powered-By: ${poweredBy}`);
    if (resp.headers.get('cf-ray') || serverHeader?.toLowerCase().includes('cloudflare')) techs.add('Cloudflare CDN');
    if (resp.headers.get('x-vercel-id')) techs.add('Vercel');
    if (resp.headers.get('x-amz-cf-id')) techs.add('AWS CloudFront');
    const genMatch = html.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)["']/i);
    if (genMatch) techs.add(genMatch[1].slice(0, 60));
    if (html.includes('/wp-content/')) techs.add('WordPress');
    if (html.includes('__NEXT_DATA__') || html.includes('/_next/')) techs.add('Next.js');
    if (html.includes('data-reactroot') || html.includes('react-dom')) techs.add('React');

    return {
      reachable: true,
      finalUrl: resp.url,
      statusCode: resp.status,
      serverHeader,
      poweredBy,
      title,
      technologies: Array.from(techs),
      securityHeaders,
      error: null,
    };
  } catch (err) {
    return {
      reachable: false,
      finalUrl: null,
      statusCode: null,
      serverHeader: null,
      poweredBy: null,
      title: null,
      technologies: [],
      securityHeaders: [],
      error: err instanceof Error ? err.message : 'HTTPS request failed.',
    };
  }
}

export async function analyzeDomain(rawDomain: string): Promise<DomainIntelResult> {
  const domain = normalizeDomainInput(rawDomain);
  const collectedAt = new Date().toISOString();

  const [aRes, aaaaRes, mxRes, nsRes, txtRes, cnameRes, soaRes, dmarcRes] = await Promise.all([
    dns.resolve4(domain).catch(() => [] as string[]),
    dns.resolve6(domain).catch(() => [] as string[]),
    dns.resolveMx(domain).catch(() => [] as { exchange: string; priority: number }[]),
    dns.resolveNs(domain).catch(() => [] as string[]),
    dns.resolveTxt(domain).catch(() => [] as string[][]),
    dns.resolveCname(domain).catch(() => [] as string[]),
    dns.resolveSoa(domain).catch(() => null),
    dns.resolveTxt(`_dmarc.${domain}`).catch(() => [] as string[][]),
  ]);

  const txtFlat = txtRes.map((chunks) => chunks.join('')).filter(Boolean);
  const dmarcFlat = dmarcRes.map((chunks) => chunks.join('')).filter(Boolean);
  const spfRecord = txtFlat.find((r) => r.toLowerCase().startsWith('v=spf1')) ?? null;
  const dmarcRecord = dmarcFlat.find((r) => r.toLowerCase().startsWith('v=dmarc1')) ?? null;
  const dmarcPolicyMatch = dmarcRecord?.match(/\bp=([a-zA-Z]+)/i);

  const dkimSelectors = ['default', 'google', 'selector1', 'selector2', 'k1', 'mail'];
  const dkimChecks = await Promise.all(
    dkimSelectors.map(async (sel) => {
      const host = `${sel}._domainkey.${domain}`;
      const recs = await dns.resolveTxt(host).catch(() => [] as string[][]);
      const joined = recs.map((c) => c.join('')).find((r) => r.includes('v=DKIM1') || r.includes('p='));
      return joined ? { selector: sel, host, record: joined.slice(0, 140) } : null;
    })
  );

  // Run TLS, HTTP Headers, RDAP, and crt.sh in parallel
  const [tlsRes, httpRes, rdapRes, crtRes] = await Promise.all([
    inspectTlsCert(domain),
    inspectHttpHeadersAndTech(domain),
    (async () => {
      try {
        const resp = await safeFetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
          headers: { Accept: 'application/rdap+json, application/json', 'User-Agent': 'SENTOOL-OSINT/3.0' },
          timeoutMs: 5000,
        });
        if (!resp.ok) {
          return {
            available: false,
            registrar: null,
            status: [] as string[],
            events: [] as { action: string; date: string }[],
            nameservers: [] as string[],
            rawHandle: null,
            error: resp.status === 404 ? 'RDAP returned 404 (domain may be unregistered or TLD lacks RDAP).' : `RDAP HTTP ${resp.status}`,
          };
        }
        const data = (await resp.json()) as {
          handle?: string;
          status?: string[];
          events?: Array<{ eventAction?: string; eventDate?: string }>;
          nameservers?: Array<{ ldhName?: string }>;
          entities?: Array<{ roles?: string[]; vcardArray?: [string, Array<[string, Record<string, unknown>, string, string]>] }>;
        };
        let registrar: string | null = null;
        for (const ent of data.entities ?? []) {
          if (ent.roles?.includes('registrar') && Array.isArray(ent.vcardArray?.[1])) {
            const fn = ent.vcardArray[1].find((item) => item[0] === 'fn');
            if (fn?.[3]) registrar = String(fn[3]);
          }
        }
        return {
          available: true,
          registrar,
          status: (data.status ?? []).slice(0, 8),
          events: (data.events ?? [])
            .filter((e) => e.eventAction && e.eventDate)
            .map((e) => ({ action: String(e.eventAction), date: String(e.eventDate) })),
          nameservers: (data.nameservers ?? []).map((n) => String(n.ldhName || '')).filter(Boolean).slice(0, 10),
          rawHandle: data.handle ?? null,
          error: null,
        };
      } catch (err) {
        return {
          available: false,
          registrar: null,
          status: [] as string[],
          events: [] as { action: string; date: string }[],
          nameservers: [] as string[],
          rawHandle: null,
          error: err instanceof Error ? err.message : 'RDAP query unreachable.',
        };
      }
    })(),
    (async () => {
      try {
        const resp = await safeFetch(`https://crt.sh/?q=${encodeURIComponent(`%.${domain}`)}&output=json`, {
          headers: { 'User-Agent': 'SENTOOL-OSINT/3.0' },
          timeoutMs: 6000,
        });
        if (!resp.ok) {
          return { available: false, subdomains: [] as string[], issuers: [] as string[], certCount: 0, error: `crt.sh HTTP ${resp.status}` };
        }
        const entries = (await resp.json()) as Array<{ name_value?: string; issuer_name?: string }>;
        const subs = new Set<string>();
        const issuers = new Set<string>();
        for (const item of entries.slice(0, 300)) {
          for (const line of String(item.name_value || '').split('\n')) {
            const clean = line.trim().toLowerCase().replace(/^\*\./, '');
            if (clean && (clean === domain || clean.endsWith(`.${domain}`))) subs.add(clean);
          }
          if (item.issuer_name) {
            const oMatch = item.issuer_name.match(/O=([^,]+)/);
            issuers.add((oMatch ? oMatch[1] : item.issuer_name).trim().slice(0, 70));
          }
        }
        return {
          available: true,
          subdomains: Array.from(subs).sort().slice(0, 60),
          issuers: Array.from(issuers).slice(0, 10),
          certCount: entries.length,
          error: null,
        };
      } catch (err) {
        return {
          available: false,
          subdomains: [] as string[],
          issuers: [] as string[],
          certCount: 0,
          error: err instanceof Error ? err.message : 'crt.sh unavailable.',
        };
      }
    })(),
  ]);

  const hasDns = aRes.length > 0 || aaaaRes.length > 0 || nsRes.length > 0 || mxRes.length > 0;
  const availabilityHint = rdapRes.available
    ? 'Registered (confirmed via public RDAP registry record).'
    : hasDns
      ? 'Active DNS records resolved (domain appears registered).'
      : 'No DNS or RDAP record returned — may be unregistered or RDAP-restricted; confirm with an accredited registrar.';

  // Zero-key public threat intelligence check (abuse.ch URLhaus) + official CISA KEV reference
  const publicThreatIntel: NonNullable<DomainIntelResult['publicThreatIntel']> = [];
  try {
    const uhResp = await safeFetch('https://urlhaus-api.abuse.ch/v1/host/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'SENTOOL-OSINT/4.0',
      },
      body: `host=${encodeURIComponent(domain)}`,
      timeoutMs: 4500,
    });
    if (uhResp.status === 429) {
      publicThreatIntel.push({
        source: 'abuse.ch URLhaus',
        status: 'rate-limited',
        summary: 'Rate limited by URLhaus public endpoint.',
        referenceUrl: `https://urlhaus.abuse.ch/browse.php?search=${encodeURIComponent(domain)}`,
      });
    } else if (uhResp.status === 401 || uhResp.status === 403) {
      publicThreatIntel.push({
        source: 'abuse.ch URLhaus',
        status: 'unavailable',
        summary: `URLhaus API returned HTTP ${uhResp.status} (Auth-Key required on some endpoints); open browser link to inspect publicly.`,
        referenceUrl: `https://urlhaus.abuse.ch/browse.php?search=${encodeURIComponent(domain)}`,
      });
    } else if (uhResp.ok) {
      const uhJson = (await uhResp.json()) as { query_status?: string; url_count?: string | number };
      const count = Number(uhJson.url_count || 0);
      publicThreatIntel.push({
        source: 'abuse.ch URLhaus',
        status: 'queried',
        summary:
          uhJson.query_status === 'ok'
            ? `${count} historical/active malware URL report(s) matched.`
            : 'No URLhaus host reports returned.',
        referenceUrl: `https://urlhaus.abuse.ch/browse.php?search=${encodeURIComponent(domain)}`,
        urlCount: count,
      });
    } else {
      publicThreatIntel.push({
        source: 'abuse.ch URLhaus',
        status: 'error',
        summary: `URLhaus returned HTTP ${uhResp.status}.`,
        referenceUrl: `https://urlhaus.abuse.ch/browse.php?search=${encodeURIComponent(domain)}`,
      });
    }
  } catch (err) {
    publicThreatIntel.push({
      source: 'abuse.ch URLhaus',
      status: 'unavailable',
      summary: err instanceof Error ? err.message : 'URLhaus unreachable.',
      referenceUrl: `https://urlhaus.abuse.ch/browse.php?search=${encodeURIComponent(domain)}`,
    });
  }
  publicThreatIntel.push(
    {
      source: 'abuse.ch ThreatFox',
      status: 'unavailable',
      summary: 'Browser handoff to search public IOCs without an API key.',
      referenceUrl: `https://threatfox.abuse.ch/browse.php?search=${encodeURIComponent(domain)}`,
    },
    {
      source: 'AlienVault OTX',
      status: 'unavailable',
      summary: 'Public pulse overview in browser (no key needed to view).',
      referenceUrl: `https://otx.alienvault.com/indicator/domain/${encodeURIComponent(domain)}`,
    },
    {
      source: 'CISA KEV Catalog',
      status: 'unavailable',
      summary: 'Official U.S. CISA Known Exploited Vulnerabilities public catalog.',
      referenceUrl: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog',
    }
  );

  return {
    domain,
    collectedAt,
    dns: {
      a: aRes,
      aaaa: aaaaRes,
      mx: mxRes.sort((x, y) => x.priority - y.priority),
      ns: nsRes,
      txt: txtFlat.slice(0, 20),
      cname: cnameRes,
      soa: soaRes ? { ...soaRes } : null,
    },
    emailSecurity: {
      spfRecord,
      spfValid: Boolean(spfRecord),
      dmarcRecord,
      dmarcPolicy: dmarcPolicyMatch ? dmarcPolicyMatch[1].toLowerCase() : null,
      dkimSelectorsFound: dkimChecks.filter((d): d is NonNullable<typeof d> => d !== null),
    },
    tls: tlsRes,
    http: httpRes,
    rdap: rdapRes,
    certTransparency: crtRes,
    availabilityHint,
    publicThreatIntel,
    limitations: [
      'DKIM checks test common selector prefixes (default, google, selector1, selector2, k1, mail); custom selectors cannot be enumerated without an email header.',
      'Subdomains come from public Certificate Transparency logs (crt.sh), which only cover hosts issued public TLS certificates.',
      'RDAP availability differs across country-code TLDs (.in, .io, etc.).',
    ],
  };
}

// Uses centralized isPrivateOrReservedIp imported from ../security.ts

async function queryTeamCymruAsn(ip: string): Promise<IpIntelResult['asn']> {
  const empty: IpIntelResult['asn'] = {
    number: null,
    bgpPrefix: null,
    countryCode: null,
    registry: null,
    allocatedDate: null,
    asName: null,
    source: 'Team Cymru DNS',
  };
  try {
    let queryHost = '';
    if (net.isIPv4(ip)) {
      queryHost = `${ip.split('.').reverse().join('.')}.origin.asn.cymru.com`;
    } else {
      return { ...empty, source: 'Team Cymru DNS (IPv4 quick lookup)' };
    }
    const recs = await dns.resolveTxt(queryHost);
    const line = recs[0]?.join('') ?? '';
    if (!line) return empty;
    const cols = line.split('|').map((s) => s.trim());
    const asnNum = cols[0]?.split(' ')[0] ?? null;
    let asName: string | null = null;
    if (asnNum) {
      const asRec = await dns.resolveTxt(`AS${asnNum}.asn.cymru.com`).catch(() => [] as string[][]);
      const asLine = asRec[0]?.join('') ?? '';
      const asCols = asLine.split('|').map((s) => s.trim());
      asName = asCols[4] || asCols[3] || null;
    }
    return {
      number: asnNum ? `AS${asnNum}` : null,
      bgpPrefix: cols[1] || null,
      countryCode: cols[2] || null,
      registry: cols[3] || null,
      allocatedDate: cols[4] || null,
      asName,
      source: 'Team Cymru DNS (origin.asn.cymru.com)',
    };
  } catch {
    return empty;
  }
}

export async function analyzeIp(rawIp: string): Promise<IpIntelResult> {
  const ip = rawIp.trim();
  const ver = net.isIP(ip);
  if (ver !== 4 && ver !== 6) {
    throw new Error('Enter a valid IPv4 or IPv6 address.');
  }

  const collectedAt = new Date().toISOString();
  if (isPrivateOrReservedIp(ip)) {
    return {
      ip,
      ipVersion: ver,
      scope: 'private-or-reserved',
      collectedAt,
      reversePtr: [],
      asn: {
        number: null,
        bgpPrefix: null,
        countryCode: null,
        registry: null,
        allocatedDate: null,
        asName: 'Private / Reserved Range',
        source: 'Local RFC validation',
      },
      rdap: {
        available: false,
        networkName: null,
        handle: null,
        cidr: null,
        country: null,
        orgName: null,
        error: 'Private, loopback, or link-local IP addresses are not routed on the public Internet.',
      },
      approximateLocation: {
        available: false,
        country: null,
        region: null,
        city: null,
        isp: null,
        org: null,
        latitude: null,
        longitude: null,
        source: 'Local scope check',
        accuracyNotice: 'No external geolocation performed for private/reserved addresses.',
      },
      reputation: [
        {
          provider: 'Threat Reputation Feeds',
          status: 'skipped-private',
          summary: 'Skipped external reputation query for private/reserved IP address.',
          score: null,
          details: null,
        },
      ],
      limitations: ['External OSINT lookups only apply to publicly routable IP addresses.'],
    };
  }

  const [reversePtr, asn, rdap, geo, shodanInternetDb, ripeStat] = await Promise.all([
    dns.reverse(ip).catch(() => [] as string[]),
    queryTeamCymruAsn(ip),
    (async (): Promise<IpIntelResult['rdap']> => {
      try {
        const resp = await safeFetch(`https://rdap.org/ip/${encodeURIComponent(ip)}`, {
          headers: { Accept: 'application/rdap+json, application/json', 'User-Agent': 'SENTOOL-OSINT/3.0' },
          timeoutMs: 5000,
        });
        if (!resp.ok) {
          return {
            available: false,
            networkName: null,
            handle: null,
            cidr: null,
            country: null,
            orgName: null,
            error: `RDAP HTTP ${resp.status}`,
          };
        }
        const data = (await resp.json()) as {
          name?: string;
          handle?: string;
          country?: string;
          startAddress?: string;
          endAddress?: string;
          cidr0_cidrs?: Array<{ v4prefix?: string; v6prefix?: string; length?: number }>;
          entities?: Array<{ vcardArray?: [string, Array<[string, Record<string, unknown>, string, string]>] }>;
        };
        let orgName: string | null = null;
        for (const ent of data.entities ?? []) {
          if (Array.isArray(ent.vcardArray?.[1])) {
            const fn = ent.vcardArray[1].find((item) => item[0] === 'fn');
            if (fn?.[3]) {
              orgName = String(fn[3]);
              break;
            }
          }
        }
        const cidrObj = data.cidr0_cidrs?.[0];
        const cidr = cidrObj
          ? `${cidrObj.v4prefix || cidrObj.v6prefix}/${cidrObj.length}`
          : data.startAddress && data.endAddress
            ? `${data.startAddress} - ${data.endAddress}`
            : null;
        return {
          available: true,
          networkName: data.name || null,
          handle: data.handle || null,
          cidr,
          country: data.country || null,
          orgName,
          error: null,
        };
      } catch (err) {
        return {
          available: false,
          networkName: null,
          handle: null,
          cidr: null,
          country: null,
          orgName: null,
          error: err instanceof Error ? err.message : 'RDAP unavailable.',
        };
      }
    })(),
    (async (): Promise<IpIntelResult['approximateLocation']> => {
      try {
        const resp = await safeFetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
          headers: { 'User-Agent': 'SENTOOL-OSINT/3.0' },
          timeoutMs: 4500,
        });
        if (resp.ok) {
          const d = (await resp.json()) as {
            success?: boolean;
            country?: string;
            region?: string;
            city?: string;
            connection?: { isp?: string; org?: string };
            latitude?: number;
            longitude?: number;
          };
          if (d.success !== false && d.country) {
            return {
              available: true,
              country: d.country || null,
              region: d.region || null,
              city: d.city || null,
              isp: d.connection?.isp || null,
              org: d.connection?.org || null,
              latitude: typeof d.latitude === 'number' ? d.latitude : null,
              longitude: typeof d.longitude === 'number' ? d.longitude : null,
              source: 'ipwho.is public GeoIP',
              accuracyNotice:
                'Approximate ISP/regional PoP estimate only (city-level ±50 km). Never indicates physical street address or individual location.',
            };
          }
        }
      } catch {
        // Fallback below
      }
      return {
        available: false,
        country: null,
        region: null,
        city: null,
        isp: null,
        org: null,
        latitude: null,
        longitude: null,
        source: 'Regional GeoIP unavailable (ASN country only)',
        accuracyNotice: 'Public GeoIP API did not return city details.',
      };
    })(),
    // Zero-key Shodan InternetDB (passive open ports, CPEs, hostnames, CVEs)
    (async (): Promise<NonNullable<IpIntelResult['shodanInternetDb']>> => {
      try {
        const resp = await safeFetch(`https://internetdb.shodan.io/${encodeURIComponent(ip)}`, {
          headers: { 'User-Agent': 'SENTOOL-OSINT/4.0' },
          timeoutMs: 4500,
        });
        if (resp.status === 404) {
          return { available: false, ports: [], cpes: [], hostnames: [], tags: [], vulns: [], error: 'No InternetDB snapshot indexed for this IP.' };
        }
        if (!resp.ok) {
          return { available: false, ports: [], cpes: [], hostnames: [], tags: [], vulns: [], error: `InternetDB HTTP ${resp.status}` };
        }
        const d = (await resp.json()) as {
          ports?: number[];
          cpes?: string[];
          hostnames?: string[];
          tags?: string[];
          vulns?: string[];
        };
        return {
          available: true,
          ports: Array.isArray(d.ports) ? d.ports.slice(0, 60) : [],
          cpes: Array.isArray(d.cpes) ? d.cpes.slice(0, 20) : [],
          hostnames: Array.isArray(d.hostnames) ? d.hostnames.slice(0, 20) : [],
          tags: Array.isArray(d.tags) ? d.tags.slice(0, 20) : [],
          vulns: Array.isArray(d.vulns) ? d.vulns.slice(0, 30) : [],
          error: null,
        };
      } catch (err) {
        return {
          available: false,
          ports: [],
          cpes: [],
          hostnames: [],
          tags: [],
          vulns: [],
          error: err instanceof Error ? err.message : 'InternetDB unreachable.',
        };
      }
    })(),
    // Zero-key RIPEstat BGP network-info lookup
    (async (): Promise<NonNullable<IpIntelResult['ripeStat']>> => {
      try {
        const resp = await safeFetch(
          `https://stat.ripe.net/data/network-info/data.json?resource=${encodeURIComponent(ip)}`,
          { headers: { 'User-Agent': 'SENTOOL-OSINT/4.0' }, timeoutMs: 4500 }
        );
        if (!resp.ok) {
          return { available: false, asns: [], prefix: null, error: `RIPEstat HTTP ${resp.status}` };
        }
        const json = (await resp.json()) as { data?: { asns?: string[]; prefix?: string } };
        return {
          available: Boolean(json.data?.prefix || json.data?.asns?.length),
          asns: Array.isArray(json.data?.asns) ? json.data!.asns!.map((a) => `AS${String(a).replace(/^AS/i, '')}`) : [],
          prefix: json.data?.prefix || null,
          error: null,
        };
      } catch (err) {
        return { available: false, asns: [], prefix: null, error: err instanceof Error ? err.message : 'RIPEstat unreachable.' };
      }
    })(),
  ]);

  if (!geo.available) {
    geo.country = asn.countryCode || rdap?.country || null;
    geo.org = asn.asName || null;
  }

  // Optional configured reputation providers (VirusTotal / AbuseIPDB)
  const reputation: IpIntelResult['reputation'] = [];
  const vt = getProviderCred('prov.virustotal');
  if (vt.enabled && vt.apiKey) {
    try {
      const resp = await safeFetch(`https://www.virustotal.com/api/v3/ip_addresses/${encodeURIComponent(ip)}`, {
        headers: { 'x-apikey': vt.apiKey },
        timeoutMs: 5000,
      });
      if (resp.ok) {
        const json = (await resp.json()) as {
          data?: { attributes?: { last_analysis_stats?: Record<string, number>; reputation?: number } };
        };
        const stats = json.data?.attributes?.last_analysis_stats ?? {};
        reputation.push({
          provider: 'VirusTotal v3',
          status: 'queried',
          summary: `Malicious: ${stats.malicious ?? 0} · Suspicious: ${stats.suspicious ?? 0} · Harmless: ${stats.harmless ?? 0}`,
          score: stats.malicious ?? 0,
          details: stats,
        });
      } else {
        reputation.push({
          provider: 'VirusTotal v3',
          status: 'error',
          summary: `HTTP ${resp.status}`,
          score: null,
          details: null,
        });
      }
    } catch (err) {
      reputation.push({
        provider: 'VirusTotal v3',
        status: 'error',
        summary: err instanceof Error ? err.message : 'Request failed',
        score: null,
        details: null,
      });
    }
  } else {
    reputation.push({
      provider: 'VirusTotal v3',
      status: 'unconfigured',
      summary: 'Configure free/paid API key in Provider Manager to query VirusTotal reputation.',
      score: null,
      details: null,
    });
  }

  const abuse = getProviderCred('prov.abuseipdb');
  if (abuse.enabled && abuse.apiKey) {
    try {
      const resp = await safeFetch(
        `https://api.abuseipdb.com/api/v2/check?ipAddress=${encodeURIComponent(ip)}&maxAgeInDays=90`,
        {
          headers: { Key: abuse.apiKey, Accept: 'application/json' },
          timeoutMs: 5000,
        }
      );
      if (resp.ok) {
        const json = (await resp.json()) as {
          data?: { abuseConfidenceScore?: number; totalReports?: number; usageType?: string };
        };
        reputation.push({
          provider: 'AbuseIPDB',
          status: 'queried',
          summary: `Abuse score: ${json.data?.abuseConfidenceScore ?? 0}% · Reports: ${json.data?.totalReports ?? 0}`,
          score: json.data?.abuseConfidenceScore ?? 0,
          details: (json.data as Record<string, unknown>) ?? null,
        });
      } else {
        reputation.push({
          provider: 'AbuseIPDB',
          status: 'error',
          summary: `HTTP ${resp.status}`,
          score: null,
          details: null,
        });
      }
    } catch (err) {
      reputation.push({
        provider: 'AbuseIPDB',
        status: 'error',
        summary: err instanceof Error ? err.message : 'Request failed',
        score: null,
        details: null,
      });
    }
  } else {
    reputation.push({
      provider: 'AbuseIPDB',
      status: 'unconfigured',
      summary: 'Configure free/paid API key in Provider Manager to query AbuseIPDB confidence scores.',
      score: null,
      details: null,
    });
  }

  return {
    ip,
    ipVersion: ver,
    scope: 'public',
    collectedAt,
    reversePtr,
    asn,
    rdap,
    shodanInternetDb,
    ripeStat,
    approximateLocation: geo,
    reputation,
    limitations: [
      'IP geolocation reflects ISP routing region or anycast PoP and never locates private individuals.',
      'Shared VPNs, CDNs (Cloudflare, Fastly), and carrier-grade NAT IPs host unrelated traffic.',
      'Shodan InternetDB and RIPEstat are queried passively with zero API keys.',
    ],
  };
}

export async function analyzeUsername(rawUsername: string): Promise<UsernameIntelResult> {
  const clean = rawUsername.trim().replace(/^@/, '');
  if (!/^[a-zA-Z0-9._-]{2,40}$/.test(clean)) {
    throw new Error('Username must be 2–40 alphanumeric, dot, dash, or underscore characters.');
  }

  const collectedAt = new Date().toISOString();
  const base = clean.toLowerCase();
  const variations = Array.from(
    new Set([
      clean,
      base.replace(/[._-]/g, ''),
      `${base}_dev`,
      `${base}-sec`,
      `${base}.official`,
      `_${base}`,
      `${base}01`,
    ])
  );

  // Official GitHub REST API (uses optional token from encrypted store if set)
  const ghCred = getProviderCred('prov.github');
  const ghHeaders: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'SENTOOL-OSINT-Recon/3.0',
  };
  if (ghCred.apiKey) ghHeaders.Authorization = `Bearer ${ghCred.apiKey}`;

  let github: UsernameIntelResult['github'] = {
    found: false,
    login: null,
    name: null,
    bio: null,
    company: null,
    location: null,
    blog: null,
    publicRepos: 0,
    followers: 0,
    following: 0,
    createdAt: null,
    avatarUrl: null,
    htmlUrl: null,
    repositories: [],
    error: null,
  };

  try {
    const userResp = await safeFetch(`https://api.github.com/users/${encodeURIComponent(clean)}`, {
      headers: ghHeaders,
      timeoutMs: 5000,
    });
    if (userResp.ok) {
      const u = (await userResp.json()) as Record<string, unknown>;
      const reposResp = await safeFetch(
        `https://api.github.com/users/${encodeURIComponent(clean)}/repos?sort=updated&per_page=8`,
        { headers: ghHeaders, timeoutMs: 5000 }
      ).catch(() => null);
      const reposRaw =
        reposResp && reposResp.ok ? ((await reposResp.json()) as Array<Record<string, unknown>>) : [];
      github = {
        found: true,
        login: String(u.login || clean),
        name: u.name ? String(u.name) : null,
        bio: u.bio ? String(u.bio) : null,
        company: u.company ? String(u.company) : null,
        location: u.location ? String(u.location) : null,
        blog: u.blog ? String(u.blog) : null,
        publicRepos: Number(u.public_repos || 0),
        followers: Number(u.followers || 0),
        following: Number(u.following || 0),
        createdAt: u.created_at ? String(u.created_at) : null,
        avatarUrl: u.avatar_url ? String(u.avatar_url) : null,
        htmlUrl: u.html_url ? String(u.html_url) : null,
        repositories: reposRaw.slice(0, 8).map((r) => ({
          name: String(r.name || ''),
          fullName: String(r.full_name || ''),
          description: r.description ? String(r.description) : null,
          language: r.language ? String(r.language) : null,
          stars: Number(r.stargazers_count || 0),
          url: String(r.html_url || ''),
          updatedAt: String(r.updated_at || ''),
        })),
        error: null,
      };
    } else if (userResp.status !== 404) {
      github.error = `GitHub API HTTP ${userResp.status} (may be rate-limited; configure optional token in Provider Manager).`;
    }
  } catch (err) {
    github.error = err instanceof Error ? err.message : 'GitHub API unreachable.';
  }

  // Permitted public JSON/profile checks (strictly public APIs / unauthenticated HTTP status)
  const checkEndpoints: Array<{ platform: string; url: string; checkUrl: string; method: string }> = [
    {
      platform: 'GitLab',
      url: `https://gitlab.com/${encodeURIComponent(clean)}`,
      checkUrl: `https://gitlab.com/api/v4/users?username=${encodeURIComponent(clean)}`,
      method: 'Official GitLab Users API',
    },
    {
      platform: 'npm Registry',
      url: `https://www.npmjs.com/~${encodeURIComponent(clean)}`,
      checkUrl: `https://registry.npmjs.org/-/v1/search?text=maintainer:${encodeURIComponent(clean)}&size=1`,
      method: 'Public npm registry query',
    },
    {
      platform: 'PyPI',
      url: `https://pypi.org/user/${encodeURIComponent(clean)}/`,
      checkUrl: `https://pypi.org/user/${encodeURIComponent(clean)}/`,
      method: 'Public profile HTTP check',
    },
    {
      platform: 'Hacker News',
      url: `https://news.ycombinator.com/user?id=${encodeURIComponent(clean)}`,
      checkUrl: `https://hacker-news.firebaseio.com/v0/user/${encodeURIComponent(clean)}.json`,
      method: 'Official HN Firebase API',
    },
    {
      platform: 'Dev.to',
      url: `https://dev.to/${encodeURIComponent(clean)}`,
      checkUrl: `https://dev.to/api/users/by_username?url=${encodeURIComponent(clean)}`,
      method: 'Public Forem API',
    },
    {
      platform: 'Keybase',
      url: `https://keybase.io/${encodeURIComponent(clean)}`,
      checkUrl: `https://keybase.io/_/api/1.0/user/lookup.json?username=${encodeURIComponent(clean)}`,
      method: 'Public Keybase API',
    },
  ];

  const platformChecks = await Promise.all(
    checkEndpoints.map(async (ep) => {
      try {
        const resp = await safeFetch(ep.checkUrl, {
          headers: { 'User-Agent': 'SENTOOL-OSINT/3.0' },
          timeoutMs: 4500,
        });
        if (resp.status === 429) {
          return {
            platform: ep.platform,
            profileUrl: ep.url,
            status: 'rate-limited' as const,
            httpStatus: 429,
            method: ep.method,
            note: 'Rate limited by upstream provider.',
          };
        }
        if (ep.platform === 'GitLab' && resp.ok) {
          const arr = (await resp.json()) as unknown[];
          return {
            platform: ep.platform,
            profileUrl: ep.url,
            status: arr.length > 0 ? ('exists' as const) : ('available-or-not-found' as const),
            httpStatus: resp.status,
            method: ep.method,
            note: arr.length > 0 ? 'Matching GitLab handle returned.' : 'No public GitLab user found.',
          };
        }
        if (ep.platform === 'npm Registry' && resp.ok) {
          const obj = (await resp.json()) as { total?: number };
          return {
            platform: ep.platform,
            profileUrl: ep.url,
            status: (obj.total ?? 0) > 0 ? ('exists' as const) : ('available-or-not-found' as const),
            httpStatus: resp.status,
            method: ep.method,
            note: (obj.total ?? 0) > 0 ? `${obj.total} published package(s) found.` : 'No maintained public npm packages.',
          };
        }
        if (ep.platform === 'Hacker News' && resp.ok) {
          const obj = (await resp.json()) as { id?: string } | null;
          return {
            platform: ep.platform,
            profileUrl: ep.url,
            status: obj?.id ? ('exists' as const) : ('available-or-not-found' as const),
            httpStatus: resp.status,
            method: ep.method,
            note: obj?.id ? 'Public HN user object exists.' : 'HN user not found.',
          };
        }
        if (ep.platform === 'Keybase' && resp.ok) {
          const obj = (await resp.json()) as { them?: { id?: string } };
          return {
            platform: ep.platform,
            profileUrl: ep.url,
            status: obj?.them?.id ? ('exists' as const) : ('available-or-not-found' as const),
            httpStatus: resp.status,
            method: ep.method,
            note: obj?.them?.id ? 'Public Keybase identity record present.' : 'No Keybase identity found.',
          };
        }
        return {
          platform: ep.platform,
          profileUrl: ep.url,
          status: resp.ok ? ('exists' as const) : ('available-or-not-found' as const),
          httpStatus: resp.status,
          method: ep.method,
          note: resp.ok ? `HTTP ${resp.status} public response` : `HTTP ${resp.status}`,
        };
      } catch (err) {
        return {
          platform: ep.platform,
          profileUrl: ep.url,
          status: 'error' as const,
          httpStatus: null,
          method: ep.method,
          note: err instanceof Error ? err.message : 'Network error',
        };
      }
    })
  );

  // Include GitHub row at the top
  const normalizedChecks: UsernameIntelResult['platformChecks'] = [
    {
      platform: 'GitHub',
      profileUrl: github.htmlUrl || `https://github.com/${encodeURIComponent(clean)}`,
      status: github.found ? 'exists' : github.error ? 'error' : 'available-or-not-found',
      httpStatus: github.found ? 200 : github.error ? null : 404,
      method: 'Official GitHub REST API',
      note: github.found
        ? `${github.publicRepos} public repos · ${github.followers} followers`
        : github.error || 'No public GitHub account found.',
    },
    ...platformChecks,
  ];

  return {
    username: clean,
    collectedAt,
    variations,
    github,
    platformChecks: normalizedChecks,
    externalToolHandoffs: [
      {
        name: 'WhatsMyName Web',
        url: `https://whatsmyname.app/?q=${encodeURIComponent(clean)}`,
        note: 'Open-source community username index in your browser.',
      },
      {
        name: 'Sherlock Project (CLI)',
        url: 'https://github.com/sherlock-project/sherlock',
        note: 'MIT-licensed open-source CLI tool for broader public username discovery.',
      },
      {
        name: 'Maigret Project (CLI)',
        url: 'https://github.com/soxoj/maigret',
        note: 'MIT-licensed open-source CLI dossier tool for authorized public checks.',
      },
      {
        name: 'GitHub Code / Users Search',
        url: `https://github.com/search?q=${encodeURIComponent(clean)}&type=users`,
        note: 'Search exact public GitHub user handles.',
      },
    ],
    limitations: [
      'Identical handles on different websites may belong to completely different people.',
      'An HTTP 200 status alone is never proof that an account belongs to a specific person.',
      'Only unauthenticated public APIs and permitted public URLs are queried; private accounts and authenticated platforms are never scraped.',
    ],
  };
}

export async function analyzeEmailOrg(rawEmail: string): Promise<EmailOrgIntelResult> {
  const email = rawEmail.trim();
  const syntaxRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;
  const syntaxValid = syntaxRegex.test(email);
  if (!syntaxValid) {
    throw new Error('Enter a valid email syntax such as security@example.org.');
  }

  const atIdx = email.lastIndexOf('@');
  const localPart = email.slice(0, atIdx);
  const domain = normalizeDomainInput(email.slice(atIdx + 1));
  const disposableDomains = new Set([
    'mailinator.com',
    'tempmail.com',
    'guerrillamail.com',
    '10minutemail.com',
    'yopmail.com',
    'trashmail.com',
  ]);
  const disposableHint = disposableDomains.has(domain);
  const collectedAt = new Date().toISOString();

  const [mxRes, txtRes, dmarcRes, domIntel] = await Promise.all([
    dns.resolveMx(domain).catch(() => [] as { exchange: string; priority: number }[]),
    dns.resolveTxt(domain).catch(() => [] as string[][]),
    dns.resolveTxt(`_dmarc.${domain}`).catch(() => [] as string[][]),
    analyzeDomain(domain).catch(() => null),
  ]);

  const spfRecord = txtRes.map((c) => c.join('')).find((r) => r.toLowerCase().startsWith('v=spf1')) ?? null;
  const dmarcRecord = dmarcRes.map((c) => c.join('')).find((r) => r.toLowerCase().startsWith('v=dmarc1')) ?? null;

  // Optional authorized HIBP v3 breach metadata lookup ONLY if key is configured
  const hibp = getProviderCred('prov.hibp');
  let breachCheck: EmailOrgIntelResult['breachCheck'] = {
    status: 'unconfigured',
    provider: 'Have I Been Pwned v3',
    breaches: [],
    note: 'Configure an authorized HIBP API key in Provider Manager to check public breach disclosures. SENTOOL never searches passwords or accesses mailboxes.',
  };

  if (hibp.enabled && hibp.apiKey) {
    try {
      const resp = await safeFetch(
        `https://haveibeenpwned.com/api/v3/breachedaccount/${encodeURIComponent(email)}?truncateResponse=false`,
        {
          headers: {
            'hibp-api-key': hibp.apiKey,
            'User-Agent': 'SENTOOL-OSINT-Verification',
          },
          timeoutMs: 5000,
        }
      );
      if (resp.status === 404) {
        breachCheck = {
          status: 'not-found',
          provider: 'Have I Been Pwned v3',
          breaches: [],
          note: 'No public breaches returned by HIBP for this address.',
        };
      } else if (resp.ok) {
        const list = (await resp.json()) as Array<{
          Name?: string;
          Title?: string;
          BreachDate?: string;
          DataClasses?: string[];
        }>;
        breachCheck = {
          status: 'configured-ok',
          provider: 'Have I Been Pwned v3',
          breaches: list.slice(0, 20).map((b) => ({
            name: String(b.Name || ''),
            title: String(b.Title || b.Name || ''),
            breachDate: String(b.BreachDate || ''),
            dataClasses: Array.isArray(b.DataClasses) ? b.DataClasses.slice(0, 10) : [],
          })),
          note: `${list.length} public breach notice(s) returned by HIBP.`,
        };
      } else {
        breachCheck = {
          status: 'error',
          provider: 'Have I Been Pwned v3',
          breaches: [],
          note: `HIBP HTTP ${resp.status}`,
        };
      }
    } catch (err) {
      breachCheck = {
        status: 'error',
        provider: 'Have I Been Pwned v3',
        breaches: [],
        note: err instanceof Error ? err.message : 'HIBP request failed.',
      };
    }
  }

  return {
    email,
    syntaxValid,
    localPart,
    domain,
    disposableHint,
    collectedAt,
    mxRecords: mxRes.sort((a, b) => a.priority - b.priority),
    spfRecord,
    dmarcRecord,
    dkimSelectorsFound: domIntel?.emailSecurity.dkimSelectorsFound ?? [],
    organization: {
      rdapHandle: domIntel?.rdap.registrar || domIntel?.rdap.rawHandle || null,
      registrar: domIntel?.rdap.registrar || null,
      websiteTitle: domIntel?.http.title || null,
      tlsOrg: domIntel?.tls.issuerOrg || null,
      tlsSubjectCN: domIntel?.tls.subjectCN || null,
    },
    breachCheck,
    officialHandoffs: [
      {
        name: 'Have I Been Pwned (Official)',
        url: `https://haveibeenpwned.com/account/${encodeURIComponent(email)}`,
        note: 'Check official breach disclosures directly in your browser.',
      },
      {
        name: 'h8mail (Open-Source CLI)',
        url: 'https://github.com/khast3x/h8mail',
        note: 'Open-source email OSINT tool documentation (install locally if desired).',
      },
    ],
    limitations: [
      'Email domain verification checks DNS MX/SPF/DKIM/DMARC policies and never probes SMTP mailboxes or verifies personal inboxes.',
      'Password discovery and credential stuffing are strictly prohibited and excluded.',
    ],
  };
}

/**
 * Generates legitimate public social media search & profile browser handoffs
 * plus optional permitted unauthenticated API checks (GitHub & Reddit JSON).
 * Never scrapes logins, bypasses anti-bot walls, or collects private messages.
 */
export async function analyzeSocialPublic(rawQuery: string): Promise<SocialSearchResult> {
  const clean = rawQuery.trim().replace(/^@/, '');
  if (!clean || clean.length < 2 || clean.length > 64) {
    throw new Error('Enter a public username, handle, or keyword (2–64 characters).');
  }
  const encoded = encodeURIComponent(clean);
  const handleSafe = clean.replace(/[^a-zA-Z0-9._-]/g, '');
  const encHandle = encodeURIComponent(handleSafe || clean);
  const now = new Date().toISOString();

  const platforms: SocialPlatformHandoff[] = [
    {
      platform: 'GitHub',
      handleOrQuery: handleSafe || clean,
      profileUrl: `https://github.com/${encHandle}`,
      searchUrl: `https://github.com/search?q=${encoded}&type=users`,
      mode: 'public-api-verified',
      status: 'handoff-only',
      summary: 'Pending public API check…',
      checkedAt: now,
    },
    {
      platform: 'Reddit',
      handleOrQuery: handleSafe || clean,
      profileUrl: `https://www.reddit.com/user/${encHandle}/`,
      searchUrl: `https://www.reddit.com/search/?q=${encoded}`,
      mode: 'public-api-verified',
      status: 'handoff-only',
      summary: 'Pending public JSON check…',
      checkedAt: now,
    },
    {
      platform: 'YouTube',
      handleOrQuery: clean,
      profileUrl: `https://www.youtube.com/@${encHandle}`,
      searchUrl: `https://www.youtube.com/results?search_query=${encoded}`,
      mode: 'browser-handoff',
      status: 'handoff-only',
      summary: 'Official browser handoff (requires browser view; no login bypass).',
      checkedAt: now,
    },
    {
      platform: 'X (Twitter)',
      handleOrQuery: handleSafe || clean,
      profileUrl: `https://x.com/${encHandle}`,
      searchUrl: `https://x.com/search?q=${encoded}`,
      mode: 'browser-handoff',
      status: 'handoff-only',
      summary: 'Official browser handoff (automated scraping restricted by platform).',
      checkedAt: now,
    },
    {
      platform: 'Instagram',
      handleOrQuery: handleSafe || clean,
      profileUrl: `https://www.instagram.com/${encHandle}/`,
      searchUrl: `https://www.instagram.com/explore/tags/${encHandle}/`,
      mode: 'browser-handoff',
      status: 'handoff-only',
      summary: 'Official browser handoff (login wall / anti-bot respected).',
      checkedAt: now,
    },
    {
      platform: 'Facebook',
      handleOrQuery: clean,
      profileUrl: `https://www.facebook.com/${encHandle}`,
      searchUrl: `https://www.facebook.com/search/top?q=${encoded}`,
      mode: 'browser-handoff',
      status: 'handoff-only',
      summary: 'Official browser handoff (private profiles never accessed).',
      checkedAt: now,
    },
    {
      platform: 'LinkedIn',
      handleOrQuery: clean,
      profileUrl: `https://www.linkedin.com/in/${encHandle}/`,
      searchUrl: `https://www.linkedin.com/search/results/all/?keywords=${encoded}`,
      mode: 'browser-handoff',
      status: 'handoff-only',
      summary: 'Official browser handoff (authentication respected).',
      checkedAt: now,
    },
    {
      platform: 'TikTok',
      handleOrQuery: handleSafe || clean,
      profileUrl: `https://www.tiktok.com/@${encHandle}`,
      searchUrl: `https://www.tiktok.com/search?q=${encoded}`,
      mode: 'browser-handoff',
      status: 'handoff-only',
      summary: 'Official browser handoff (anti-bot protections respected).',
      checkedAt: now,
    },
    {
      platform: 'Telegram (Public Channels)',
      handleOrQuery: handleSafe || clean,
      profileUrl: `https://t.me/${encHandle}`,
      searchUrl: `https://t.me/s/${encHandle}`,
      mode: 'browser-handoff',
      status: 'handoff-only',
      summary: 'Public channel preview link only; private chats are never accessible.',
      checkedAt: now,
    },
  ];

  // Query only permitted unauthenticated public JSON endpoints in parallel
  const [ghCheck, rdCheck] = await Promise.all([
    (async () => {
      if (!handleSafe || handleSafe.length < 2) return null;
      const ghCred = getProviderCred('prov.github');
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'SENTOOL-Social-OSINT/4.0',
      };
      if (ghCred.apiKey) headers.Authorization = `Bearer ${ghCred.apiKey}`;
      try {
        const resp = await safeFetch(`https://api.github.com/users/${encodeURIComponent(handleSafe)}`, {
          headers,
          timeoutMs: 4500,
        });
        if (resp.status === 429) return { status: 'rate-limited' as const, summary: 'GitHub API rate limit reached.' };
        if (resp.status === 404) return { status: 'not-found' as const, summary: 'No public GitHub user matched this handle.' };
        if (resp.ok) {
          const u = (await resp.json()) as { public_repos?: number; followers?: number; name?: string };
          return {
            status: 'found' as const,
            summary: `Public account found${u.name ? ` (${u.name})` : ''} · ${u.public_repos ?? 0} repos · ${u.followers ?? 0} followers`,
          };
        }
        return { status: 'error' as const, summary: `GitHub API HTTP ${resp.status}.` };
      } catch (err) {
        return { status: 'error' as const, summary: err instanceof Error ? err.message : 'GitHub unreachable.' };
      }
    })(),
    (async () => {
      if (!handleSafe || handleSafe.length < 3) return null;
      try {
        const resp = await safeFetch(`https://www.reddit.com/user/${encodeURIComponent(handleSafe)}/about.json`, {
          headers: { 'User-Agent': 'SENTOOL-Social-OSINT/4.0' },
          timeoutMs: 4500,
        });
        if (resp.status === 429) return { status: 'rate-limited' as const, summary: 'Reddit rate-limited; use official browser link.' };
        if (resp.status === 404) return { status: 'not-found' as const, summary: 'No public Reddit user matched this handle.' };
        if (resp.status === 403) return { status: 'handoff-only' as const, summary: 'Blocked by platform anti-bot; use official browser link.' };
        if (resp.ok) {
          const json = (await resp.json()) as { data?: { total_karma?: number; is_suspended?: boolean } };
          if (json.data?.is_suspended) {
            return { status: 'found' as const, summary: 'Public account exists (suspended notice returned).' };
          }
          return {
            status: 'found' as const,
            summary: `Public Reddit account returned · karma ${json.data?.total_karma ?? 0}`,
          };
        }
        return { status: 'handoff-only' as const, summary: `HTTP ${resp.status} — open official browser link.` };
      } catch {
        return { status: 'handoff-only' as const, summary: 'Use official browser link to view public Reddit search.' };
      }
    })(),
  ]);

  if (ghCheck) {
    platforms[0].status = ghCheck.status;
    platforms[0].summary = ghCheck.summary;
  }
  if (rdCheck) {
    platforms[1].status = rdCheck.status;
    platforms[1].summary = rdCheck.summary;
  }

  return {
    query: clean,
    collectedAt: now,
    platforms,
    limitations: [
      'SENTOOL never bypasses login walls, CAPTCHAs, or anti-bot restrictions.',
      'Matching handles across platforms do NOT prove the same individual owns those accounts.',
      'Platforms restricting automated access are explicitly marked as browser handoffs.',
    ],
  };
}
