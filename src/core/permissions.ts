import type { PermissionId } from '@/src/types/sentool';

export interface PermissionMeta {
  id: PermissionId;
  label: string;
  description: string;
  risk: 'low' | 'moderate' | 'elevated';
}

export const PERMISSION_CATALOG: Record<PermissionId, PermissionMeta> = {
  'filesystem:read': {
    id: 'filesystem:read',
    label: 'Read Local Files',
    description: 'Allows reading user-selected files or confined vault artifacts.',
    risk: 'moderate',
  },
  'filesystem:write': {
    id: 'filesystem:write',
    label: 'Write Local Files',
    description: 'Allows storing outputs inside the confined SENTOOL data/vault directory.',
    risk: 'moderate',
  },
  'network:outbound': {
    id: 'network:outbound',
    label: 'Outbound Network',
    description: 'Permits connecting to configured external providers or authorized hosts.',
    risk: 'elevated',
  },
  'network:passive': {
    id: 'network:passive',
    label: 'Passive Packet Analysis',
    description: 'Parses uploaded .pcap/.pcapng packet capture files locally without live interface sniffing.',
    risk: 'low',
  },
  'process:exec': {
    id: 'process:exec',
    label: 'Local Binary Execution',
    description: 'Permits invoking installed local adapters such as FFmpeg or Tesseract.',
    risk: 'elevated',
  },
  'clipboard:read': {
    id: 'clipboard:read',
    label: 'Read Clipboard',
    description: 'Allows pasting text directly from the system clipboard on user gesture.',
    risk: 'low',
  },
  'media:decode': {
    id: 'media:decode',
    label: 'Media Decoding',
    description: 'Allows inspecting image, audio, and video container streams locally.',
    risk: 'low',
  },
  'ocr:local': {
    id: 'ocr:local',
    label: 'Offline OCR',
    description: 'Permits extracting text from local images and scanned documents.',
    risk: 'low',
  },
  'system:info': {
    id: 'system:info',
    label: 'System Diagnostics',
    description: 'Reads non-sensitive host OS, CPU count, memory, and runtime versions.',
    risk: 'low',
  },
};
