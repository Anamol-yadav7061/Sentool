import fs from 'node:fs';

export const MAX_PCAP_BYTES = 25 * 1024 * 1024;
export const MAX_PARSED_PACKETS = 25_000;

export interface ParsedPacket {
  index: number;
  timestampSec: number;
  length: number;
  capturedLength: number;
  protocol: string;
  srcIp: string;
  dstIp: string;
  srcPort: number | null;
  dstPort: number | null;
  tcpFlags: string[];
  info: string;
  dnsQuery?: string;
  tlsSni?: string;
  httpSummary?: string;
}

export interface PcapSummary {
  format: 'pcap' | 'pcapng';
  endianness: 'little' | 'big';
  linkType: number;
  linkLayerName: string;
  packetCount: number;
  totalParsedPackets: number;
  truncated: boolean;
  totalBytes: number;
  durationSec: number;
  startTimeIso: string | null;
  endTimeIso: string | null;
  protocols: { protocol: string; count: number; bytes: number; sharePct: number }[];
  topTalkers: { ip: string; packets: number; bytes: number; role: 'source' | 'destination' | 'both' }[];
  flows: {
    key: string;
    srcIp: string;
    srcPort: number | null;
    dstIp: string;
    dstPort: number | null;
    protocol: string;
    packets: number;
    bytes: number;
    appHint: string;
  }[];
  dnsQueries: { query: string; qtype: string; srcIp: string; count: number }[];
  tlsSniHosts: { serverName: string; dstIp: string; count: number }[];
  httpRequests: { method: string; host: string; path: string; srcIp: string; dstIp: string }[];
  timelineBuckets: { label: string; startOffsetSec: number; endOffsetSec: number; packets: number; bytes: number }[];
  anomalies: { severity: 'low' | 'medium' | 'high'; type: string; detail: string }[];
}

export interface PcapParseResult {
  format: 'pcap' | 'pcapng';
  summary: PcapSummary;
  packets: ParsedPacket[];
}

function formatIpv4(buf: Buffer, offset: number): string {
  if (offset + 4 > buf.length) return '0.0.0.0';
  return `${buf[offset]}.${buf[offset + 1]}.${buf[offset + 2]}.${buf[offset + 3]}`;
}

function formatIpv6(buf: Buffer, offset: number): string {
  if (offset + 16 > buf.length) return '::';
  const groups: string[] = [];
  for (let i = 0; i < 16; i += 2) {
    groups.push(buf.readUInt16BE(offset + i).toString(16));
  }
  // Compact longest zero run cleanly
  return groups.join(':').replace(/(^|:)0(:0)+(:|$)/, '::');
}

function linkLayerLabel(linkType: number): string {
  switch (linkType) {
    case 1:
      return 'Ethernet (DLT_EN10MB)';
    case 0:
    case 108:
      return 'Loopback / NULL';
    case 101:
    case 12:
      return 'Raw IP';
    case 113:
      return 'Linux Cooked Capture (SLL)';
    case 276:
      return 'Linux Cooked Capture v2 (SLL2)';
    default:
      return `LinkType ${linkType}`;
  }
}

function decodeDnsName(buf: Buffer, startOffset: number, payloadStart: number): { name: string; nextOffset: number } | null {
  let offset = startOffset;
  const labels: string[] = [];
  let jumped = false;
  let endOffset = startOffset;
  let hops = 0;

  while (offset < buf.length && hops < 24) {
    hops++;
    const len = buf[offset];
    if (len === 0) {
      if (!jumped) endOffset = offset + 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (offset + 1 >= buf.length) return null;
      const ptr = ((len & 0x3f) << 8) | buf[offset + 1];
      if (!jumped) endOffset = offset + 2;
      offset = payloadStart + ptr;
      jumped = true;
      continue;
    }
    if (offset + 1 + len > buf.length) return null;
    labels.push(buf.subarray(offset + 1, offset + 1 + len).toString('ascii').replace(/[^\x20-\x7e]/g, ''));
    offset += 1 + len;
    if (!jumped) endOffset = offset;
  }

  const name = labels.filter(Boolean).join('.');
  return name ? { name, nextOffset: endOffset } : null;
}

function dnsQtypeName(qtype: number): string {
  switch (qtype) {
    case 1:
      return 'A';
    case 2:
      return 'NS';
    case 5:
      return 'CNAME';
    case 12:
      return 'PTR';
    case 15:
      return 'MX';
    case 16:
      return 'TXT';
    case 28:
      return 'AAAA';
    case 33:
      return 'SRV';
    case 65:
      return 'HTTPS';
    default:
      return `TYPE${qtype}`;
  }
}

function extractTlsClientHelloSni(payload: Buffer): string | null {
  // TLS Record header (5 bytes): ContentType=22 (0x16), Version(2), Length(2)
  if (payload.length < 43 || payload[0] !== 0x16) return null;
  // Handshake header at offset 5: HandshakeType=1 (0x01 ClientHello)
  if (payload[5] !== 0x01) return null;
  let pos = 5 + 4 + 2 + 32; // past record + handshake hdr + version + random
  if (pos >= payload.length) return null;
  const sessionIdLen = payload[pos];
  pos += 1 + sessionIdLen;
  if (pos + 2 > payload.length) return null;
  const cipherLen = payload.readUInt16BE(pos);
  pos += 2 + cipherLen;
  if (pos + 1 > payload.length) return null;
  const compLen = payload[pos];
  pos += 1 + compLen;
  if (pos + 2 > payload.length) return null;
  const extTotalLen = payload.readUInt16BE(pos);
  pos += 2;
  const extEnd = Math.min(payload.length, pos + extTotalLen);

  while (pos + 4 <= extEnd) {
    const extType = payload.readUInt16BE(pos);
    const extLen = payload.readUInt16BE(pos + 2);
    pos += 4;
    if (pos + extLen > extEnd) break;
    if (extType === 0x0000 && extLen >= 5) {
      // Server Name Indication extension
      const sniListLen = payload.readUInt16BE(pos);
      let sniPos = pos + 2;
      const sniEnd = Math.min(pos + extLen, sniPos + sniListLen);
      while (sniPos + 3 <= sniEnd) {
        const nameType = payload[sniPos];
        const nameLen = payload.readUInt16BE(sniPos + 1);
        sniPos += 3;
        if (sniPos + nameLen > sniEnd) break;
        if (nameType === 0) {
          const host = payload.subarray(sniPos, sniPos + nameLen).toString('ascii');
          if (/^[a-zA-Z0-9._-]+$/.test(host)) return host;
        }
        sniPos += nameLen;
      }
    }
    pos += extLen;
  }
  return null;
}

function inspectHttpPayload(payload: Buffer): {
  summary: string;
  method?: string;
  host?: string;
  path?: string;
  hasCleartextAuth: boolean;
} | null {
  if (payload.length < 12) return null;
  const head = payload.subarray(0, Math.min(payload.length, 600)).toString('latin1');
  const reqMatch = head.match(/^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+(\S+)\s+HTTP\/1\.[01]/);
  if (reqMatch) {
    const hostMatch = head.match(/\r\nHost:\s*([^\r\n]+)/i);
    const host = hostMatch ? hostMatch[1].trim() : '';
    const hasBasicAuth = /\r\nAuthorization:\s*Basic\s+[A-Za-z0-9+/=]+/i.test(head);
    const hasCredParam = /(?:password|passwd|secret|api_key)=/i.test(reqMatch[2]) || /(?:password|passwd)=/i.test(head);
    return {
      summary: `${reqMatch[1]} ${host ? `${host}` : ''}${reqMatch[2]}`,
      method: reqMatch[1],
      host: host || '(unknown)',
      path: reqMatch[2],
      hasCleartextAuth: hasBasicAuth || hasCredParam,
    };
  }
  const respMatch = head.match(/^HTTP\/1\.[01]\s+(\d{3})\s+([^\r\n]+)/);
  if (respMatch) {
    return {
      summary: `HTTP ${respMatch[1]} ${respMatch[2].trim()}`,
      hasCleartextAuth: false,
    };
  }
  return null;
}

function dissectPacket(
  raw: Buffer,
  linkType: number,
  index: number,
  timestampSec: number,
  origLength: number
): {
  packet: ParsedPacket;
  dnsEntry?: { query: string; qtype: string };
  tlsSni?: string;
  httpReq?: { method: string; host: string; path: string; cleartextAuth: boolean };
} {
  let offset = 0;
  let etherType = 0;

  if (linkType === 1) {
    // Ethernet II
    if (raw.length < 14) {
      return {
        packet: {
          index,
          timestampSec,
          length: origLength,
          capturedLength: raw.length,
          protocol: 'TRUNCATED',
          srcIp: '-',
          dstIp: '-',
          srcPort: null,
          dstPort: null,
          tcpFlags: [],
          info: 'Truncated Ethernet frame (< 14 bytes)',
        },
      };
    }
    etherType = raw.readUInt16BE(12);
    offset = 14;
    // Strip 802.1Q / QinQ VLAN tags
    while ((etherType === 0x8100 || etherType === 0x88a8) && offset + 4 <= raw.length) {
      etherType = raw.readUInt16BE(offset + 2);
      offset += 4;
    }
  } else if (linkType === 113) {
    // Linux SLL
    if (raw.length < 16) {
      return {
        packet: {
          index,
          timestampSec,
          length: origLength,
          capturedLength: raw.length,
          protocol: 'Other',
          srcIp: '-',
          dstIp: '-',
          srcPort: null,
          dstPort: null,
          tcpFlags: [],
          info: 'Short SLL frame',
        },
      };
    }
    etherType = raw.readUInt16BE(14);
    offset = 16;
  } else if (linkType === 276) {
    // Linux SLL2
    if (raw.length < 20) {
      return {
        packet: {
          index,
          timestampSec,
          length: origLength,
          capturedLength: raw.length,
          protocol: 'Other',
          srcIp: '-',
          dstIp: '-',
          srcPort: null,
          dstPort: null,
          tcpFlags: [],
          info: 'Short SLL2 frame',
        },
      };
    }
    etherType = raw.readUInt16BE(0);
    offset = 20;
  } else if (linkType === 0 || linkType === 108) {
    if (raw.length < 4) {
      etherType = 0;
    } else {
      const fam = raw.readUInt32LE(0);
      etherType = fam === 2 ? 0x0800 : fam === 24 || fam === 28 || fam === 30 ? 0x86dd : 0x0800;
      offset = 4;
    }
  } else if (linkType === 101 || linkType === 12) {
    const ver = raw.length > 0 ? (raw[0] >> 4) & 0x0f : 0;
    etherType = ver === 6 ? 0x86dd : 0x0800;
    offset = 0;
  }

  if (etherType === 0x0806 && offset + 28 <= raw.length) {
    const op = raw.readUInt16BE(offset + 6);
    const senderIp = formatIpv4(raw, offset + 14);
    const targetIp = formatIpv4(raw, offset + 24);
    return {
      packet: {
        index,
        timestampSec,
        length: origLength,
        capturedLength: raw.length,
        protocol: 'ARP',
        srcIp: senderIp,
        dstIp: targetIp,
        srcPort: null,
        dstPort: null,
        tcpFlags: [],
        info: op === 1 ? `Who has ${targetIp}? Tell ${senderIp}` : op === 2 ? `${senderIp} is-at ARP Reply` : `ARP opcode ${op}`,
      },
    };
  }

  let ipProto = -1;
  let srcIp = '-';
  let dstIp = '-';
  let transportOffset = offset;

  if (etherType === 0x0800 && offset + 20 <= raw.length) {
    const ihl = (raw[offset] & 0x0f) * 4;
    ipProto = raw[offset + 9];
    srcIp = formatIpv4(raw, offset + 12);
    dstIp = formatIpv4(raw, offset + 16);
    transportOffset = offset + Math.max(20, ihl);
  } else if (etherType === 0x86dd && offset + 40 <= raw.length) {
    ipProto = raw[offset + 6];
    srcIp = formatIpv6(raw, offset + 8);
    dstIp = formatIpv6(raw, offset + 24);
    transportOffset = offset + 40;
  } else {
    return {
      packet: {
        index,
        timestampSec,
        length: origLength,
        capturedLength: raw.length,
        protocol: `EtherType 0x${etherType.toString(16)}`,
        srcIp: '-',
        dstIp: '-',
        srcPort: null,
        dstPort: null,
        tcpFlags: [],
        info: `Non-IP frame (${raw.length} bytes)`,
      },
    };
  }

  if (ipProto === 1 || ipProto === 58) {
    const icmpType = transportOffset < raw.length ? raw[transportOffset] : 0;
    const icmpCode = transportOffset + 1 < raw.length ? raw[transportOffset + 1] : 0;
    const label = ipProto === 58 ? 'ICMPv6' : 'ICMP';
    const desc =
      ipProto === 1 && icmpType === 8
        ? 'Echo (ping) request'
        : ipProto === 1 && icmpType === 0
          ? 'Echo (ping) reply'
          : `Type ${icmpType} Code ${icmpCode}`;
    return {
      packet: {
        index,
        timestampSec,
        length: origLength,
        capturedLength: raw.length,
        protocol: label,
        srcIp,
        dstIp,
        srcPort: null,
        dstPort: null,
        tcpFlags: [],
        info: desc,
      },
    };
  }

  if (ipProto === 17 && transportOffset + 8 <= raw.length) {
    const srcPort = raw.readUInt16BE(transportOffset);
    const dstPort = raw.readUInt16BE(transportOffset + 2);
    const udpLen = raw.readUInt16BE(transportOffset + 4);
    const appOffset = transportOffset + 8;

    if ((srcPort === 53 || dstPort === 53 || srcPort === 5353 || dstPort === 5353) && appOffset + 12 < raw.length) {
      const flags = raw.readUInt16BE(appOffset + 2);
      const isResponse = (flags & 0x8000) !== 0;
      const qdCount = raw.readUInt16BE(appOffset + 4);
      const q = qdCount > 0 ? decodeDnsName(raw, appOffset + 12, appOffset) : null;
      const qtypeNum =
        q && q.nextOffset + 2 <= raw.length ? raw.readUInt16BE(q.nextOffset) : 1;
      const qtype = dnsQtypeName(qtypeNum);
      const proto = srcPort === 5353 || dstPort === 5353 ? 'mDNS' : 'DNS';
      return {
        packet: {
          index,
          timestampSec,
          length: origLength,
          capturedLength: raw.length,
          protocol: proto,
          srcIp,
          dstIp,
          srcPort,
          dstPort,
          tcpFlags: [],
          dnsQuery: q?.name,
          info: q ? `${isResponse ? 'Response' : 'Query'} ${qtype} ${q.name}` : `${proto} packet`,
        },
        dnsEntry: q && !isResponse ? { query: q.name, qtype } : undefined,
      };
    }

    const protoLabel = srcPort === 443 || dstPort === 443 ? 'QUIC/UDP' : srcPort === 123 || dstPort === 123 ? 'NTP' : 'UDP';
    return {
      packet: {
        index,
        timestampSec,
        length: origLength,
        capturedLength: raw.length,
        protocol: protoLabel,
        srcIp,
        dstIp,
        srcPort,
        dstPort,
        tcpFlags: [],
        info: `${srcPort} → ${dstPort} Len=${Math.max(0, udpLen - 8)}`,
      },
    };
  }

  if (ipProto === 6 && transportOffset + 20 <= raw.length) {
    const srcPort = raw.readUInt16BE(transportOffset);
    const dstPort = raw.readUInt16BE(transportOffset + 2);
    const dataOffset = ((raw[transportOffset + 12] >> 4) & 0x0f) * 4;
    const flagsByte = raw[transportOffset + 13];
    const tcpFlags: string[] = [];
    if (flagsByte & 0x02) tcpFlags.push('SYN');
    if (flagsByte & 0x10) tcpFlags.push('ACK');
    if (flagsByte & 0x01) tcpFlags.push('FIN');
    if (flagsByte & 0x04) tcpFlags.push('RST');
    if (flagsByte & 0x08) tcpFlags.push('PSH');
    if (flagsByte & 0x20) tcpFlags.push('URG');

    const appOffset = transportOffset + Math.max(20, dataOffset);
    const appPayload = appOffset < raw.length ? raw.subarray(appOffset) : Buffer.alloc(0);

    let protocol = 'TCP';
    let info = `${srcPort} → ${dstPort} [${tcpFlags.join(',') || 'NONE'}] Len=${appPayload.length}`;
    let tlsSni: string | undefined;
    let httpReq: { method: string; host: string; path: string; cleartextAuth: boolean } | undefined;
    let httpSummary: string | undefined;

    if (appPayload.length > 0) {
      const sni = extractTlsClientHelloSni(appPayload);
      if (sni) {
        protocol = 'TLS';
        tlsSni = sni;
        info = `TLS ClientHello · SNI: ${sni}`;
      } else if (appPayload[0] >= 0x14 && appPayload[0] <= 0x17 && appPayload.length >= 5 && appPayload[1] === 0x03) {
        protocol = 'TLS';
        info = `TLS Record (type 0x${appPayload[0].toString(16)}, ${appPayload.length} bytes)`;
      } else {
        const http = inspectHttpPayload(appPayload);
        if (http) {
          protocol = 'HTTP';
          httpSummary = http.summary;
          info = http.summary;
          if (http.method && http.path) {
            httpReq = {
              method: http.method,
              host: http.host || dstIp,
              path: http.path,
              cleartextAuth: http.hasCleartextAuth,
            };
          }
        }
      }
    }

    return {
      packet: {
        index,
        timestampSec,
        length: origLength,
        capturedLength: raw.length,
        protocol,
        srcIp,
        dstIp,
        srcPort,
        dstPort,
        tcpFlags,
        info,
        tlsSni,
        httpSummary,
      },
      tlsSni,
      httpReq,
    };
  }

  return {
    packet: {
      index,
      timestampSec,
      length: origLength,
      capturedLength: raw.length,
      protocol: `IPProto(${ipProto})`,
      srcIp,
      dstIp,
      srcPort: null,
      dstPort: null,
      tcpFlags: [],
      info: `${srcIp} → ${dstIp} (${raw.length} bytes)`,
    },
  };
}

function readU32(buf: Buffer, offset: number, little: boolean): number {
  return little ? buf.readUInt32LE(offset) : buf.readUInt32BE(offset);
}

function readU16(buf: Buffer, offset: number, little: boolean): number {
  return little ? buf.readUInt16LE(offset) : buf.readUInt16BE(offset);
}

export function parsePcapBuffer(buffer: Buffer): PcapParseResult {
  if (buffer.length < 24) {
    throw new Error('File too small to be a valid .pcap or .pcapng capture (< 24 bytes).');
  }

  const magicLE = buffer.readUInt32LE(0);
  const magicBE = buffer.readUInt32BE(0);

  let format: 'pcap' | 'pcapng';
  let endianness: 'little' | 'big' = 'little';
  let nanoSeconds = false;
  let primaryLinkType = 1;

  const packets: ParsedPacket[] = [];
  const dnsMap = new Map<string, { query: string; qtype: string; srcIp: string; count: number }>();
  const sniMap = new Map<string, { serverName: string; dstIp: string; count: number }>();
  const httpRequests: { method: string; host: string; path: string; srcIp: string; dstIp: string }[] = [];
  const anomalies: { severity: 'low' | 'medium' | 'high'; type: string; detail: string }[] = [];
  const cleartextCredPackets: string[] = [];

  let truncated = false;
  let firstTs = Number.POSITIVE_INFINITY;
  let lastTs = 0;
  let totalBytes = 0;

  if (magicBE === 0x0a0d0d0a) {
    // PCAPNG Section Header Block
    format = 'pcapng';
    let offset = 0;
    const interfaces: number[] = [];
    let isLittle = true;
    let totalPacketSeen = 0;

    while (offset + 12 <= buffer.length) {
      const blockType = buffer.readUInt32BE(offset);
      if (blockType === 0x0a0d0d0a && offset + 28 <= buffer.length) {
        const bomLE = buffer.readUInt32LE(offset + 8);
        isLittle = bomLE === 0x1a2b3c4d;
        endianness = isLittle ? 'little' : 'big';
      }
      const bType = blockType === 0x0a0d0d0a ? 0x0a0d0d0a : readU32(buffer, offset, isLittle);
      const bLen = readU32(buffer, offset + 4, isLittle);
      if (bLen < 12 || offset + bLen > buffer.length) break;

      if (bType === 0x00000001 && offset + 16 <= buffer.length) {
        // Interface Description Block
        const linkType = readU16(buffer, offset + 8, isLittle);
        interfaces.push(linkType);
        if (interfaces.length === 1) primaryLinkType = linkType;
      } else if (bType === 0x00000006 && offset + 32 <= buffer.length) {
        // Enhanced Packet Block (EPB)
        if (packets.length >= MAX_PARSED_PACKETS) {
          truncated = true;
          break;
        }
        const ifId = readU32(buffer, offset + 8, isLittle);
        const tsHigh = readU32(buffer, offset + 12, isLittle);
        const tsLow = readU32(buffer, offset + 16, isLittle);
        const capLen = readU32(buffer, offset + 20, isLittle);
        const origLen = readU32(buffer, offset + 24, isLittle);
        const pktStart = offset + 28;
        if (pktStart + capLen <= offset + bLen) {
          const tsSec = (tsHigh * 0x100000000 + tsLow) / 1_000_000;
          const pktBuf = buffer.subarray(pktStart, pktStart + capLen);
          totalPacketSeen++;
          totalBytes += origLen;
          if (tsSec > 0) {
            if (tsSec < firstTs) firstTs = tsSec;
            if (tsSec > lastTs) lastTs = tsSec;
          }
          const dissected = dissectPacket(pktBuf, interfaces[ifId] ?? primaryLinkType, totalPacketSeen, tsSec, origLen);
          packets.push(dissected.packet);
          if (dissected.dnsEntry) {
            const dk = `${dissected.dnsEntry.query}|${dissected.packet.srcIp}`;
            const cur = dnsMap.get(dk);
            if (cur) cur.count++;
            else dnsMap.set(dk, { ...dissected.dnsEntry, srcIp: dissected.packet.srcIp, count: 1 });
          }
          if (dissected.tlsSni) {
            const sk = `${dissected.tlsSni}|${dissected.packet.dstIp}`;
            const cur = sniMap.get(sk);
            if (cur) cur.count++;
            else sniMap.set(sk, { serverName: dissected.tlsSni, dstIp: dissected.packet.dstIp, count: 1 });
          }
          if (dissected.httpReq) {
            httpRequests.push({
              method: dissected.httpReq.method,
              host: dissected.httpReq.host,
              path: dissected.httpReq.path,
              srcIp: dissected.packet.srcIp,
              dstIp: dissected.packet.dstIp,
            });
            if (dissected.httpReq.cleartextAuth) {
              cleartextCredPackets.push(`#${totalPacketSeen} ${dissected.httpReq.method} ${dissected.httpReq.host}${dissected.httpReq.path}`);
            }
          }
        }
      } else if (bType === 0x00000003 && offset + 16 <= buffer.length) {
        // Simple Packet Block
        if (packets.length >= MAX_PARSED_PACKETS) {
          truncated = true;
          break;
        }
        const origLen = readU32(buffer, offset + 8, isLittle);
        const capLen = Math.min(origLen, bLen - 16);
        const pktBuf = buffer.subarray(offset + 12, offset + 12 + Math.max(0, capLen));
        totalPacketSeen++;
        totalBytes += origLen;
        const dissected = dissectPacket(pktBuf, primaryLinkType, totalPacketSeen, 0, origLen);
        packets.push(dissected.packet);
      }
      offset += bLen;
    }
  } else {
    // Classic libpcap global header (24 bytes)
    format = 'pcap';
    if (magicLE === 0xa1b2c3d4) {
      endianness = 'little';
      nanoSeconds = false;
    } else if (magicBE === 0xa1b2c3d4) {
      endianness = 'big';
      nanoSeconds = false;
    } else if (magicLE === 0xa1b23c4d) {
      endianness = 'little';
      nanoSeconds = true;
    } else if (magicBE === 0xa1b23c4d) {
      endianness = 'big';
      nanoSeconds = true;
    } else {
      throw new Error(
        `Unsupported capture magic header (0x${magicBE.toString(16).padStart(8, '0')}). Expected standard .pcap or .pcapng.`
      );
    }

    const isLittle = endianness === 'little';
    primaryLinkType = readU32(buffer, 20, isLittle);
    let offset = 24;
    let totalPacketSeen = 0;

    while (offset + 16 <= buffer.length) {
      if (packets.length >= MAX_PARSED_PACKETS) {
        truncated = true;
        break;
      }
      const tsSecInt = readU32(buffer, offset, isLittle);
      const tsSub = readU32(buffer, offset + 4, isLittle);
      const capLen = readU32(buffer, offset + 8, isLittle);
      const origLen = readU32(buffer, offset + 12, isLittle);
      offset += 16;

      if (capLen > 262144 || offset + capLen > buffer.length) {
        break;
      }
      const tsSec = tsSecInt + tsSub / (nanoSeconds ? 1_000_000_000 : 1_000_000);
      totalPacketSeen++;
      totalBytes += origLen;
      if (tsSec < firstTs) firstTs = tsSec;
      if (tsSec > lastTs) lastTs = tsSec;

      const pktBuf = buffer.subarray(offset, offset + capLen);
      offset += capLen;

      const dissected = dissectPacket(pktBuf, primaryLinkType, totalPacketSeen, tsSec, origLen);
      packets.push(dissected.packet);
      if (dissected.dnsEntry) {
        const dk = `${dissected.dnsEntry.query}|${dissected.packet.srcIp}`;
        const cur = dnsMap.get(dk);
        if (cur) cur.count++;
        else dnsMap.set(dk, { ...dissected.dnsEntry, srcIp: dissected.packet.srcIp, count: 1 });
      }
      if (dissected.tlsSni) {
        const sk = `${dissected.tlsSni}|${dissected.packet.dstIp}`;
        const cur = sniMap.get(sk);
        if (cur) cur.count++;
        else sniMap.set(sk, { serverName: dissected.tlsSni, dstIp: dissected.packet.dstIp, count: 1 });
      }
      if (dissected.httpReq) {
        httpRequests.push({
          method: dissected.httpReq.method,
          host: dissected.httpReq.host,
          path: dissected.httpReq.path,
          srcIp: dissected.packet.srcIp,
          dstIp: dissected.packet.dstIp,
        });
        if (dissected.httpReq.cleartextAuth) {
          cleartextCredPackets.push(`#${totalPacketSeen} ${dissected.httpReq.method} ${dissected.httpReq.host}${dissected.httpReq.path}`);
        }
      }
    }
  }

  // Aggregate metrics, talkers, flows, and heuristic anomalies
  const protoStats = new Map<string, { count: number; bytes: number }>();
  const talkerStats = new Map<string, { packets: number; bytes: number; seenSrc: boolean; seenDst: boolean }>();
  const flowStats = new Map<
    string,
    {
      srcIp: string;
      srcPort: number | null;
      dstIp: string;
      dstPort: number | null;
      protocol: string;
      packets: number;
      bytes: number;
      hints: Set<string>;
    }
  >();
  const srcPortFanout = new Map<string, Set<number>>();
  let synOnlyCount = 0;
  let rstCount = 0;

  for (const pkt of packets) {
    const pRec = protoStats.get(pkt.protocol) ?? { count: 0, bytes: 0 };
    pRec.count++;
    pRec.bytes += pkt.length;
    protoStats.set(pkt.protocol, pRec);

    if (pkt.srcIp !== '-') {
      const t = talkerStats.get(pkt.srcIp) ?? { packets: 0, bytes: 0, seenSrc: false, seenDst: false };
      t.packets++;
      t.bytes += pkt.length;
      t.seenSrc = true;
      talkerStats.set(pkt.srcIp, t);

      if (pkt.dstPort !== null && (pkt.tcpFlags.includes('SYN') || pkt.protocol === 'UDP')) {
        const set = srcPortFanout.get(pkt.srcIp) ?? new Set<number>();
        set.add(pkt.dstPort);
        srcPortFanout.set(pkt.srcIp, set);
      }
    }
    if (pkt.dstIp !== '-') {
      const t = talkerStats.get(pkt.dstIp) ?? { packets: 0, bytes: 0, seenSrc: false, seenDst: false };
      t.packets++;
      t.bytes += pkt.length;
      t.seenDst = true;
      talkerStats.set(pkt.dstIp, t);
    }

    if (pkt.tcpFlags.includes('SYN') && !pkt.tcpFlags.includes('ACK')) synOnlyCount++;
    if (pkt.tcpFlags.includes('RST')) rstCount++;

    if (pkt.srcIp !== '-' && pkt.dstIp !== '-') {
      const key = `${pkt.srcIp}:${pkt.srcPort ?? '-'} -> ${pkt.dstIp}:${pkt.dstPort ?? '-'} (${pkt.protocol})`;
      const fl = flowStats.get(key) ?? {
        srcIp: pkt.srcIp,
        srcPort: pkt.srcPort,
        dstIp: pkt.dstIp,
        dstPort: pkt.dstPort,
        protocol: pkt.protocol,
        packets: 0,
        bytes: 0,
        hints: new Set<string>(),
      };
      fl.packets++;
      fl.bytes += pkt.length;
      if (pkt.tlsSni) fl.hints.add(`SNI:${pkt.tlsSni}`);
      if (pkt.dnsQuery) fl.hints.add(`DNS:${pkt.dnsQuery}`);
      if (pkt.httpSummary) fl.hints.add(pkt.httpSummary.slice(0, 48));
      flowStats.set(key, fl);
    }
  }

  for (const [src, ports] of srcPortFanout.entries()) {
    if (ports.size >= 15) {
      anomalies.push({
        severity: 'high',
        type: 'Port Fan-Out / Scan Pattern',
        detail: `${src} contacted ${ports.size} distinct destination ports inside this capture.`,
      });
    }
  }
  if (synOnlyCount >= 25 && rstCount > synOnlyCount * 0.4) {
    anomalies.push({
      severity: 'medium',
      type: 'Elevated Half-Open / RST Ratio',
      detail: `Observed ${synOnlyCount} initial SYN packets paired with ${rstCount} TCP RST responses.`,
    });
  }
  if (cleartextCredPackets.length > 0) {
    anomalies.push({
      severity: 'high',
      type: 'Cleartext HTTP Credential Indicator',
      detail: `Detected Basic auth or password parameter in plain HTTP (${cleartextCredPackets.slice(0, 3).join('; ')}).`,
    });
  }
  for (const d of dnsMap.values()) {
    if (d.query.length > 68) {
      anomalies.push({
        severity: 'medium',
        type: 'Long DNS Query Label',
        detail: `Unusually long DNS query (${d.query.length} chars): ${d.query.slice(0, 72)}…`,
      });
    }
  }

  const pktTotal = Math.max(1, packets.length);
  const protocols = Array.from(protoStats.entries())
    .map(([protocol, s]) => ({
      protocol,
      count: s.count,
      bytes: s.bytes,
      sharePct: Math.round((s.count / pktTotal) * 1000) / 10,
    }))
    .sort((a, b) => b.count - a.count);

  const topTalkers = Array.from(talkerStats.entries())
    .map(([ip, t]) => ({
      ip,
      packets: t.packets,
      bytes: t.bytes,
      role: (t.seenSrc && t.seenDst ? 'both' : t.seenSrc ? 'source' : 'destination') as 'source' | 'destination' | 'both',
    }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 15);

  const flows = Array.from(flowStats.entries())
    .map(([key, fl]) => ({
      key,
      srcIp: fl.srcIp,
      srcPort: fl.srcPort,
      dstIp: fl.dstIp,
      dstPort: fl.dstPort,
      protocol: fl.protocol,
      packets: fl.packets,
      bytes: fl.bytes,
      appHint: Array.from(fl.hints).slice(0, 2).join(' · '),
    }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 50);

  const durationSec =
    Number.isFinite(firstTs) && lastTs >= firstTs ? Math.round((lastTs - firstTs) * 1000) / 1000 : 0;

  const bucketCount = 12;
  const timelineBuckets: { label: string; startOffsetSec: number; endOffsetSec: number; packets: number; bytes: number }[] = [];
  if (packets.length > 0 && Number.isFinite(firstTs)) {
    const span = Math.max(0.001, lastTs - firstTs);
    for (let i = 0; i < bucketCount; i++) {
      const startOffsetSec = Math.round(((i / bucketCount) * span) * 1000) / 1000;
      const endOffsetSec = Math.round((((i + 1) / bucketCount) * span) * 1000) / 1000;
      timelineBuckets.push({
        label: `+${startOffsetSec.toFixed(1)}s`,
        startOffsetSec,
        endOffsetSec,
        packets: 0,
        bytes: 0,
      });
    }
    for (const pkt of packets) {
      const rel = Math.max(0, pkt.timestampSec - firstTs);
      const idx = Math.min(bucketCount - 1, Math.floor((rel / span) * bucketCount));
      if (timelineBuckets[idx]) {
        timelineBuckets[idx].packets++;
        timelineBuckets[idx].bytes += pkt.length;
      }
    }
  }

  return {
    format,
    packets,
    summary: {
      format,
      endianness,
      linkType: primaryLinkType,
      linkLayerName: linkLayerLabel(primaryLinkType),
      packetCount: packets.length,
      totalParsedPackets: packets.length,
      truncated,
      totalBytes,
      durationSec,
      startTimeIso: Number.isFinite(firstTs) && firstTs > 1000 ? new Date(firstTs * 1000).toISOString() : null,
      endTimeIso: lastTs > 1000 ? new Date(lastTs * 1000).toISOString() : null,
      protocols,
      topTalkers,
      flows,
      dnsQueries: Array.from(dnsMap.values()).sort((a, b) => b.count - a.count).slice(0, 60),
      tlsSniHosts: Array.from(sniMap.values()).sort((a, b) => b.count - a.count).slice(0, 60),
      httpRequests: httpRequests.slice(0, 60),
      timelineBuckets,
      anomalies: anomalies.slice(0, 20),
    },
  };
}

/**
 * Streams a .pcap / .pcapng file directly from a confined path via bounded
 * file-descriptor reads so oversized packet streams never allocate unbounded arrays.
 */
export function parsePcapFileStream(filePath: string): PcapParseResult {
  const stat = fs.statSync(filePath);
  if (stat.size < 24) {
    throw new Error('File too small to be a valid .pcap or .pcapng capture (< 24 bytes).');
  }
  if (stat.size > MAX_PCAP_BYTES) {
    throw new Error(`PCAP file (${stat.size} bytes) exceeds ${Math.round(MAX_PCAP_BYTES / 1048576)} MB limit.`);
  }

  const fd = fs.openSync(filePath, 'r');
  try {
    const magicBuf = Buffer.allocUnsafe(24);
    fs.readSync(fd, magicBuf, 0, 24, 0);
    const magicLE = magicBuf.readUInt32LE(0);
    const magicBE = magicBuf.readUInt32BE(0);

    // For PCAPNG or bounded captures, stream block headers sequentially or bounded read
    if (magicBE === 0x0a0d0d0a) {
      // Read block-by-block from fd without over-allocating beyond MAX_PARSED_PACKETS
      const chunks: Buffer[] = [];
      let pos = 0;
      let packetBlocksSeen = 0;
      const hdr = Buffer.allocUnsafe(12);
      while (pos + 12 <= stat.size) {
        const readN = fs.readSync(fd, hdr, 0, 12, pos);
        if (readN < 12) break;
        const bType = hdr.readUInt32BE(0);
        const isShb = bType === 0x0a0d0d0a;
        const bLenLE = hdr.readUInt32LE(4);
        const bLenBE = hdr.readUInt32BE(4);
        const bLen = bLenLE >= 12 && pos + bLenLE <= stat.size ? bLenLE : bLenBE;
        if (bLen < 12 || bLen > MAX_PCAP_BYTES || pos + bLen > stat.size) break;
        const block = Buffer.allocUnsafe(bLen);
        fs.readSync(fd, block, 0, bLen, pos);
        chunks.push(block);
        pos += bLen;
        if (!isShb && (bType === 0x06000000 || bLenLE === 0x00000006 || hdr.readUInt32LE(0) === 6 || hdr.readUInt32BE(0) === 6 || hdr.readUInt32LE(0) === 3)) {
          packetBlocksSeen++;
          if (packetBlocksSeen > MAX_PARSED_PACKETS + 5) break;
        }
      }
      return parsePcapBuffer(Buffer.concat(chunks));
    }

    const validMagic =
      magicLE === 0xa1b2c3d4 ||
      magicBE === 0xa1b2c3d4 ||
      magicLE === 0xa1b23c4d ||
      magicBE === 0xa1b23c4d;
    if (!validMagic) {
      throw new Error(
        `Unsupported capture magic header (0x${magicBE.toString(16).padStart(8, '0')}). Expected standard .pcap or .pcapng.`
      );
    }

    const isLittle = magicLE === 0xa1b2c3d4 || magicLE === 0xa1b23c4d;
    const chunks: Buffer[] = [magicBuf];
    let pos = 24;
    let count = 0;
    const recHdr = Buffer.allocUnsafe(16);
    while (pos + 16 <= stat.size && count <= MAX_PARSED_PACKETS) {
      const r = fs.readSync(fd, recHdr, 0, 16, pos);
      if (r < 16) break;
      const capLen = isLittle ? recHdr.readUInt32LE(8) : recHdr.readUInt32BE(8);
      if (capLen > 262144 || pos + 16 + capLen > stat.size) break;
      const rec = Buffer.allocUnsafe(16 + capLen);
      recHdr.copy(rec, 0, 0, 16);
      if (capLen > 0) fs.readSync(fd, rec, 16, capLen, pos + 16);
      chunks.push(rec);
      pos += 16 + capLen;
      count++;
    }
    return parsePcapBuffer(Buffer.concat(chunks));
  } finally {
    fs.closeSync(fd);
  }
}
