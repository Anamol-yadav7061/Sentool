import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { Router, type Request, type Response } from 'express';
import { db } from '../db.ts';
import { getHostNetworkInterfaces } from '../network/diagnostics.ts';

function safeExecLines(cmd: string, args: string[], maxLines = 25): { ok: boolean; lines: string[]; note?: string } {
  try {
    const out = execFileSync(cmd, args, { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] });
    return {
      ok: true,
      lines: out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, maxLines),
    };
  } catch {
    return { ok: false, lines: [], note: `Command "${cmd}" is unavailable or restricted without elevated permissions.` };
  }
}

export function collectSystemSnapshot() {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;

  let distroName = `${os.type()} ${os.release()}`;
  if (process.platform === 'linux' && fs.existsSync('/etc/os-release')) {
    try {
      const osRel = fs.readFileSync('/etc/os-release', 'utf8');
      const m = osRel.match(/^PRETTY_NAME="?([^"\n]+)"?/m);
      if (m) distroName = m[1];
    } catch {
      // keep default
    }
  }

  // Storage mounts (non-privileged df -kP)
  const storage: { filesystem: string; mount: string; totalKb: number; usedKb: number; availableKb: number; usePct: string }[] = [];
  if (process.platform === 'linux' || process.platform === 'darwin') {
    const df = safeExecLines('df', ['-kP'], 20);
    if (df.ok) {
      for (const line of df.lines.slice(1)) {
        const cols = line.split(/\s+/);
        if (cols.length >= 6 && !cols[0].startsWith('tmpfs') && !cols[0].startsWith('devtmpfs')) {
          storage.push({
            filesystem: cols[0],
            totalKb: Number(cols[1]) || 0,
            usedKb: Number(cols[2]) || 0,
            availableKb: Number(cols[3]) || 0,
            usePct: cols[4] || '0%',
            mount: cols[5] || '/',
          });
        }
      }
    }
  }

  // Non-privileged process sample (ps)
  const ps = safeExecLines('ps', ['-eo', 'pid,comm,%cpu,%mem', '--sort=-%mem'], 18);
  const processes = ps.ok
    ? ps.lines.slice(1).map((line) => {
        const cols = line.trim().split(/\s+/);
        return {
          pid: Number(cols[0]) || 0,
          command: cols[1] || 'unknown',
          cpuPct: cols[2] || '0.0',
          memPct: cols[3] || '0.0',
        };
      })
    : [];

  // Services & packages (best-effort non-privileged Linux inspection)
  const services = safeExecLines('systemctl', ['list-units', '--type=service', '--state=running', '--no-pager', '--plain'], 15);
  const dpkg = safeExecLines('dpkg-query', ['-W', '-f=${Package}\t${Version}\n'], 20);

  const { interfaces } = getHostNetworkInterfaces();

  const platformProfiles = [
    {
      id: 'linux',
      name: 'Linux Distributions',
      activeOnThisHost: process.platform === 'linux',
      supportedModules: ['Distribution & Kernel', 'CPU / RAM / Load', 'Storage (df)', 'Network Interfaces (/proc/net/dev)', 'Non-privileged ps / dpkg / systemd'],
      permissionsRequired: ['No root needed for /proc, /etc/os-release, df, and unprivileged ps', 'CAP_NET_RAW only needed if external tcpdump/tshark live capture is desired'],
      notes: process.platform === 'linux' ? `Active host kernel: ${os.release()} (${distroName}).` : 'Inactive on non-Linux host.',
    },
    {
      id: 'windows',
      name: 'Windows 10 / 11',
      activeOnThisHost: process.platform === 'win32',
      supportedModules: ['OS & Build Info', 'CPU / Memory / Volumes', 'Network Adapters', 'Process Inventory (Get-Process)', 'WMI / Hardware via Desktop Tauri'],
      permissionsRequired: ['Standard user access covers CPU/RAM/NICs and unprivileged processes', 'Administrator + Npcap needed only for live NIC packet capture'],
      notes: process.platform === 'win32' ? 'Active Windows Node host.' : 'Host is not Windows; native Windows WMI queries require running SENTOOL on Windows.',
    },
    {
      id: 'macos',
      name: 'macOS (Intel & Apple Silicon)',
      activeOnThisHost: process.platform === 'darwin',
      supportedModules: ['macOS Version (sw_vers)', 'Hardware & Apple Silicon Unified Memory', 'Network Services (networksetup)', 'Storage & Launch Agents'],
      permissionsRequired: ['Standard user for sysctl / sw_vers / vm_stat', 'BPF group permissions only if using external tcpdump'],
      notes: process.platform === 'darwin' ? 'Active macOS host.' : 'Host is not macOS; Apple sysctl/hardware profiler runs only on macOS hosts.',
    },
    {
      id: 'android',
      name: 'Android & Termux Environment',
      activeOnThisHost: Boolean(process.env.TERMUX_VERSION || (process.env.PREFIX || '').includes('com.termux')),
      supportedModules: ['Responsive Web UI in Mobile Browsers', 'Termux Node.js Localhost Engine', 'Android Version & App Sandbox Storage', 'Network Info via Android Web APIs / Termux'],
      permissionsRequired: ['No root required for Web UI or Termux Node workspace', 'Storage permission required in Termux (`termux-setup-storage`)', 'Raw socket sniffing & battery daemon restricted by Android OS sandbox'],
      notes:
        process.env.TERMUX_VERSION
          ? `Termux runtime detected (${process.env.TERMUX_VERSION}).`
          : 'Mobile web browsers support dashboard/API workflows; full host telemetry on Android requires running SENTOOL inside Termux or native Android APK wrapper.',
    },
  ];

  return {
    host: {
      platform: process.platform,
      arch: process.arch,
      hostname: os.hostname(),
      distroName,
      kernelRelease: os.release(),
      uptimeSeconds: Math.round(os.uptime()),
      nodeVersion: process.version,
      loadAvg: os.loadavg().map((n) => Math.round(n * 100) / 100),
      cpuModel: cpus[0]?.model || 'Unknown CPU',
      cpuCores: cpus.length,
      memory: {
        totalBytes: totalMem,
        freeBytes: freeMem,
        usedBytes: usedMem,
        usedPct: Math.round((usedMem / Math.max(1, totalMem)) * 1000) / 10,
      },
      storage,
      interfaces: interfaces.map((i) => ({
        name: i.name,
        addresses: i.addresses.map((a) => `${a.family}:${a.address}`),
        rxBytes: i.rxBytes,
        txBytes: i.txBytes,
      })),
      processes,
      services: {
        available: services.ok,
        entries: services.lines,
        note: services.ok ? 'Unprivileged systemd running services.' : services.note || 'systemd unavailable in container.',
      },
      packages: {
        available: dpkg.ok,
        countSampled: dpkg.lines.length,
        entries: dpkg.lines,
        note: dpkg.ok ? 'Sampled via dpkg-query (first 20).' : dpkg.note || 'Package manager query unavailable.',
      },
    },
    platformProfiles,
    collectedAt: new Date().toISOString(),
  };
}

export function createSystemRouter(): Router {
  const router = Router();

  router.get('/info', (_req: Request, res: Response) => {
    const snap = collectSystemSnapshot();
    db.prepare(`UPDATE tools SET execution_count = execution_count + 1, last_used_at = ? WHERE id = 'sys.host-inspector'`).run(
      snap.collectedAt
    );
    res.json(snap);
  });

  return router;
}
