import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { db, getSetting, logActivity, setSetting, upsertLocalIndex } from '../db.ts';
import {
  assertSafeOutboundUrl,
  decryptSecret,
  encryptSecret,
  isLoopbackHttpUrl,
  isValidOutboundHttpUrl,
  maskSecretHint,
  safeFetch,
} from '../security.ts';
import { resolveMediaFile } from './ffmpegEngine.ts';
import type {
  TranscriptResult,
  TranscriptSegment,
  TranscriptionProgressJob,
  WhisperServiceStatus,
} from '../../src/types/mediaOsint.ts';

const execFileAsync = promisify(execFile);

const MAX_CONCURRENT_WHISPER = 2;
const activeJobs = new Map<string, TranscriptionProgressJob>();
const activeControllers = new Map<string, AbortController>();

export function getWhisperConfig() {
  const configuredUrl = getSetting('whisperUrl', 'http://127.0.0.1:8000').trim() || 'http://127.0.0.1:8000';
  const model = getSetting('whisperModel', 'base').trim() || 'base';
  const serverKind = getSetting('whisperServerKind', 'auto').trim() || 'auto';
  const allowCloudWhisper = getSetting('allowCloudWhisper', 'false') === 'true';
  const encKey = getSetting('whisperApiKeyEncrypted', '');
  const apiKey = decryptSecret(encKey);

  return {
    configuredUrl,
    model,
    serverKind,
    allowCloudWhisper,
    apiKey,
    hasApiKey: apiKey.length > 0,
    keyHint: maskSecretHint(apiKey),
    isLoopback: isLoopbackHttpUrl(configuredUrl),
  };
}

export function saveWhisperConfig(input: {
  configuredUrl?: string;
  model?: string;
  serverKind?: string;
  allowCloudWhisper?: boolean;
  apiKey?: string;
  clearApiKey?: boolean;
}) {
  if (typeof input.configuredUrl === 'string') {
    const cleanUrl = input.configuredUrl.trim().replace(/\/+$/, '');
    if (cleanUrl) {
      const loopback = isLoopbackHttpUrl(cleanUrl);
      if (!loopback) {
        const check = isValidOutboundHttpUrl(cleanUrl);
        if (!check.valid) {
          throw new Error(check.reason || 'Invalid Whisper service URL.');
        }
      }
      setSetting('whisperUrl', cleanUrl);
    }
  }
  if (typeof input.model === 'string' && input.model.trim()) {
    setSetting('whisperModel', input.model.trim().slice(0, 80));
  }
  if (typeof input.serverKind === 'string' && ['auto', 'openai-whisper', 'whisper-cpp'].includes(input.serverKind)) {
    setSetting('whisperServerKind', input.serverKind);
  }
  if (typeof input.allowCloudWhisper === 'boolean') {
    setSetting('allowCloudWhisper', input.allowCloudWhisper ? 'true' : 'false');
  }
  if (input.clearApiKey) {
    setSetting('whisperApiKeyEncrypted', '');
  } else if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
    setSetting('whisperApiKeyEncrypted', encryptSecret(input.apiKey.trim()));
  }
  logActivity('info', 'media', 'Updated local transcription configuration', `Target: ${getWhisperConfig().configuredUrl}`);
}

export function buildWhisperSetupGuide() {
  return {
    summary:
      'SENTOOL performs audio extraction, amplitude waveforms, and embedded subtitle decoding offline via FFmpeg. For full speech-to-text, connect any local Whisper-compatible HTTP server on loopback.',
    privacyRule:
      'Cloud transcription is disabled by default. SENTOOL never silently uploads audio externally and refuses non-loopback endpoints unless explicitly enabled.',
    recommendedModels: [
      {
        name: 'base (Multilingual)',
        languages: 'English (en), Hindi (hi), 90+ languages',
        ramNote: '~1 GB RAM · Fast CPU/GPU inference',
      },
      {
        name: 'small / faster-whisper-small',
        languages: 'High accuracy English + Hindi (Devanagari)',
        ramNote: '~2 GB RAM · Recommended for mixed EN/HI speech',
      },
      {
        name: 'medium / large-v3-turbo',
        languages: 'Studio-grade Hindi & accented English',
        ramNote: '~5–6 GB VRAM/RAM',
      },
    ],
    commands: [
      {
        title: 'Option A: Faster-Whisper / Speaches OpenAI-Compatible Server (Docker or Python)',
        command: 'docker run --rm -p 127.0.0.1:8000:8000 ghcr.io/speaches-ai/speaches:latest-cpu',
      },
      {
        title: 'Option B: whisper.cpp Local HTTP Server (Multilingual ggml-small.bin)',
        command: './whisper-server -m models/ggml-small.bin --host 127.0.0.1 --port 8080 -l auto',
      },
      {
        title: 'Option C: Faster-Whisper via Python FastAPI',
        command: 'pip install faster-whisper fastapi uvicorn && uvicorn server:app --host 127.0.0.1 --port 8000',
      },
    ],
  };
}

export async function probeWhisperAvailability(): Promise<WhisperServiceStatus> {
  const cfg = getWhisperConfig();
  const base: WhisperServiceStatus = {
    configuredUrl: cfg.configuredUrl,
    model: cfg.model,
    serverKind: cfg.serverKind,
    isLoopback: cfg.isLoopback,
    allowCloudWhisper: cfg.allowCloudWhisper,
    hasApiKey: cfg.hasApiKey,
    available: false,
    detectedBackend: 'unavailable',
    installedModels: [],
    latencyMs: null,
    error: null,
    setupGuide: buildWhisperSetupGuide(),
  };

  if (!cfg.isLoopback && !cfg.allowCloudWhisper) {
    base.error = 'Non-loopback endpoint paused: external/cloud audio upload is disabled by default.';
    return base;
  }

  const headers: Record<string, string> = {};
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

  const started = Date.now();
  // Probe OpenAI-compatible /v1/models first, then /health or root
  const candidates = [
    { path: '/v1/models', kind: 'OpenAI-Compatible Whisper (Speaches / Faster-Whisper)' },
    { path: '/health', kind: 'Whisper HTTP Server' },
    { path: '/', kind: 'whisper.cpp HTTP Server' },
  ];

  for (const c of candidates) {
    try {
      const resp = await safeFetch(`${cfg.configuredUrl}${c.path}`, {
        method: 'GET',
        headers,
        timeoutMs: 1800,
        allowLoopback: cfg.isLoopback,
      });
      const latencyMs = Date.now() - started;
      if (resp.ok || resp.status === 401 || resp.status === 405) {
        const models: string[] = [];
        let backendLabel = c.kind;
        if (c.path === '/v1/models' && resp.ok) {
          const json = (await resp.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
          for (const m of json?.data ?? []) {
            if (m.id) models.push(m.id);
          }
        } else if (c.path === '/' && resp.ok) {
          const text = await resp.text().catch(() => '');
          if (text.toLowerCase().includes('whisper')) backendLabel = 'whisper.cpp HTTP Server';
        }
        return {
          ...base,
          available: resp.ok,
          detectedBackend: backendLabel,
          installedModels: models,
          latencyMs,
          error: resp.ok ? null : `HTTP ${resp.status} checking ${c.path}`,
        };
      }
    } catch {
      // Try next probe path
    }
  }

  base.error = `No Whisper-compatible server responded at ${cfg.configuredUrl}. Local FFmpeg subtitle & waveform extraction remains active offline.`;
  return base;
}

export function getTranscriptionJob(taskId: string): TranscriptionProgressJob | null {
  return activeJobs.get(taskId) ?? null;
}

export function getWhisperJobMetrics() {
  return {
    maxConcurrent: MAX_CONCURRENT_WHISPER,
    activeCount: activeControllers.size,
    activeTaskIds: Array.from(activeControllers.keys()),
  };
}

export function cancelTranscriptionJob(taskId: string): TranscriptionProgressJob | null {
  const controller = activeControllers.get(taskId);
  const job = activeJobs.get(taskId);
  if (controller) {
    controller.abort(new Error('Transcription cancelled by operator.'));
    activeControllers.delete(taskId);
  }
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE tasks SET status = 'cancelled', error_message = 'Cancelled by operator.', completed_at = ? WHERE id = ? AND status IN ('queued', 'running')`
  ).run(now, taskId);
  if (job) {
    job.status = 'failed';
    job.stage = 'Cancelled';
    job.error = 'Cancelled by operator.';
    logActivity('warning', 'media', `Cancelled transcription job ${taskId}`, 'Stopped by operator.', 'media.video-intel');
    return job;
  }
  return null;
}

function updateTaskDb(
  taskId: string,
  status: 'running' | 'completed' | 'failed',
  progress: number,
  output: Record<string, unknown> | null,
  errorMessage: string | null = null
) {
  const now = new Date().toISOString();
  if (status === 'running') {
    db.prepare(`UPDATE tasks SET status = 'running', progress = ? WHERE id = ?`).run(progress, taskId);
  } else if (status === 'failed') {
    db.prepare(`UPDATE tasks SET status = 'failed', progress = ?, error_message = ?, completed_at = ? WHERE id = ?`).run(
      progress,
      errorMessage,
      now,
      taskId
    );
  } else {
    db.prepare(`UPDATE tasks SET status = 'completed', progress = 100, output_json = ?, completed_at = ? WHERE id = ?`).run(
      JSON.stringify(output ?? {}),
      now,
      taskId
    );
  }
}

export async function startWhisperTranscriptionJob(params: {
  videoId: string;
  fileName: string;
  videoPath: string;
  durationSec: number;
  language: 'auto' | 'en' | 'hi';
  consentRemoteUpload?: boolean;
}): Promise<TranscriptionProgressJob> {
  if (activeControllers.size >= MAX_CONCURRENT_WHISPER) {
    throw new Error(
      `Maximum concurrent audio transcription jobs (${MAX_CONCURRENT_WHISPER}) already running. Cancel one or wait for completion.`
    );
  }
  const cfg = getWhisperConfig();
  if (!cfg.isLoopback && (!cfg.allowCloudWhisper || !params.consentRemoteUpload)) {
    throw new Error(
      'External audio upload blocked: cloud transcription is disabled by default. Configure a local loopback Whisper URL or explicitly enable external transcription consent.'
    );
  }
  await assertSafeOutboundUrl(cfg.configuredUrl, { allowLoopback: cfg.isLoopback });

  const probe = await probeWhisperAvailability();
  if (!probe.available) {
    throw new Error(
      probe.error ||
        `Local Whisper server at ${cfg.configuredUrl} is not reachable. Extract embedded subtitles offline or start a local Whisper server first.`
    );
  }

  const taskId = `tsk-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO tasks (id, tool_id, tool_name, title, status, progress, mode, input_json, output_json, error_message, created_at, started_at, completed_at)
     VALUES (?, 'media.video-intel', 'Local Audio Transcription', ?, 'queued', 5, 'local-whisper', ?, NULL, NULL, ?, ?, NULL)`
  ).run(
    taskId,
    `Transcribe ${params.fileName} (${params.language})`,
    JSON.stringify({ videoId: params.videoId, language: params.language, endpoint: cfg.configuredUrl }),
    now,
    now
  );

  const job: TranscriptionProgressJob = {
    taskId,
    videoId: params.videoId,
    status: 'running',
    stage: 'Preparing 16kHz WAV audio chunks',
    progress: 10,
    chunksCompleted: 0,
    totalChunks: 1,
    language: params.language,
    error: null,
  };
  activeJobs.set(taskId, job);
  const controller = new AbortController();
  activeControllers.set(taskId, controller);

  // Execute asynchronously so frontend polls live progress
  void (async () => {
    const tempChunkFiles: string[] = [];
    try {
      updateTaskDb(taskId, 'running', 15, null);
      const audioName = `${params.videoId}_audio.wav`;
      const audioPath = resolveMediaFile(audioName);
      if (!fs.existsSync(audioPath)) {
        await execFileAsync(
          'ffmpeg',
          ['-y', '-v', 'error', '-i', params.videoPath, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', audioPath],
          { timeout: 60000 }
        );
      }

      const chunkDurationSec = 60;
      const totalDur = Math.max(1, params.durationSec || 60);
      const chunkCount = Math.max(1, Math.ceil(totalDur / chunkDurationSec));
      job.totalChunks = chunkCount;
      job.stage = `Transcribing via ${probe.detectedBackend}`;
      job.progress = 25;
      updateTaskDb(taskId, 'running', 25, null);

      const segments: TranscriptSegment[] = [];
      const headers: Record<string, string> = {};
      if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

      const useWhisperCpp =
        cfg.serverKind === 'whisper-cpp' ||
        (cfg.serverKind === 'auto' && probe.detectedBackend.toLowerCase().includes('whisper.cpp'));

      for (let idx = 0; idx < chunkCount; idx++) {
        if (controller.signal.aborted) {
          throw new Error('Transcription cancelled by operator.');
        }
        const startSec = idx * chunkDurationSec;
        let chunkPath = audioPath;
        if (chunkCount > 1) {
          const chunkName = `${params.videoId}_chunk_${taskId}_${idx}.wav`;
          chunkPath = resolveMediaFile(chunkName);
          tempChunkFiles.push(chunkPath);
          await execFileAsync(
            'ffmpeg',
            [
              '-y',
              '-v',
              'error',
              '-ss',
              String(startSec),
              '-t',
              String(chunkDurationSec),
              '-i',
              audioPath,
              '-c',
              'copy',
              chunkPath,
            ],
            { timeout: 25000, signal: controller.signal }
          );
        }

        const buf = fs.readFileSync(chunkPath);
        const form = new FormData();
        form.append('file', new Blob([buf], { type: 'audio/wav' }), path.basename(chunkPath));

        let endpoint = `${cfg.configuredUrl}/v1/audio/transcriptions`;
        if (useWhisperCpp) {
          endpoint = `${cfg.configuredUrl}/inference`;
          form.append('response_format', 'verbose_json');
          if (params.language !== 'auto') form.append('language', params.language);
        } else {
          form.append('model', cfg.model);
          form.append('response_format', 'verbose_json');
          form.append('timestamp_granularities[]', 'segment');
          if (params.language !== 'auto') form.append('language', params.language);
        }

        const resp = await safeFetch(endpoint, {
          method: 'POST',
          headers,
          body: form,
          signal: controller.signal,
          timeoutMs: 120000,
          allowLoopback: cfg.isLoopback,
        });

        if (!resp.ok) {
          const errText = await resp.text().catch(() => '');
          throw new Error(`Whisper server HTTP ${resp.status}: ${errText.slice(0, 200)}`);
        }

        const data = (await resp.json()) as {
          text?: string;
          language?: string;
          segments?: Array<{ start?: number; end?: number; text?: string; avg_logprob?: number }>;
        };

        const offsetMs = startSec * 1000;
        if (Array.isArray(data.segments) && data.segments.length > 0) {
          for (const seg of data.segments) {
            const t = String(seg.text || '').trim();
            if (!t) continue;
            const conf =
              typeof seg.avg_logprob === 'number'
                ? Math.max(0, Math.min(100, Math.round(Math.exp(seg.avg_logprob) * 100)))
                : null;
            segments.push({
              id: `tr-${segments.length + 1}`,
              startMs: offsetMs + Math.round((seg.start ?? 0) * 1000),
              endMs: offsetMs + Math.round((seg.end ?? 2) * 1000),
              text: t,
              confidence: conf,
              language: data.language || params.language,
              source: cfg.isLoopback ? 'local-whisper' : 'remote-whisper-consented',
            });
          }
        } else if (data.text && data.text.trim()) {
          segments.push({
            id: `tr-${segments.length + 1}`,
            startMs: offsetMs,
            endMs: offsetMs + chunkDurationSec * 1000,
            text: data.text.trim(),
            confidence: null,
            language: data.language || params.language,
            source: cfg.isLoopback ? 'local-whisper' : 'remote-whisper-consented',
          });
        }

        job.chunksCompleted = idx + 1;
        job.progress = Math.min(95, 25 + Math.round(((idx + 1) / chunkCount) * 70));
        updateTaskDb(taskId, 'running', job.progress, null);
      }

      const fullText = segments.map((s) => s.text).join(' ').trim();
      const result: TranscriptResult = {
        engine: probe.detectedBackend,
        model: cfg.model,
        language: segments[0]?.language || params.language,
        source: cfg.isLoopback ? 'local-whisper' : 'remote-whisper-consented',
        generatedAt: new Date().toISOString(),
        segmentCount: segments.length,
        segments,
        fullText,
        warnings:
          segments.length === 0
            ? ['Transcription finished without recognized speech segments (silent audio or unsupported model language).']
            : [],
      };

      db.prepare(`UPDATE media_videos SET transcript_json = ? WHERE id = ?`).run(
        JSON.stringify(result),
        params.videoId
      );
      upsertLocalIndex(
        `video-transcript:${params.videoId}`,
        'file',
        params.videoId,
        `${params.fileName} (Transcript)`,
        fullText.slice(0, 1200),
        `video,audio,transcript,${result.language}`
      );
      logActivity(
        'info',
        'media',
        `Completed audio transcription for ${params.fileName}`,
        `${result.segmentCount} segments (${result.language}) via ${result.engine}`,
        'media.video-intel'
      );

      job.status = 'completed';
      job.stage = 'Completed';
      job.progress = 100;
      updateTaskDb(taskId, 'completed', 100, {
        segmentCount: result.segmentCount,
        language: result.language,
      });
    } catch (err) {
      const msg = controller.signal.aborted
        ? 'Transcription cancelled by operator.'
        : err instanceof Error
          ? err.message
          : 'Transcription failed.';
      job.status = 'failed';
      job.stage = controller.signal.aborted ? 'Cancelled' : 'Failed';
      job.error = msg;
      if (!controller.signal.aborted) {
        updateTaskDb(taskId, 'failed', job.progress, null, msg);
        logActivity('error', 'media', `Audio transcription failed for ${params.fileName}`, msg, 'media.video-intel');
      }
    } finally {
      activeControllers.delete(taskId);
      for (const f of tempChunkFiles) {
        try {
          if (fs.existsSync(f)) fs.unlinkSync(f);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  })();

  return job;
}
