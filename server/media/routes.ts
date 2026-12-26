import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { Router, type Request, type Response } from 'express';
import { appendCustodyEvent, db, logActivity, upsertLocalIndex } from '../db.ts';
import { MEDIA_DIR, sanitizeFilename } from '../security.ts';
import {
  checkFfmpegAvailable,
  extractAudioAndSubtitles,
  extractVideoFrames,
  mergeRepeatedVideoOcr,
  probeVideoMetadata,
  resolveMediaFile,
} from './ffmpegEngine.ts';
import {
  cancelTranscriptionJob,
  getTranscriptionJob,
  getWhisperConfig,
  probeWhisperAvailability,
  saveWhisperConfig,
  startWhisperTranscriptionJob,
} from './whisperClient.ts';
import { runLocalOcr } from '../visual/ocrEngine.ts';
import { detectVisualSymbols } from '../visual/symbolEngine.ts';
import { computeDHash, computePHash, normalizeToPng, resolveVisualFile } from '../visual/imageUtils.ts';
import { extractImageMetadata, generateVisualDiffMap, runImageForensics } from '../visual/metadataForensics.ts';
import type {
  AudioWaveformData,
  MediaFrameRecord,
  MediaVideoRecord,
  SubtitleCue,
  TranscriptResult,
  VideoIntegrityCheck,
  VideoMetadata,
} from '../../src/types/mediaOsint.ts';
import type { DetectedSymbol, OcrResult } from '../../src/types/visual.ts';

interface MediaVideoRow {
  id: string;
  file_name: string;
  stored_name: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  duration_sec: number;
  width: number;
  height: number;
  fps: number;
  codec_summary: string;
  metadata_json: string | null;
  integrity_json: string | null;
  sha256: string;
  sha512: string;
  subtitles_json: string | null;
  waveform_json: string | null;
  transcript_json: string | null;
  created_at: string;
}

interface MediaFrameRow {
  id: string;
  video_id: string;
  timestamp_ms: number;
  mode: string;
  stored_name: string;
  dhash: string;
  duplicate_of_id: string | null;
  ocr_json: string | null;
  symbols_json: string | null;
  promoted_visual_id: string | null;
  created_at: string;
}

function mapFrameRow(r: MediaFrameRow): MediaFrameRecord {
  return {
    id: r.id,
    videoId: r.video_id,
    timestampMs: r.timestamp_ms,
    mode: r.mode as MediaFrameRecord['mode'],
    dhash: r.dhash,
    duplicateOfId: r.duplicate_of_id,
    ocr: r.ocr_json ? (JSON.parse(r.ocr_json) as OcrResult) : null,
    symbols: r.symbols_json ? (JSON.parse(r.symbols_json) as DetectedSymbol[]) : [],
    promotedVisualId: r.promoted_visual_id,
    createdAt: r.created_at,
  };
}

function mapVideoRow(row: MediaVideoRow, includeFrames = true): MediaVideoRecord {
  const frames = includeFrames
    ? (
        db
          .prepare(`SELECT * FROM media_frames WHERE video_id = ? ORDER BY timestamp_ms ASC, created_at ASC`)
          .all(row.id) as unknown as MediaFrameRow[]
      ).map(mapFrameRow)
    : [];

  return {
    id: row.id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    extension: row.extension,
    sizeBytes: row.size_bytes,
    durationSec: row.duration_sec,
    width: row.width,
    height: row.height,
    fps: row.fps,
    codecSummary: row.codec_summary,
    sha256: row.sha256,
    sha512: row.sha512,
    metadata: row.metadata_json ? (JSON.parse(row.metadata_json) as VideoMetadata) : null,
    integrity: row.integrity_json ? (JSON.parse(row.integrity_json) as VideoIntegrityCheck) : null,
    subtitles: row.subtitles_json ? (JSON.parse(row.subtitles_json) as SubtitleCue[]) : [],
    waveform: row.waveform_json ? (JSON.parse(row.waveform_json) as AudioWaveformData) : null,
    transcript: row.transcript_json ? (JSON.parse(row.transcript_json) as TranscriptResult) : null,
    frames,
    createdAt: row.created_at,
  };
}

function msToSrtTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3600000);
  const m = Math.floor((safe % 3600000) / 60000);
  const s = Math.floor((safe % 60000) / 1000);
  const rem = safe % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rem).padStart(3, '0')}`;
}

export function createMediaRouter(): Router {
  const router = Router();
  fs.mkdirSync(MEDIA_DIR, { recursive: true });

  const parsedMaxVideo = Number(process.env.SENTOOL_MAX_VIDEO_BYTES);
  const maxVideoBytes = Number.isFinite(parsedMaxVideo) && parsedMaxVideo > 0 ? parsedMaxVideo : 100 * 1024 * 1024;

  router.get('/status', async (_req: Request, res: Response) => {
    const ff = await checkFfmpegAvailable();
    const whisper = await probeWhisperAvailability();
    res.json({
      engine: 'SENTOOL Media & Audio Intelligence Engine',
      ffmpeg: ff,
      maxVideoMb: Math.round(maxVideoBytes / (1024 * 1024)),
      whisper,
    });
  });

  // Whisper local service status, configuration & test
  router.get('/whisper/status', async (_req: Request, res: Response) => {
    const status = await probeWhisperAvailability();
    res.json({ whisper: status });
  });

  router.put('/whisper/config', async (req: Request, res: Response) => {
    try {
      saveWhisperConfig({
        configuredUrl: typeof req.body?.configuredUrl === 'string' ? req.body.configuredUrl : undefined,
        model: typeof req.body?.model === 'string' ? req.body.model : undefined,
        serverKind: typeof req.body?.serverKind === 'string' ? req.body.serverKind : undefined,
        allowCloudWhisper: typeof req.body?.allowCloudWhisper === 'boolean' ? req.body.allowCloudWhisper : undefined,
        apiKey: typeof req.body?.apiKey === 'string' ? req.body.apiKey : undefined,
        clearApiKey: Boolean(req.body?.clearApiKey),
      });
      const whisper = await probeWhisperAvailability();
      res.json({ whisper });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid Whisper settings.' });
    }
  });

  router.post('/whisper/test', async (_req: Request, res: Response) => {
    const whisper = await probeWhisperAvailability();
    res.json({ whisper });
  });

  router.get('/transcribe/:taskId', (req: Request, res: Response) => {
    const job = getTranscriptionJob(req.params.taskId);
    if (!job) {
      const row = db
        .prepare(`SELECT id, status, progress, error_message, output_json FROM tasks WHERE id = ?`)
        .get(req.params.taskId) as
        | { id: string; status: string; progress: number; error_message: string | null; output_json: string | null }
        | undefined;
      if (!row) {
        res.status(404).json({ error: 'Transcription job not found.' });
        return;
      }
      res.json({
        job: {
          taskId: row.id,
          videoId: '',
          status: row.status === 'cancelled' ? 'failed' : row.status,
          stage: row.status,
          progress: row.progress,
          chunksCompleted: row.status === 'completed' ? 1 : 0,
          totalChunks: 1,
          language: 'auto',
          error: row.error_message,
        },
      });
      return;
    }
    res.json({ job });
  });

  router.post('/transcribe/:taskId/cancel', (req: Request, res: Response) => {
    const job = cancelTranscriptionJob(req.params.taskId);
    res.json({ cancelled: true, job });
  });

  // List & fetch videos
  router.get('/videos', (_req: Request, res: Response) => {
    const rows = db
      .prepare(`SELECT * FROM media_videos ORDER BY created_at DESC LIMIT 40`)
      .all() as unknown as MediaVideoRow[];
    res.json({ videos: rows.map((r) => mapVideoRow(r, true)) });
  });

  router.get('/videos/:id', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM media_videos WHERE id = ?`)
      .get(req.params.id) as unknown as MediaVideoRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    res.json({ video: mapVideoRow(row, true) });
  });

  // Streaming binary upload (application/octet-stream) OR JSON base64 fallback
  router.post(
    '/videos/upload',
    express.raw({ type: 'application/octet-stream', limit: maxVideoBytes }),
    async (req: Request, res: Response) => {
      try {
        let rawBuffer: Buffer;
        let rawName = 'video.mp4';
        let mimeType = 'video/mp4';

        if (Buffer.isBuffer(req.body)) {
          rawBuffer = req.body;
          const hdrName = String(req.headers['x-file-name'] || 'video.mp4');
          try {
            rawName = decodeURIComponent(hdrName);
          } catch {
            rawName = hdrName;
          }
          mimeType = String(req.headers['x-mime-type'] || 'video/mp4').slice(0, 100);
        } else if (req.body && typeof req.body.contentBase64 === 'string') {
          rawName = String(req.body.name || 'video.mp4');
          mimeType = String(req.body.mimeType || 'video/mp4').slice(0, 100);
          const cleanB64 = req.body.contentBase64.replace(/^data:[^;]+;base64,/, '');
          rawBuffer = Buffer.from(cleanB64, 'base64');
        } else {
          res.status(400).json({ error: 'Upload a binary video payload (application/octet-stream) or contentBase64.' });
          return;
        }

        if (rawBuffer.byteLength === 0) {
          res.status(400).json({ error: 'Video payload is empty.' });
          return;
        }
        if (rawBuffer.byteLength > maxVideoBytes) {
          res.status(413).json({ error: `Video exceeds ${Math.round(maxVideoBytes / 1048576)} MB limit.` });
          return;
        }

        const cleanName = sanitizeFilename(rawName);
        const id = `vid-${crypto.randomUUID().slice(0, 8)}`;
        const ext = path.extname(cleanName).replace('.', '').toLowerCase() || 'mp4';
        const storedName = `${id}_${cleanName}`;
        const videoPath = resolveMediaFile(storedName);
        fs.writeFileSync(videoPath, rawBuffer);

        const sha256 = crypto.createHash('sha256').update(rawBuffer).digest('hex');
        const sha512 = crypto.createHash('sha512').update(rawBuffer).digest('hex');

        const probed = await probeVideoMetadata(videoPath, rawBuffer.byteLength);
        const audioAndSubs = await extractAudioAndSubtitles(videoPath, id, probed.metadata);
        const createdAt = new Date().toISOString();

        db.prepare(
          `INSERT INTO media_videos
            (id, file_name, stored_name, mime_type, extension, size_bytes, duration_sec, width, height, fps, codec_summary, metadata_json, integrity_json, sha256, sha512, subtitles_json, waveform_json, transcript_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
        ).run(
          id,
          cleanName,
          storedName,
          mimeType,
          ext,
          rawBuffer.byteLength,
          probed.durationSec,
          probed.width,
          probed.height,
          probed.fps,
          probed.codecSummary,
          JSON.stringify(probed.metadata),
          JSON.stringify(probed.integrity),
          sha256,
          sha512,
          JSON.stringify(audioAndSubs.subtitles),
          JSON.stringify(audioAndSubs.waveform),
          createdAt
        );

        // Extract initial starter keyframe/sample frames automatically (up to 4)
        const starterFrames = await extractVideoFrames({
          videoPath,
          videoId: id,
          durationSec: probed.durationSec,
          mode: 'keyframe',
          maxFrames: 4,
          existingFrames: [],
        }).catch(() => []);

        const insFrame = db.prepare(
          `INSERT INTO media_frames (id, video_id, timestamp_ms, mode, stored_name, dhash, duplicate_of_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const f of starterFrames) {
          insFrame.run(f.id, id, f.timestampMs, f.mode, f.storedName, f.dhash, f.duplicateOfId, createdAt);
        }

        const subSummary = audioAndSubs.subtitles.map((s) => s.text).join(' ').slice(0, 500);
        upsertLocalIndex(
          `video:${id}`,
          'file',
          id,
          cleanName,
          `Video ${probed.width}×${probed.height} (${probed.durationSec}s, ${probed.codecSummary}) SHA-256: ${sha256}. ${subSummary}`,
          `video,media,${ext}`
        );
        db.prepare(`UPDATE tools SET execution_count = execution_count + 1, last_used_at = ? WHERE id = 'media.video-intel'`).run(
          createdAt
        );
        logActivity(
          'info',
          'media',
          `Ingested video: ${cleanName}`,
          `${probed.width}×${probed.height} · ${probed.durationSec.toFixed(1)}s · ${starterFrames.length} starter frames · ${audioAndSubs.subtitles.length} subtitle cues`,
          'media.video-intel'
        );
        appendCustodyEvent({
          evidenceType: 'media',
          evidenceId: id,
          fileName: cleanName,
          action: 'ingested',
          sha256,
          detail: `${probed.width}x${probed.height} ${probed.codecSummary} (${rawBuffer.byteLength} bytes)`,
        });

        const saved = db.prepare(`SELECT * FROM media_videos WHERE id = ?`).get(id) as unknown as MediaVideoRow;
        res.status(201).json({ video: mapVideoRow(saved, true) });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Video ingest failed.' });
      }
    }
  );

  // HTTP Range video stream for smooth HTML5 seeking
  router.get('/videos/:id/stream', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT stored_name, mime_type FROM media_videos WHERE id = ?`)
      .get(req.params.id) as { stored_name: string; mime_type: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const videoPath = resolveMediaFile(row.stored_name);
    if (!fs.existsSync(videoPath)) {
      res.status(404).json({ error: 'Video file missing on disk.' });
      return;
    }
    const stat = fs.statSync(videoPath);
    const total = stat.size;
    const range = req.headers.range;
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Math.max(0, Number.parseInt(parts[0] || '0', 10) || 0);
      const end = parts[1] ? Math.min(total - 1, Number.parseInt(parts[1], 10)) : total - 1;
      const chunkSize = Math.max(1, end - start + 1);
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': row.mime_type || 'video/mp4',
      });
      fs.createReadStream(videoPath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      'Content-Length': total,
      'Accept-Ranges': 'bytes',
      'Content-Type': row.mime_type || 'video/mp4',
    });
    fs.createReadStream(videoPath).pipe(res);
  });

  // Extracted WAV audio download/playback
  router.get('/videos/:id/audio', (req: Request, res: Response) => {
    const audioPath = resolveMediaFile(`${req.params.id}_audio.wav`);
    if (!fs.existsSync(audioPath)) {
      res.status(404).json({ error: 'Extracted audio stream not available for this video.' });
      return;
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(audioPath).pipe(res);
  });

  // Re-run local audio & subtitle extraction
  router.post('/videos/:id/audio-analyze', async (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM media_videos WHERE id = ?`)
      .get(req.params.id) as unknown as MediaVideoRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const videoPath = resolveMediaFile(row.stored_name);
    const meta = row.metadata_json
      ? (JSON.parse(row.metadata_json) as VideoMetadata)
      : (await probeVideoMetadata(videoPath, row.size_bytes)).metadata;
    const result = await extractAudioAndSubtitles(videoPath, row.id, meta);

    db.prepare(`UPDATE media_videos SET subtitles_json = ?, waveform_json = ? WHERE id = ?`).run(
      JSON.stringify(result.subtitles),
      JSON.stringify(result.waveform),
      row.id
    );
    logActivity(
      'info',
      'media',
      `Extracted audio & subtitles for ${row.file_name}`,
      `${result.subtitles.length} subtitle cue(s), ${result.waveform.peaks.length} waveform bars.`,
      'media.video-intel'
    );
    res.json({ waveform: result.waveform, subtitles: result.subtitles });
  });

  // Start local Whisper-compatible transcription (never silently uploads externally)
  router.post('/videos/:id/transcribe', async (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM media_videos WHERE id = ?`)
      .get(req.params.id) as unknown as MediaVideoRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const lang = (['auto', 'en', 'hi'].includes(String(req.body?.language))
      ? String(req.body.language)
      : 'auto') as 'auto' | 'en' | 'hi';
    const consentRemoteUpload = Boolean(req.body?.consentRemoteUpload);

    try {
      const cfg = getWhisperConfig();
      if (!cfg.isLoopback && (!cfg.allowCloudWhisper || !consentRemoteUpload)) {
        res.status(403).json({
          error:
            'External/cloud transcription is disabled by default. Configure a loopback Whisper server (127.0.0.1 / localhost) or enable remote upload consent.',
        });
        return;
      }
      const job = await startWhisperTranscriptionJob({
        videoId: row.id,
        fileName: row.file_name,
        videoPath: resolveMediaFile(row.stored_name),
        durationSec: row.duration_sec,
        language: lang,
        consentRemoteUpload,
      });
      res.status(202).json({ job });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start transcription.' });
    }
  });

  // Extract frames (manual timestamp, keyframes, scene cuts, or range sampling)
  router.post('/videos/:id/extract-frames', async (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM media_videos WHERE id = ?`)
      .get(req.params.id) as unknown as MediaVideoRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }

    const mode = (['manual', 'keyframe', 'scene', 'range'].includes(String(req.body?.mode))
      ? String(req.body.mode)
      : 'keyframe') as 'manual' | 'keyframe' | 'scene' | 'range';

    const existing = db
      .prepare(`SELECT id, dhash FROM media_frames WHERE video_id = ?`)
      .all(row.id) as Array<{ id: string; dhash: string }>;

    try {
      const extracted = await extractVideoFrames({
        videoPath: resolveMediaFile(row.stored_name),
        videoId: row.id,
        durationSec: row.duration_sec,
        mode,
        timestampMs: typeof req.body?.timestampMs === 'number' ? req.body.timestampMs : undefined,
        startMs: typeof req.body?.startMs === 'number' ? req.body.startMs : undefined,
        endMs: typeof req.body?.endMs === 'number' ? req.body.endMs : undefined,
        fps: typeof req.body?.fps === 'number' ? req.body.fps : undefined,
        maxFrames: typeof req.body?.maxFrames === 'number' ? req.body.maxFrames : undefined,
        existingFrames: existing,
      });

      const createdAt = new Date().toISOString();
      const insFrame = db.prepare(
        `INSERT INTO media_frames (id, video_id, timestamp_ms, mode, stored_name, dhash, duplicate_of_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const f of extracted) {
        insFrame.run(f.id, row.id, f.timestampMs, f.mode, f.storedName, f.dhash, f.duplicateOfId, createdAt);
      }

      const allFrames = (
        db
          .prepare(`SELECT * FROM media_frames WHERE video_id = ? ORDER BY timestamp_ms ASC, created_at ASC`)
          .all(row.id) as unknown as MediaFrameRow[]
      ).map(mapFrameRow);

      logActivity(
        'info',
        'media',
        `Extracted ${extracted.length} frame(s) from ${row.file_name}`,
        `Mode: ${mode} (${extracted.filter((x) => x.duplicateOfId).length} perceptual duplicate(s) flagged).`,
        'media.video-intel'
      );
      res.json({ extractedCount: extracted.length, frames: allFrames });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Frame extraction failed.' });
    }
  });

  router.get('/frames/:frameId/preview', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT stored_name FROM media_frames WHERE id = ?`)
      .get(req.params.frameId) as { stored_name: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Frame not found.' });
      return;
    }
    const p = resolveMediaFile(row.stored_name);
    if (!fs.existsSync(p)) {
      res.status(404).json({ error: 'Frame PNG missing.' });
      return;
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(p).pipe(res);
  });

  // Video Frame OCR & Repeated Text Merger
  router.post('/videos/:id/ocr-frames', async (req: Request, res: Response) => {
    const videoRow = db
      .prepare(`SELECT * FROM media_videos WHERE id = ?`)
      .get(req.params.id) as unknown as MediaVideoRow | undefined;
    if (!videoRow) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }

    const language = String(req.body?.language || 'eng');
    const frameIds = Array.isArray(req.body?.frameIds) ? (req.body.frameIds as string[]) : null;
    const startMs = typeof req.body?.startMs === 'number' ? req.body.startMs : null;
    const endMs = typeof req.body?.endMs === 'number' ? req.body.endMs : null;

    let frames = db
      .prepare(`SELECT * FROM media_frames WHERE video_id = ? ORDER BY timestamp_ms ASC`)
      .all(videoRow.id) as unknown as MediaFrameRow[];

    if (frameIds && frameIds.length > 0) {
      const wanted = new Set(frameIds);
      frames = frames.filter((f) => wanted.has(f.id));
    } else if (startMs !== null && endMs !== null) {
      frames = frames.filter((f) => f.timestamp_ms >= startMs && f.timestamp_ms <= endMs);
    }

    if (frames.length === 0) {
      res.status(400).json({ error: 'No extracted frames match selection. Extract frames first.' });
      return;
    }

    const targetFrames = frames.slice(0, 16);
    const ocrItems: { frameId: string; timestampMs: number; ocr: OcrResult }[] = [];

    for (const f of targetFrames) {
      const buf = fs.readFileSync(resolveMediaFile(f.stored_name));
      const ocr = await runLocalOcr({
        imageBuffer: buf,
        language,
        variant: `video-frame-${f.timestamp_ms}ms`,
        originalWidth: videoRow.width > 0 ? videoRow.width : 1280,
        originalHeight: videoRow.height > 0 ? videoRow.height : 720,
      });
      db.prepare(`UPDATE media_frames SET ocr_json = ? WHERE id = ?`).run(JSON.stringify(ocr), f.id);
      ocrItems.push({ frameId: f.id, timestampMs: f.timestamp_ms, ocr });
    }

    const merged = mergeRepeatedVideoOcr(ocrItems);
    const allFrames = (
      db
        .prepare(`SELECT * FROM media_frames WHERE video_id = ? ORDER BY timestamp_ms ASC, created_at ASC`)
        .all(videoRow.id) as unknown as MediaFrameRow[]
    ).map(mapFrameRow);

    const combinedText = merged.map((m) => m.text).join(' ').slice(0, 1000);
    upsertLocalIndex(
      `video-ocr:${videoRow.id}`,
      'file',
      videoRow.id,
      `${videoRow.file_name} (Video OCR)`,
      combinedText || 'Video OCR ran with empty text.',
      `video,ocr,${language}`
    );
    logActivity(
      'info',
      'media',
      `Video OCR completed on ${videoRow.file_name}`,
      `${targetFrames.length} frame(s) scanned (${language}) -> ${merged.length} deduplicated caption segment(s).`,
      'media.video-intel'
    );

    res.json({ scannedFrames: targetFrames.length, mergedSegments: merged, frames: allFrames });
  });

  // Detect symbols inside a specific extracted video frame
  router.post('/frames/:frameId/symbols', async (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM media_frames WHERE id = ?`)
      .get(req.params.frameId) as unknown as MediaFrameRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Frame not found.' });
      return;
    }
    const buf = fs.readFileSync(resolveMediaFile(row.stored_name));
    const ocr = row.ocr_json ? (JSON.parse(row.ocr_json) as OcrResult) : null;
    const symbols = await detectVisualSymbols(buf, ocr);
    db.prepare(`UPDATE media_frames SET symbols_json = ? WHERE id = ?`).run(JSON.stringify(symbols), row.id);
    res.json({ frameId: row.id, symbols });
  });

  // Visual diff between two frames of a video
  router.post('/videos/:id/frame-diff', async (req: Request, res: Response) => {
    const frameAId = String(req.body?.frameAId || '');
    const frameBId = String(req.body?.frameBId || '');
    const rowA = db
      .prepare(`SELECT * FROM media_frames WHERE id = ? AND video_id = ?`)
      .get(frameAId, req.params.id) as unknown as MediaFrameRow | undefined;
    const rowB = db
      .prepare(`SELECT * FROM media_frames WHERE id = ? AND video_id = ?`)
      .get(frameBId, req.params.id) as unknown as MediaFrameRow | undefined;

    if (!rowA || !rowB) {
      res.status(404).json({ error: 'Select two valid extracted frames from this video.' });
      return;
    }

    const bufA = fs.readFileSync(resolveMediaFile(rowA.stored_name));
    const bufB = fs.readFileSync(resolveMediaFile(rowB.stored_name));
    const diff = await generateVisualDiffMap(bufA, bufB);
    res.json({ frameAId, frameBId, ...diff });
  });

  // Promote an extracted frame into Visual Intelligence Engine
  router.post('/frames/:frameId/promote', async (req: Request, res: Response) => {
    const frame = db
      .prepare(`SELECT * FROM media_frames WHERE id = ?`)
      .get(req.params.frameId) as unknown as MediaFrameRow | undefined;
    if (!frame) {
      res.status(404).json({ error: 'Frame not found.' });
      return;
    }
    const video = db
      .prepare(`SELECT file_name FROM media_videos WHERE id = ?`)
      .get(frame.video_id) as { file_name: string } | undefined;

    if (frame.promoted_visual_id) {
      const existingVis = db.prepare(`SELECT id FROM visual_images WHERE id = ?`).get(frame.promoted_visual_id);
      if (existingVis) {
        res.json({ visualImageId: frame.promoted_visual_id, alreadyPromoted: true });
        return;
      }
    }

    const frameBuf = fs.readFileSync(resolveMediaFile(frame.stored_name));
    const visId = `vis-${crypto.randomUUID().slice(0, 8)}`;
    const cleanName = sanitizeFilename(`${video?.file_name || 'video'}_t${(frame.timestamp_ms / 1000).toFixed(1)}s.png`);
    const storedName = `${visId}_orig_${cleanName}`;
    const previewName = `${visId}_preview.png`;

    const normalized = await normalizeToPng(frameBuf);
    fs.writeFileSync(resolveVisualFile(storedName), frameBuf);
    fs.writeFileSync(resolveVisualFile(previewName), normalized.pngBuffer);

    const sha256 = crypto.createHash('sha256').update(frameBuf).digest('hex');
    const sha512 = crypto.createHash('sha512').update(frameBuf).digest('hex');
    const dhash = await computeDHash(normalized.pngBuffer);
    const phash = await computePHash(normalized.pngBuffer);

    const metadata = await extractImageMetadata({
      rawBuffer: frameBuf,
      pngBuffer: normalized.pngBuffer,
      fileName: cleanName,
      mimeType: 'image/png',
      extension: 'png',
      width: normalized.width,
      height: normalized.height,
      channels: normalized.channels,
      hasAlpha: normalized.hasAlpha,
    });
    const otherImages = db.prepare(`SELECT id, file_name AS fileName, dhash FROM visual_images`).all() as Array<{
      id: string;
      fileName: string;
      dhash: string;
    }>;
    const forensics = await runImageForensics({
      rawBuffer: frameBuf,
      pngBuffer: normalized.pngBuffer,
      extension: 'png',
      sha256,
      sha512,
      dhash,
      phash,
      metadata,
      otherImages,
    });

    const createdAt = new Date().toISOString();
    db.prepare(
      `INSERT INTO visual_images
        (id, file_name, stored_name, preview_name, mime_type, extension, size_bytes, width, height, sha256, sha512, dhash, phash, metadata_json, forensics_json, last_ocr_json, last_symbols_json, created_at)
       VALUES (?, ?, ?, ?, 'image/png', 'png', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      visId,
      cleanName,
      storedName,
      previewName,
      frameBuf.byteLength,
      normalized.width,
      normalized.height,
      sha256,
      sha512,
      dhash,
      phash,
      JSON.stringify(metadata),
      JSON.stringify(forensics),
      frame.ocr_json,
      frame.symbols_json,
      createdAt
    );

    db.prepare(`UPDATE media_frames SET promoted_visual_id = ? WHERE id = ?`).run(visId, frame.id);
    logActivity('info', 'media', `Sent video frame to Visual Intelligence`, `${cleanName} (${visId})`, 'media.video-intel');
    appendCustodyEvent({
      evidenceType: 'visual',
      evidenceId: visId,
      fileName: cleanName,
      action: 'promoted',
      sha256,
      detail: `Promoted frame ${frame.id} (@ ${frame.timestamp_ms}ms) from video ${frame.video_id}`,
    });
    res.status(201).json({ visualImageId: visId, alreadyPromoted: false });
  });

  // Export timestamped transcript or video OCR transcript
  router.get('/videos/:id/transcript-export', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM media_videos WHERE id = ?`)
      .get(req.params.id) as unknown as MediaVideoRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }

    const video = mapVideoRow(row, true);
    const source = String(req.query.source || 'auto'); // auto | speech | subtitles | ocr
    const format = String(req.query.format || 'txt').toLowerCase();
    const base = sanitizeFilename(video.fileName.replace(/\.[^.]+$/, ''));

    appendCustodyEvent({
      evidenceType: 'media',
      evidenceId: row.id,
      fileName: video.fileName,
      action: 'exported',
      sha256: row.sha256,
      detail: `Exported transcript (${format.toUpperCase()}, source=${source})`,
    });

    let cues: Array<{ startMs: number; endMs: number; text: string; tag: string }> = [];
    if (source === 'ocr') {
      const merged = mergeRepeatedVideoOcr(
        video.frames.filter((f) => f.ocr).map((f) => ({ frameId: f.id, timestampMs: f.timestampMs, ocr: f.ocr! }))
      );
      cues = merged.map((m) => ({
        startMs: m.startMs,
        endMs: Math.max(m.endMs, m.startMs + 2000),
        text: m.text,
        tag: `Frame OCR (${m.meanConfidence}%)`,
      }));
    } else if (source === 'speech' && video.transcript) {
      cues = video.transcript.segments.map((s) => ({
        startMs: s.startMs,
        endMs: s.endMs,
        text: s.text,
        tag: s.source,
      }));
    } else if (source === 'subtitles' || (!video.transcript && video.subtitles.length > 0)) {
      cues = video.subtitles.map((s) => ({
        startMs: s.startMs,
        endMs: s.endMs,
        text: s.text,
        tag: `Subtitle (${s.language})`,
      }));
    } else if (video.transcript) {
      cues = video.transcript.segments.map((s) => ({
        startMs: s.startMs,
        endMs: s.endMs,
        text: s.text,
        tag: s.source,
      }));
    } else {
      const merged = mergeRepeatedVideoOcr(
        video.frames.filter((f) => f.ocr).map((f) => ({ frameId: f.id, timestampMs: f.timestampMs, ocr: f.ocr! }))
      );
      cues = merged.map((m) => ({
        startMs: m.startMs,
        endMs: Math.max(m.endMs, m.startMs + 2000),
        text: m.text,
        tag: `Frame OCR (${m.meanConfidence}%)`,
      }));
    }

    if (format === 'srt') {
      const body = cues
        .map((c, idx) => `${idx + 1}\n${msToSrtTime(c.startMs)} --> ${msToSrtTime(c.endMs)}\n${c.text}\n`)
        .join('\n');
      res.setHeader('Content-Type', 'application/x-subrip; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${base}-transcript.srt"`);
      res.send(body || '1\n00:00:00,000 --> 00:00:01,000\n[No transcript segments available]\n');
      return;
    }

    if (format === 'vtt') {
      const body = [
        'WEBVTT',
        '',
        ...cues.map(
          (c, idx) =>
            `${idx + 1}\n${msToSrtTime(c.startMs).replace(',', '.')} --> ${msToSrtTime(c.endMs).replace(',', '.')}\n${c.text}\n`
        ),
      ].join('\n');
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${base}-transcript.vtt"`);
      res.send(body);
      return;
    }

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${base}-transcript.json"`);
      res.send(JSON.stringify({ fileName: video.fileName, sha256: video.sha256, cues }, null, 2));
      return;
    }

    const txt = cues
      .map((c) => `[${msToSrtTime(c.startMs)} -> ${msToSrtTime(c.endMs)}] (${c.tag}) ${c.text}`)
      .join('\n');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${base}-transcript.txt"`);
    res.send(txt || 'No transcript or subtitle cues extracted.');
  });

  router.delete('/videos/:id', (req: Request, res: Response) => {
    const row = db
      .prepare(`SELECT * FROM media_videos WHERE id = ?`)
      .get(req.params.id) as unknown as MediaVideoRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const frames = db
      .prepare(`SELECT stored_name FROM media_frames WHERE video_id = ?`)
      .all(row.id) as Array<{ stored_name: string }>;

    for (const f of [row.stored_name, `${row.id}_audio.wav`, ...frames.map((fr) => fr.stored_name)]) {
      try {
        const p = resolveMediaFile(f);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore missing
      }
    }
    db.prepare(`DELETE FROM media_frames WHERE video_id = ?`).run(row.id);
    db.prepare(`DELETE FROM media_videos WHERE id = ?`).run(row.id);
    db.prepare(`DELETE FROM local_index WHERE id IN (?, ?, ?)`).run(
      `video:${row.id}`,
      `video-ocr:${row.id}`,
      `video-transcript:${row.id}`
    );
    logActivity('warning', 'media', `Deleted video asset: ${row.file_name}`, `Removed video, audio, and extracted frames.`);
    appendCustodyEvent({
      evidenceType: 'media',
      evidenceId: row.id,
      fileName: row.file_name,
      action: 'deleted',
      sha256: row.sha256,
      detail: `Deleted video asset, extracted audio, and ${frames.length} extracted frames`,
    });
    res.json({ deleted: true, id: row.id });
  });

  return router;
}
