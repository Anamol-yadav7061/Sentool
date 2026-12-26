import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import tls from 'node:tls';
import { assertSafeOutboundUrl, isPrivateOrReservedIp, parseIpv4Cidr, safeFetch } from '../security.ts';

export interface HostInterfaceInfo {
  name: string;
  addresses: {
    address: string;
    family: 'IPv4' | 'IPv6';
    netmask: string;
    cidr: string | null;
    internal: boolean;
    mac: string;
  }[];
  rxBytes: number | null;
  txBytes: number | null;
  rxPackets: number | null;
  txPackets: number | null;
  rxErrors: number | null;
  txErrors: number | null;
}

export function getHostNetworkInterfaces(): {
  interfaces: HostInterfaceInfo[];
  procNetDevAvailable: boolean;
} {
  const raw = os.networkInterfaces();
  const devStats = new Map<
    string,
    { rxBytes: number; rxPackets: number; rxErrors: number; txBytes: number; txPackets: number; txErrors: number }
  >();
  let procNetDevAvailable = false;

  if (process.platform === 'linux' && fs.existsSync('/proc/net/dev')) {
    try {
      const content = fs.readFileSync('/proc/net/dev', 'utf8');
      procNetDevAvailable = true;
      for (const line of content.split('\n').slice(2)) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.includes(':')) continue;
        const [ifacePart, statsPart] = trimmed.split(':');
        const cols = statsPart.trim().split(/\s+/).map(Number);
        if (cols.length >= 11) {
          devStats.set(ifacePart.trim(), {
            rxBytes: cols[0] || 0,
            rxPackets: cols[1] || 0,
            rxErrors: cols[2] || 0,
            txBytes: cols[8] || 0,
            txPackets: cols[9] || 0,
            txErrors: cols[10] || 0,
          });
        }
      }
    } catch {
      procNetDevAvailable = false;
    }
  }

  const interfaces: HostInterfaceInfo[] = Object.entries(raw).map(([name, list]) => {
    const stats = devStats.get(name);
    return {
      name,
      addresses: (list ?? []).map((a) => ({
        address: a.address,
        family: a.family === 'IPv6' ? 'IPv6' : 'IPv4',
        netmask: a.netmask,
        cidr: a.cidr ?? null,
        internal: a.internal,
        mac: a.mac,
      })),
      rxBytes: stats ? stats.rxBytes : null,
      txBytes: stats ? stats.txBytes : null,
      rxPackets: stats ? stats.rxPackets : null,
      txPackets: stats ? stats.txPackets : null,
      rxErrors: stats ? stats.rxErrors : null,
      txErrors: stats ? stats.txErrors : null,
    };
  });

  return { interfaces, procNetDevAvailable };
}

function decodeProcHexIpV4(hex: string): string {
  if (hex.length !== 8) return hex;
  const bytes = [
    parseInt(hex.slice(6, 8), 16),
    parseInt(hex.slice(4, 6), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(0, 2), 16),
  ];
  return bytes.join('.');
}

const TCP_STATES: Record<string, string> = {
  '01': 'ESTABLISHED',
  '02': 'SYN_SENT',
  '03': 'SYN_RECV',
  '04': 'FIN_WAIT1',
  '05': 'FIN_WAIT2',
  '06': 'TIME_WAIT',
  '07': 'CLOSE',
  '08': 'CLOSE_WAIT',
  '09': 'LAST_ACK',
  '0A': 'LISTEN',
  '0B': 'CLOSING',
};

export interface SocketInventoryEntry {
  protocol: 'TCP' | 'UDP';
  localAddress: string;
  localPort: number;
  remoteAddress: string;
  remotePort: number;
  state: string;
}

export function getHostSocketInventory(): {
  supported: boolean;
  connections: SocketInventoryEntry[];
  note: string;
} {
  if (process.platform !== 'linux') {
    return {
      supported: false,
      connections: [],
      note: `/proc/net socket inventory requires Linux; host OS is ${process.platform}.`,
    };
  }

  const connections: SocketInventoryEntry[] = [];
  const parseFile = (filePath: string, protocol: 'TCP' | 'UDP') => {
    if (!fs.existsSync(filePath)) return;
    const lines = fs.readFileSync(filePath, 'utf8').split('\n').slice(1);
    for (const line of lines) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 4) continue;
      const [lIpHex, lPortHex] = cols[1].split(':');
      const [rIpHex, rPortHex] = cols[2].split(':');
      const stateHex = (cols[3] || '').toUpperCase();
      if (!lIpHex || !lPortHex) continue;
      connections.push({
        protocol,
        localAddress: decodeProcHexIpV4(lIpHex),
        localPort: parseInt(lPortHex, 16) || 0,
        remoteAddress: decodeProcHexIpV4(rIpHex || '00000000'),
        remotePort: parseInt(rPortHex || '0', 16) || 0,
        state: protocol === 'TCP' ? TCP_STATES[stateHex] || stateHex : stateHex === '07' ? 'UNCONN' : stateHex,
      });
    }
  };

  try {
    parseFile('/proc/net/tcp', 'TCP');
    parseFile('/proc/net/udp', 'UDP');
    return {
      supported: true,
      connections: connections.slice(0, 120),
      note: 'Passive non-privileged read of /proc/net/tcp and /proc/net/udp.',
    };
  } catch (err) {
    return {
      supported: false,
      connections: [],
      note: err instanceof Error ? err.message : 'Unable to inspect host socket tables.',
    };
  }
}

export function inspectIpv6Address(raw: string) {
  const cleaned = raw.trim().replace(/^\[|\]$/g, '').split('/')[0];
  if (net.isIP(cleaned) !== 6) {
    throw new Error('Provide a valid IPv6 address (e.g. 2001:4860:4860::8888 or ::1).');
  }
  // Expand compressed :: notation
  const halves = cleaned.split('::');
  if (halves.length > 2) throw new Error('Invalid IPv6 notation (multiple ::).');
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves[1] ? halves[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  const fullGroups = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right].map((g) =>
    g.padStart(4, '0').toLowerCase()
  );
  const expanded = fullGroups.join(':');
  const lower = expanded.toLowerCase();
  let scope = 'Global Unicast';
  if (lower === '0000:0000:0000:0000:0000:0000:0000:0001') scope = 'Loopback (::1)';
  else if (lower === '0000:0000:0000:0000:0000:0000:0000:0000') scope = 'Unspecified (::)';
  else if (lower.startsWith('fe80') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb'))
    scope = 'Link-Local (fe80::/10)';
  else if (lower.startsWith('fc') || lower.startsWith('fd')) scope = 'Unique Local (fc00::/7)';
  else if (lower.startsWith('ff')) scope = 'Multicast (ff00::/8)';

  return {
    input: raw.trim(),
    expanded,
    isPrivateOrReserved: isPrivateOrReservedIp(cleaned),
    scope,
    groups: fullGroups,
  };
}

export function inspectIpUtility(input: string) {
  const trimmed = input.trim();
  if (trimmed.includes('/') && !trimmed.includes(':')) {
    return { kind: 'ipv4-cidr', detail: parseIpv4Cidr(trimmed) };
  }
  if (trimmed.includes('/') && trimmed.includes(':')) {
    const [addrPart, prefixPart] = trimmed.split('/');
    const prefix = Number(prefixPart);
    if (net.isIP(addrPart.replace(/^\[|\]$/g, '')) === 6 && Number.isInteger(prefix) && prefix >= 0 && prefix <= 128) {
      return { kind: 'ipv6', detail: inspectIpv6Address(trimmed) };
    }
  }
  const ipVer = net.isIP(trimmed.replace(/^\[|\]$/g, ''));
  if (ipVer === 4) {
    return { kind: 'ipv4-cidr', detail: parseIpv4Cidr(`${trimmed}/32`) };
  }
  if (ipVer === 6) {
    return { kind: 'ipv6', detail: inspectIpv6Address(trimmed) };
  }
  throw new Error('Provide a valid IPv4 address, IPv4 CIDR (e.g. 10.0.0.0/24), or IPv6 address.');
}

export async function runDnsLookup(domainRaw: string) {
  const domain = domainRaw.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
    throw new Error('Enter a valid public domain name (e.g. example.com).');
  }
  const settle = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  };
  const [a, aaaa, mx, txt, ns, cname] = await Promise.all([
    settle(() => dns.resolve4(domain), [] as string[]),
    settle(() => dns.resolve6(domain), [] as string[]),
    settle(() => dns.resolveMx(domain), [] as { exchange: string; priority: number }[]),
    settle(() => dns.resolveTxt(domain), [] as string[][]),
    settle(() => dns.resolveNs(domain), [] as string[]),
    settle(() => dns.resolveCname(domain), [] as string[]),
  ]);
  return {
    domain,
    A: a,
    AAAA: aaaa,
    MX: mx,
    TXT: txt.map((parts) => parts.join('')),
    NS: ns,
    CNAME: cname,
    checkedAt: new Date().toISOString(),
  };
}

export async function probeTcpLatency(hostRaw: string, port = 443) {
  const targetUrl = hostRaw.startsWith('http://') || hostRaw.startsWith('https://')
    ? hostRaw
    : `https://${hostRaw.trim()}:${port}`;
  const parsed = await assertSafeOutboundUrl(targetUrl);
  const targetHost = parsed.hostname;
  const targetPort = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80));
  if (!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
    throw new Error('Port must be between 1 and 65535.');
  }

  const resolved = await dns.lookup(targetHost);
  if (isPrivateOrReservedIp(resolved.address)) {
    throw new Error(`Latency probe blocked for private/reserved IP (${resolved.address}).`);
  }

  const start = performance.now();
  await new Promise<void>((resolve, reject) => {
    const sock = net.connect({ host: resolved.address, port: targetPort, timeout: 4000 });
    sock.once('connect', () => {
      sock.destroy();
      resolve();
    });
    sock.once('timeout', () => {
      sock.destroy();
      reject(new Error(`TCP connection to ${targetHost}:${targetPort} timed out (4000ms).`));
    });
    sock.once('error', (err) => {
      sock.destroy();
      reject(err);
    });
  });
  const latencyMs = Math.round((performance.now() - start) * 100) / 100;

  return {
    host: targetHost,
    resolvedIp: resolved.address,
    port: targetPort,
    reachable: true,
    latencyMs,
    checkedAt: new Date().toISOString(),
  };
}

export async function inspectTlsCertificate(hostRaw: string, port = 443) {
  const targetHost = hostRaw.trim().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  await assertSafeOutboundUrl(`https://${targetHost}:${port}`);
  const start = performance.now();

  const certResult = await new Promise<Record<string, unknown>>((resolve, reject) => {
    const socket = tls.connect(
      {
        host: targetHost,
        port,
        servername: targetHost,
        rejectUnauthorized: false,
        timeout: 5000,
      },
      () => {
        const latencyMs = Math.round((performance.now() - start) * 100) / 100;
        const peer = socket.getPeerCertificate(true);
        const authorized = socket.authorized;
        const authError = socket.authorizationError;
        const protocol = socket.getProtocol();
        const cipher = socket.getCipher();
        socket.end();
        resolve({
          host: targetHost,
          port,
          authorized,
          authorizationError: authError ? String(authError) : null,
          protocol,
          cipher: cipher ? `${cipher.name} (${cipher.version})` : null,
          latencyMs,
          subject: peer.subject || null,
          issuer: peer.issuer || null,
          validFrom: peer.valid_from || null,
          validTo: peer.valid_to || null,
          fingerprint256: peer.fingerprint256 || null,
          serialNumber: peer.serialNumber || null,
          subjectAltName: peer.subjectaltname || null,
          checkedAt: new Date().toISOString(),
        });
      }
    );
    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error(`TLS handshake timed out for ${targetHost}:${port}.`));
    });
    socket.once('error', (err) => {
      socket.destroy();
      reject(err);
    });
  });

  return certResult;
}

export async function runHttpDiagnostics(urlRaw: string) {
  const normalized = urlRaw.trim().startsWith('http') ? urlRaw.trim() : `https://${urlRaw.trim()}`;
  const start = performance.now();
  const resp = await safeFetch(normalized, { method: 'GET', timeoutMs: 7000, maxBytes: 1024 * 1024 });
  const latencyMs = Math.round((performance.now() - start) * 100) / 100;

  const headers: Record<string, string> = {};
  resp.headers.forEach((v, k) => {
    headers[k] = v;
  });

  const bodyText = await resp.text();
  const securityHeaders = {
    strictTransportSecurity: Boolean(headers['strict-transport-security']),
    contentSecurityPolicy: Boolean(headers['content-security-policy']),
    xFrameOptions: Boolean(headers['x-frame-options']),
    xContentTypeOptions: Boolean(headers['x-content-type-options']),
    referrerPolicy: Boolean(headers['referrer-policy']),
  };

  return {
    url: normalized,
    finalUrl: resp.url || normalized,
    status: resp.status,
    statusText: resp.statusText,
    latencyMs,
    contentType: headers['content-type'] || 'unknown',
    contentLength: bodyText.length,
    headers,
    securityHeaders,
    preview: bodyText.slice(0, 1500),
    checkedAt: new Date().toISOString(),
  };
}

export async function fetchPublicIpOnDemand() {
  const resp = await safeFetch('https://api.ipify.org?format=json', { timeoutMs: 5000, maxBytes: 4096 });
  if (!resp.ok) {
    throw new Error(`Public IP endpoint returned HTTP ${resp.status}.`);
  }
  const data = (await resp.json()) as { ip: string };
  return {
    publicIp: data.ip,
    source: 'api.ipify.org (on-demand user request)',
    checkedAt: new Date().toISOString(),
  };
}
