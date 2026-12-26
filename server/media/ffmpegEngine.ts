import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { MEDIA_DIR, resolveInsideDir } from '../security.ts';
import { computeDHash, hammingDistanceHex } from '../visual/imageUtils.ts';
import type {
  AudioStreamInfo,
  AudioWaveformData,
  MergedVideoOcrSegment,
  SubtitleCue,
  SubtitleStreamInfo,
  VideoIntegrityCheck,
  VideoMetadata,
  VideoStreamInfo,
} from '../../src/types/mediaOsint.ts';
import type { OcrResult } from '../../src/types/visual.ts';

const execFileAsync = promisify(execFile);

export function resolveMediaFile(fileName: string): string {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  return resolveInsideDir(MEDIA_DIR, fileName);
}

function parseFrameRate(raw?: string): number {
  if (!raw || typeof raw !== 'string') return 0;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const v = Number(raw);
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

export async function checkFfmpegAvailable(): Promise<{ ffmpeg: boolean; ffprobe: boolean; version: string | null }> {
  try {
    const { stdout } = await execFileAsync('ffmpeg', ['-version'], { timeout: 3000 });
    const firstLine = stdout.split('\n')[0]?.trim() || 'ffmpeg installed';
    await execFileAsync('ffprobe', ['-version'], { timeout: 3000 });
    return { ffmpeg: true, ffprobe: true, version: firstLine };
  } catch {
    return { ffmpeg: false, ffprobe: false, version: null };
  }
}

export async function probeVideoMetadata(
  videoPath: string,
  sizeBytes: number
): Promise<{
  metadata: VideoMetadata;
  integrity: VideoIntegrityCheck;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  codecSummary: string;
}> {
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', videoPath],
    { maxBuffer: 8 * 1024 * 1024, timeout: 15000 }
  );
  const parsed = JSON.parse(stdout) as {
    format?: {
      format_name?: string;
      format_long_name?: string;
      duration?: string;
      size?: string;
      bit_rate?: string;
      tags?: Record<string, string>;
    };
    streams?: Array<Record<string, unknown>>;
  };

  const fmt = parsed.format ?? {};
  const streams = parsed.streams ?? [];
  const rawTags = fmt.tags ?? {};
  const cleanTags: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawTags)) {
    if (typeof v === 'string' && v.trim()) cleanTags[k] = v.trim();
  }

  const videoStreams: VideoStreamInfo[] = [];
  const audioStreams: AudioStreamInfo[] = [];
  const subtitleStreams: SubtitleStreamInfo[] = [];

  for (const st of streams) {
    const type = String(st.codec_type || '');
    const idx = Number(st.index ?? 0);
    const stTags = (st.tags as Record<string, string> | undefined) ?? {};
    if (type === 'video') {
      videoStreams.push({
        index: idx,
        codecName: String(st.codec_name || 'unknown'),
        codecLongName: String(st.codec_long_name || ''),
        width: Number(st.width || 0),
        height: Number(st.height || 0),
        fps: parseFrameRate(String(st.r_frame_rate || st.avg_frame_rate || '0')),
        bitRate: st.bit_rate ? Number(st.bit_rate) : null,
        pixFmt: st.pix_fmt ? String(st.pix_fmt) : null,
      });
    } else if (type === 'audio') {
      audioStreams.push({
        index: idx,
        codecName: String(st.codec_name || 'unknown'),
        codecLongName: String(st.codec_long_name || ''),
        sampleRate: st.sample_rate ? Number(st.sample_rate) : null,
        channels: st.channels ? Number(st.channels) : null,
        channelLayout: st.channel_layout ? String(st.channel_layout) : null,
        bitRate: st.bit_rate ? Number(st.bit_rate) : null,
        language: stTags.language ?? null,
      });
    } else if (type === 'subtitle') {
      subtitleStreams.push({
        index: idx,
        codecName: String(st.codec_name || 'unknown'),
        language: stTags.language ?? null,
        title: stTags.title ?? null,
      });
    }
  }

  const primaryVideo = videoStreams[0];
  const durationSec = fmt.duration ? Math.round(Number(fmt.duration) * 1000) / 1000 : 0;
  const width = primaryVideo?.width ?? 0;
  const height = primaryVideo?.height ?? 0;
  const fps = primaryVideo?.fps ?? 0;

  // Lightweight integrity check via ffprobe error log
  const ffprobeErrors: string[] = [];
  try {
    const check = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1', videoPath],
      { timeout: 10000 }
    );
    if (check.stderr?.trim()) {
      ffprobeErrors.push(...check.stderr.trim().split('\n').slice(0, 8));
    }
  } catch (err) {
    ffprobeErrors.push(err instanceof Error ? err.message : 'Container check warning');
  }

  const notes: string[] = [];
  if (videoStreams.length === 0) notes.push('No video stream detected in container.');
  if (audioStreams.length === 0) notes.push('No audio stream detected in container.');
  if (durationSec <= 0) notes.push('Duration metadata missing or zero.');
  if (ffprobeErrors.length === 0 && videoStreams.length > 0) {
    notes.push('Container headers and stream descriptors parsed without FFprobe errors.');
  }

  const codecParts = [
    primaryVideo ? primaryVideo.codecName.toUpperCase() : null,
    audioStreams[0] ? audioStreams[0].codecName.toUpperCase() : null,
  ].filter(Boolean);

  return {
    metadata: {
      containerFormat: String(fmt.format_name || 'unknown'),
      containerLongName: String(fmt.format_long_name || ''),
      durationSec,
      sizeBytes,
      overallBitRate: fmt.bit_rate ? Number(fmt.bit_rate) : null,
      creationTime: cleanTags.creation_time ?? cleanTags.date ?? null,
      encoder: cleanTags.encoder ?? null,
      tags: cleanTags,
      videoStreams,
      audioStreams,
      subtitleStreams,
    },
    integrity: {
      ok: ffprobeErrors.length === 0 && (videoStreams.length > 0 || audioStreams.length > 0),
      ffprobeErrors,
      hasVideoStream: videoStreams.length > 0,
      hasAudioStream: audioStreams.length > 0,
      hasEmbeddedSubtitles: subtitleStreams.length > 0,
      notes,
    },
    width,
    height,
    fps,
    durationSec,
    codecSummary: codecParts.join(' / ') || 'unknown',
  };
}

function parseSrtTimestampToMs(raw: string): number {
  const m = raw.trim().match(/(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/);
  if (!m) return 0;
  const h = Number(m[1]);
  const min = Number(m[2]);
  const s = Number(m[3]);
  const ms = Number(m[4].padEnd(3, '0'));
  return ((h * 3600 + min * 60 + s) * 1000) + ms;
}

function parseSrtText(raw: string, streamIndex: number, language: string): SubtitleCue[] {
  const blocks = raw.replace(/\r\n/g, '\n').split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block.trim().split('\n').filter(Boolean);
    if (lines.length < 2) continue;
    const timingLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingLineIdx === -1) continue;
    const [startRaw, endRaw] = lines[timingLineIdx].split('-->').map((s) => s.trim());
    const textLines = lines.slice(timingLineIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (!textLines) continue;
    cues.push({
      id: `sub-${streamIndex}-${cues.length + 1}`,
      streamIndex,
      language: language || 'und',
      startMs: parseSrtTimestampToMs(startRaw || ''),
      endMs: parseSrtTimestampToMs(endRaw || ''),
      text: textLines,
    });
  }
  return cues;
}

export async function extractAudioAndSubtitles(
  videoPath: string,
  videoId: string,
  metadata: VideoMetadata
): Promise<{
  waveform: AudioWaveformData;
  subtitles: SubtitleCue[];
  audioStoredName: string | null;
}> {
  const subtitles: SubtitleCue[] = [];

  // Extract text-based subtitle streams using FFmpeg
  for (let i = 0; i < metadata.subtitleStreams.length; i++) {
    const st = metadata.subtitleStreams[i];
    try {
      const { stdout } = await execFileAsync(
        'ffmpeg',
        ['-v', 'error', '-i', videoPath, '-map', `0:s:${i}`, '-f', 'srt', 'pipe:1'],
        { maxBuffer: 4 * 1024 * 1024, timeout: 15000 }
      );
      if (stdout.trim()) {
        subtitles.push(...parseSrtText(stdout, st.index, st.language || 'und'));
      }
    } catch {
      // Bitmap subtitle codecs (dvdsub/pgs) cannot convert directly to SRT; skip gracefully
    }
  }

  const primaryAudio = metadata.audioStreams[0];
  if (!primaryAudio) {
    return {
      waveform: {
        hasAudio: false,
        sampleRate: 0,
        channels: 0,
        codec: null,
        durationSec: metadata.durationSec,
        peaks: [],
        extractedAudioAvailable: false,
      },
      subtitles,
      audioStoredName: null,
    };
  }

  const audioFileName = `${videoId}_audio.wav`;
  const audioPath = resolveMediaFile(audioFileName);
  try {
    await execFileAsync(
      'ffmpeg',
      ['-y', '-v', 'error', '-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', audioPath],
      { timeout: 45000 }
    );
  } catch {
    return {
      waveform: {
        hasAudio: true,
        sampleRate: primaryAudio.sampleRate ?? 16000,
        channels: primaryAudio.channels ?? 1,
        codec: primaryAudio.codecName,
        durationSec: metadata.durationSec,
        peaks: [],
        extractedAudioAvailable: false,
      },
      subtitles,
      audioStoredName: null,
    };
  }

  // Compute 120 real RMS peaks from extracted PCM16 WAV
  const wavBuf = fs.readFileSync(audioPath);
  const dataOffset = Math.min(44, wavBuf.byteLength);
  const sampleCount = Math.floor((wavBuf.byteLength - dataOffset) / 2);
  const bins = 120;
  const peaks: number[] = [];
  if (sampleCount > 0) {
    const step = Math.max(1, Math.floor(sampleCount / bins));
    const rawRms: number[] = [];
    for (let b = 0; b < bins; b++) {
      const startSample = b * step;
      const endSample = Math.min(sampleCount, startSample + step);
      let sumSq = 0;
      let count = 0;
      // Subsample large chunks cleanly for speed
      const innerStride = Math.max(1, Math.floor((endSample - startSample) / 200));
      for (let s = startSample; s < endSample; s += innerStride) {
        const val = wavBuf.readInt16LE(dataOffset + s * 2) / 32768;
        sumSq += val * val;
        count++;
      }
      rawRms.push(count > 0 ? Math.sqrt(sumSq / count) : 0);
    }
    const maxRms = Math.max(0.01, ...rawRms);
    for (const r of rawRms) {
      peaks.push(Math.min(100, Math.round((r / maxRms) * 100)));
    }
  }

  return {
    waveform: {
      hasAudio: true,
      sampleRate: primaryAudio.sampleRate ?? 16000,
      channels: primaryAudio.channels ?? 1,
      codec: primaryAudio.codecName,
      durationSec: metadata.durationSec,
      peaks,
      extractedAudioAvailable: fs.existsSync(audioPath),
    },
    subtitles,
    audioStoredName: audioFileName,
  };
}

export async function extractVideoFrames(params: {
  videoPath: string;
  videoId: string;
  durationSec: number;
  mode: 'manual' | 'keyframe' | 'scene' | 'range';
  timestampMs?: number;
  startMs?: number;
  endMs?: number;
  fps?: number;
  maxFrames?: number;
  existingFrames: { id: string; dhash: string }[];
}): Promise<
  Array<{
    id: string;
    timestampMs: number;
    mode: 'manual' | 'keyframe' | 'scene' | 'range';
    storedName: string;
    dhash: string;
    duplicateOfId: string | null;
  }>
> {
  const { videoPath, videoId, durationSec, mode, timestampMs, startMs, endMs, fps, existingFrames } = params;
  const maxFrames = Math.min(24, Math.max(1, params.maxFrames ?? 12));
  const batchId = crypto.randomUUID().slice(0, 6);
  const results: Array<{
    id: string;
    timestampMs: number;
    mode: 'manual' | 'keyframe' | 'scene' | 'range';
    storedName: string;
    dhash: string;
    duplicateOfId: string | null;
  }> = [];

  const checkDupe = (dhash: string): string | null => {
    for (const f of [...existingFrames, ...results]) {
      if (f.dhash && hammingDistanceHex(dhash, f.dhash) <= 4) {
        return f.id;
      }
    }
    return null;
  };

  if (mode === 'manual') {
    const safeMs = Math.max(0, Math.min(Math.round(durationSec * 1000), timestampMs ?? 0));
    const sec = (safeMs / 1000).toFixed(3);
    const frameId = `frm-${crypto.randomUUID().slice(0, 8)}`;
    const storedName = `${videoId}_${frameId}.png`;
    const outPath = resolveMediaFile(storedName);
    await execFileAsync(
      'ffmpeg',
      ['-y', '-v', 'error', '-ss', sec, '-i', videoPath, '-frames:v', '1', outPath],
      { timeout: 15000 }
    );
    if (fs.existsSync(outPath)) {
      const buf = fs.readFileSync(outPath);
      const dhash = await computeDHash(buf);
      results.push({
        id: frameId,
        timestampMs: safeMs,
        mode,
        storedName,
        dhash,
        duplicateOfId: checkDupe(dhash),
      });
    }
    return results;
  }

  const prefix = `${videoId}_b${batchId}_`;
  const outPattern = resolveMediaFile(`${prefix}%04d.png`);
  let args: string[] = [];

  if (mode === 'keyframe') {
    args = [
      '-y',
      '-i',
      videoPath,
      '-vf',
      "select='eq(pict_type\\,I)',showinfo",
      '-vsync',
      'vfr',
      '-frames:v',
      String(maxFrames),
      outPattern,
    ];
  } else if (mode === 'scene') {
    args = [
      '-y',
      '-i',
      videoPath,
      '-vf',
      "select='gt(scene\\,0.25)',showinfo",
      '-vsync',
      'vfr',
      '-frames:v',
      String(maxFrames),
      outPattern,
    ];
  } else {
    const sMs = Math.max(0, startMs ?? 0);
    const eMs = Math.max(sMs + 500, Math.min(Math.round(durationSec * 1000) || sMs + 10000, endMs ?? sMs + 10000));
    const rate = Math.min(4, Math.max(0.2, fps ?? 1));
    args = [
      '-y',
      '-ss',
      (sMs / 1000).toFixed(3),
      '-to',
      (eMs / 1000).toFixed(3),
      '-i',
      videoPath,
      '-vf',
      `fps=${rate},showinfo`,
      '-frames:v',
      String(maxFrames),
      outPattern,
    ];
  }

  const { stderr } = await execFileAsync('ffmpeg', args, { maxBuffer: 8 * 1024 * 1024, timeout: 45000 }).catch(
    (e: { stderr?: string }) => ({ stdout: '', stderr: e.stderr || '' })
  );

  let files = fs
    .readdirSync(MEDIA_DIR)
    .filter((f) => f.startsWith(prefix) && f.endsWith('.png'))
    .sort();

  // Fallback for short/static clips where scene threshold finds 0 cuts
  const ptsList: number[] = [];
  const ptsMatches = stderr.matchAll(/pts_time:([0-9.]+)/g);
  for (const m of ptsMatches) {
    const val = Number(m[1]);
    if (Number.isFinite(val)) {
      ptsList.push(Math.round(val * 1000) + (mode === 'range' ? (startMs ?? 0) : 0));
    }
  }

  if (files.length === 0 && (mode === 'scene' || mode === 'keyframe')) {
    const span = Math.max(1, durationSec);
    const sampleCount = Math.min(maxFrames, Math.max(2, Math.ceil(span)));
    const intervalFps = Math.max(0.2, sampleCount / span);
    const fb = await execFileAsync(
      'ffmpeg',
      ['-y', '-i', videoPath, '-vf', `fps=${intervalFps.toFixed(3)},showinfo`, '-frames:v', String(maxFrames), outPattern],
      { maxBuffer: 8 * 1024 * 1024, timeout: 30000 }
    ).catch(() => ({ stderr: '' }));
    ptsList.length = 0;
    for (const m of fb.stderr.matchAll(/pts_time:([0-9.]+)/g)) {
      const val = Number(m[1]);
      if (Number.isFinite(val)) ptsList.push(Math.round(val * 1000));
    }
    files = fs
      .readdirSync(MEDIA_DIR)
      .filter((f) => f.startsWith(prefix) && f.endsWith('.png'))
      .sort();
  }

  for (let i = 0; i < files.length; i++) {
    const storedName = files[i];
    const p = resolveMediaFile(storedName);
    const buf = fs.readFileSync(p);
    const dhash = await computeDHash(buf);
    const tsMs =
      ptsList[i] ??
      Math.round(((i + 0.5) / Math.max(1, files.length)) * Math.max(1000, durationSec * 1000));
    const frameId = `frm-${crypto.randomUUID().slice(0, 8)}`;
    results.push({
      id: frameId,
      timestampMs: tsMs,
      mode,
      storedName,
      dhash,
      duplicateOfId: checkDupe(dhash),
    });
  }

  return results;
}

function normalizeOcrWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1)
  );
}

export function mergeRepeatedVideoOcr(
  items: { frameId: string; timestampMs: number; ocr: OcrResult }[]
): MergedVideoOcrSegment[] {
  const ordered = [...items]
    .filter((i) => i.ocr.fullText.trim().length > 0)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const merged: MergedVideoOcrSegment[] = [];
  for (const item of ordered) {
    const cleanText = item.ocr.fullText.trim();
    const curWords = normalizeOcrWords(cleanText);
    const prev = merged[merged.length - 1];

    if (prev && curWords.size > 0) {
      const prevWords = normalizeOcrWords(prev.text);
      let overlap = 0;
      for (const w of curWords) {
        if (prevWords.has(w)) overlap++;
      }
      const jaccard = overlap / Math.max(1, new Set([...curWords, ...prevWords]).size);
      if (jaccard >= 0.72 || cleanText.toLowerCase() === prev.text.toLowerCase()) {
        prev.endMs = Math.max(prev.endMs, item.timestampMs);
        prev.frameIds.push(item.frameId);
        prev.repeatCount += 1;
        prev.meanConfidence = Math.round(((prev.meanConfidence + item.ocr.meanConfidence) / 2) * 10) / 10;
        if (cleanText.length > prev.text.length) prev.text = cleanText;
        continue;
      }
    }

    merged.push({
      id: `vocr-${merged.length + 1}`,
      startMs: item.timestampMs,
      endMs: item.timestampMs,
      text: cleanText,
      frameIds: [item.frameId],
      meanConfidence: item.ocr.meanConfidence,
      uncertain: item.ocr.meanConfidence < 60,
      repeatCount: 1,
    });
  }

  return merged;
}
