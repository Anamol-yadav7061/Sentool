import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Film,
  Upload,
  Trash2,
  SkipBack,
  SkipForward,
  Camera,
  ScanText,
  AudioLines,
  FileText,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Search,
  Download,
  ScanEye,
  Shapes,
  Diff,
  Lock,
  Server,
  Terminal,
  ShieldCheck,
} from 'lucide-react';
import { mediaOsintApi } from '@/src/services/mediaOsintApi';
import { resolveApiUrl } from '@/src/core/apiConfig';
import type {
  MediaFrameRecord,
  MediaVideoRecord,
  MergedVideoOcrSegment,
  TranscriptionProgressJob,
  WhisperServiceStatus,
} from '@/src/types/mediaOsint';
import type { NavSection } from '@/src/types/sentool';
import type { ToastItem } from '../ToastStack';
import { formatBytes } from '../format';

interface MediaIntelligenceViewProps {
  onNotify: (title: string, tone?: ToastItem['tone'], detail?: string) => void;
  onNavigate: (section: NavSection) => void;
  onDataChanged: () => void;
}

type MediaTab = 'frames' | 'ocr' | 'audio' | 'metadata';

function formatMs(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const min = Math.floor(safe / 60000);
  const sec = Math.floor((safe % 60000) / 1000);
  const rem = Math.floor((safe % 1000) / 10);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(rem).padStart(2, '0')}`;
}

export function MediaIntelligenceView({ onNotify, onNavigate, onDataChanged }: MediaIntelligenceViewProps) {
  const [videos, setVideos] = useState<MediaVideoRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<MediaTab>('frames');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);

  // Player state
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);

  // Frame extraction & diff state
  const [rangeStartSec, setRangeStartSec] = useState('0');
  const [rangeEndSec, setRangeEndSec] = useState('10');
  const [rangeFps, setRangeFps] = useState('1');
  const [diffFrameA, setDiffFrameA] = useState<string>('');
  const [diffFrameB, setDiffFrameB] = useState<string>('');
  const [diffResult, setDiffResult] = useState<{ dataUrl: string; meanDifference: number; changedPixelPct: number } | null>(
    null
  );

  // Video OCR state
  const [ocrLang, setOcrLang] = useState<'eng' | 'hin' | 'eng+hin'>('eng');
  const [mergedOcr, setMergedOcr] = useState<MergedVideoOcrSegment[]>([]);
  const [transcriptQuery, setTranscriptQuery] = useState('');

  // Local-first Audio & Whisper state
  const [whisper, setWhisper] = useState<WhisperServiceStatus | null>(null);
  const [whisperUrlInput, setWhisperUrlInput] = useState('http://127.0.0.1:8000');
  const [whisperModelInput, setWhisperModelInput] = useState('base');
  const [whisperKindInput, setWhisperKindInput] = useState('auto');
  const [allowCloudAudio, setAllowCloudAudio] = useState(false);
  const [whisperApiKeyInput, setWhisperApiKeyInput] = useState('');
  const [transcribeLang, setTranscribeLang] = useState<'auto' | 'en' | 'hi'>('auto');
  const [consentRemoteAudio, setConsentRemoteAudio] = useState(false);
  const [activeJob, setActiveJob] = useState<TranscriptionProgressJob | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState(false);

  const selectedVideo = useMemo(
    () => videos.find((v) => v.id === selectedId) ?? null,
    [videos, selectedId]
  );

  const loadAll = useCallback(async () => {
    try {
      const [vRes, wRes] = await Promise.all([mediaOsintApi.listVideos(), mediaOsintApi.whisperStatus()]);
      setVideos(vRes.videos);
      setWhisper(wRes.whisper);
      setWhisperUrlInput(wRes.whisper.configuredUrl);
      setWhisperModelInput(wRes.whisper.model);
      setWhisperKindInput(wRes.whisper.serverKind);
      setAllowCloudAudio(wRes.whisper.allowCloudWhisper);
      if (vRes.videos.length > 0) {
        setSelectedId((prev) => (prev && vRes.videos.some((x) => x.id === prev) ? prev : vRes.videos[0].id));
      }
    } catch (err) {
      onNotify('Media load error', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Update frame diff defaults and auto-compute existing merged OCR from frames when switching videos
  useEffect(() => {
    setDiffResult(null);
    if (!selectedVideo) {
      setMergedOcr([]);
      setDiffFrameA('');
      setDiffFrameB('');
      return;
    }
    setRangeEndSec(String(Math.min(Math.ceil(selectedVideo.durationSec || 10), 15)));
    if (selectedVideo.frames.length >= 2) {
      setDiffFrameA(selectedVideo.frames[0].id);
      setDiffFrameB(selectedVideo.frames[1].id);
    }
    // Derive preview list of frames with existing OCR
    const existingOcr: MergedVideoOcrSegment[] = selectedVideo.frames
      .filter((f) => f.ocr && f.ocr.fullText.trim())
      .map((f, i) => ({
        id: `seg-${i}`,
        startMs: f.timestampMs,
        endMs: f.timestampMs,
        text: f.ocr!.fullText.trim(),
        frameIds: [f.id],
        meanConfidence: f.ocr!.meanConfidence,
        uncertain: f.ocr!.meanConfidence < 60,
        repeatCount: 1,
      }));
    setMergedOcr(existingOcr);
  }, [selectedVideo?.id]);

  // Poll active transcription job
  useEffect(() => {
    if (!activeJob || activeJob.status === 'completed' || activeJob.status === 'failed') return;
    const timer = window.setInterval(async () => {
      try {
        const res = await mediaOsintApi.transcriptionProgress(activeJob.taskId);
        setActiveJob(res.job);
        if (res.job.status === 'completed') {
          onNotify('Audio transcription finished', 'success', 'Timestamped transcript saved locally.');
          await loadAll();
          onDataChanged();
        } else if (res.job.status === 'failed') {
          onNotify('Transcription failed', 'error', res.job.error || undefined);
        }
      } catch {
        // stop polling on transient error
      }
    }, 800);
    return () => window.clearInterval(timer);
  }, [activeJob, loadAll, onDataChanged, onNotify]);

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    try {
      const file = fileList[0];
      const res = await mediaOsintApi.uploadVideoFile(file);
      setVideos((prev) => [res.video, ...prev]);
      setSelectedId(res.video.id);
      onNotify('Video ingested locally', 'success', `${res.video.fileName} (${res.video.width}×${res.video.height})`);
      onDataChanged();
    } catch (err) {
      onNotify('Video upload failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setUploading(false);
    }
  };

  const seekToMs = (ms: number) => {
    const el = videoRef.current;
    if (!el) return;
    const sec = Math.max(0, ms / 1000);
    el.currentTime = sec;
    setCurrentTimeSec(sec);
  };

  const stepFrame = (dir: -1 | 1) => {
    const el = videoRef.current;
    if (!el || !selectedVideo) return;
    const fps = selectedVideo.fps > 1 ? selectedVideo.fps : 25;
    const next = Math.max(0, el.currentTime + dir * (1 / fps));
    el.pause();
    el.currentTime = next;
    setCurrentTimeSec(next);
  };

  const handleExtractFrames = async (mode: 'manual' | 'keyframe' | 'scene' | 'range') => {
    if (!selectedVideo) return;
    setBusyMsg(`Extracting frames (${mode}) via FFmpeg...`);
    try {
      const payload =
        mode === 'manual'
          ? { mode, timestampMs: Math.round(currentTimeSec * 1000) }
          : mode === 'range'
            ? {
                mode,
                startMs: Math.max(0, Math.round(Number(rangeStartSec) * 1000)),
                endMs: Math.max(500, Math.round(Number(rangeEndSec) * 1000)),
                fps: Math.max(0.2, Math.min(4, Number(rangeFps) || 1)),
                maxFrames: 16,
              }
            : { mode, maxFrames: 10 };

      const res = await mediaOsintApi.extractFrames(selectedVideo.id, payload);
      setVideos((prev) => prev.map((v) => (v.id === selectedVideo.id ? { ...v, frames: res.frames } : v)));
      onNotify('Frames extracted', 'success', `${res.extractedCount} new frame(s) decoded cleanly.`);
    } catch (err) {
      onNotify('Frame extraction failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyMsg(null);
    }
  };

  const handleRunVideoOcr = async (frameIds?: string[]) => {
    if (!selectedVideo) return;
    setBusyMsg(`Running local Tesseract OCR (${ocrLang}) across frames...`);
    try {
      const res = await mediaOsintApi.ocrFrames(selectedVideo.id, {
        language: ocrLang,
        frameIds,
      });
      setMergedOcr(res.mergedSegments);
      setVideos((prev) => prev.map((v) => (v.id === selectedVideo.id ? { ...v, frames: res.frames } : v)));
      setActiveTab('ocr');
      onNotify(
        'Video OCR completed',
        'success',
        `${res.scannedFrames} frame(s) -> ${res.mergedSegments.length} deduplicated caption(s).`
      );
      onDataChanged();
    } catch (err) {
      onNotify('Video OCR error', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyMsg(null);
    }
  };

  const handleDetectFrameSymbols = async (frame: MediaFrameRecord) => {
    if (!selectedVideo) return;
    setBusyMsg('Scanning frame for QR codes, barcodes & marks...');
    try {
      const res = await mediaOsintApi.frameSymbols(frame.id);
      setVideos((prev) =>
        prev.map((v) =>
          v.id === selectedVideo.id
            ? { ...v, frames: v.frames.map((f) => (f.id === frame.id ? { ...f, symbols: res.symbols } : f)) }
            : v
        )
      );
      onNotify('Frame symbols analyzed', 'success', `${res.symbols.length} item(s) found.`);
    } catch (err) {
      onNotify('Symbol detection failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyMsg(null);
    }
  };

  const handlePromoteFrame = async (frameId: string) => {
    if (!selectedVideo) return;
    try {
      const res = await mediaOsintApi.promoteFrameToVisual(frameId);
      setVideos((prev) =>
        prev.map((v) =>
          v.id === selectedVideo.id
            ? { ...v, frames: v.frames.map((f) => (f.id === frameId ? { ...f, promotedVisualId: res.visualImageId } : f)) }
            : v
        )
      );
      onNotify('Sent to Visual Intelligence', 'success', 'Frame ready for ELA, region analysis & metadata inspection.');
      onDataChanged();
    } catch (err) {
      onNotify('Could not promote frame', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleCompareFrames = async () => {
    if (!selectedVideo || !diffFrameA || !diffFrameB || diffFrameA === diffFrameB) return;
    setBusyMsg('Computing pixel-level difference map...');
    try {
      const res = await mediaOsintApi.frameDiff(selectedVideo.id, diffFrameA, diffFrameB);
      setDiffResult(res);
    } catch (err) {
      onNotify('Frame comparison failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyMsg(null);
    }
  };

  const handleRefreshAudio = async () => {
    if (!selectedVideo) return;
    setBusyMsg('Extracting WAV audio waveform & embedded subtitles...');
    try {
      const res = await mediaOsintApi.analyzeAudio(selectedVideo.id);
      setVideos((prev) =>
        prev.map((v) => (v.id === selectedVideo.id ? { ...v, waveform: res.waveform, subtitles: res.subtitles } : v))
      );
      onNotify('Audio & subtitles extracted', 'success', `${res.subtitles.length} subtitle cue(s) found.`);
    } catch (err) {
      onNotify('Audio analysis error', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyMsg(null);
    }
  };

  const handleSaveWhisperConfig = async (testAfter = false) => {
    setBusyMsg(testAfter ? 'Testing local Whisper endpoint...' : 'Saving transcription configuration...');
    try {
      const res = await mediaOsintApi.saveWhisperConfig({
        configuredUrl: whisperUrlInput,
        model: whisperModelInput,
        serverKind: whisperKindInput,
        allowCloudWhisper: allowCloudAudio,
        apiKey: whisperApiKeyInput || undefined,
      });
      setWhisper(res.whisper);
      setWhisperApiKeyInput('');
      if (testAfter) {
        const tested = await mediaOsintApi.testWhisper();
        setWhisper(tested.whisper);
        onNotify(
          tested.whisper.available ? 'Whisper server reachable' : 'Whisper server offline',
          tested.whisper.available ? 'success' : 'warning',
          tested.whisper.available ? `${tested.whisper.detectedBackend} (${tested.whisper.latencyMs}ms)` : tested.whisper.error || undefined
        );
      } else {
        onNotify('Whisper config saved', 'success');
      }
    } catch (err) {
      onNotify('Config error', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyMsg(null);
    }
  };

  const handleStartTranscription = async () => {
    if (!selectedVideo) return;
    try {
      const res = await mediaOsintApi.startTranscription(selectedVideo.id, {
        language: transcribeLang,
        consentRemoteUpload: consentRemoteAudio,
      });
      setActiveJob(res.job);
      onNotify('Transcription started', 'info', `Job ${res.job.taskId} (${transcribeLang})`);
    } catch (err) {
      onNotify('Transcription blocked or unavailable', 'warning', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDeleteVideo = async (id: string) => {
    try {
      await mediaOsintApi.deleteVideo(id);
      setVideos((prev) => prev.filter((v) => v.id !== id));
      if (selectedId === id) setSelectedId(null);
      onNotify('Video removed from local workspace', 'info');
      onDataChanged();
    } catch (err) {
      onNotify('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const filteredSubtitles = useMemo(() => {
    if (!selectedVideo) return [];
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return selectedVideo.subtitles;
    return selectedVideo.subtitles.filter((s) => s.text.toLowerCase().includes(q));
  }, [selectedVideo, transcriptQuery]);

  const filteredTranscript = useMemo(() => {
    if (!selectedVideo?.transcript) return [];
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return selectedVideo.transcript.segments;
    return selectedVideo.transcript.segments.filter((s) => s.text.toLowerCase().includes(q));
  }, [selectedVideo, transcriptQuery]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            Media & Video Intelligence
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Offline FFmpeg frame forensics, multi-frame OCR, embedded subtitle extraction, and local Whisper audio processing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,.mp4,.mkv,.webm,.mov,.avi"
            className="hidden"
            onChange={(e) => {
              void handleUploadFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Upload className="w-4 h-4" />
            <span>{uploading ? 'Ingesting…' : 'Upload Video'}</span>
          </button>
        </div>
      </div>

      {busyMsg ? (
        <div className="rounded-lg border border-[#38BDF8]/40 bg-[#FFFFFF] dark:bg-[#121212] px-4 py-2.5 flex items-center gap-2.5 text-xs text-[#18181B] dark:text-[#F5F5F5]">
          <RefreshCw className="w-3.5 h-3.5 text-[#38BDF8] animate-spin shrink-0" />
          <span>{busyMsg}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-12 text-center text-sm text-[#71717A] dark:text-[#929292]">
          Loading local FFmpeg media workspace…
        </div>
      ) : videos.length === 0 ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void handleUploadFiles(e.dataTransfer.files);
          }}
          className="rounded-xl border border-dashed border-[#D4D4D8] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] p-12 text-center space-y-4"
        >
          <Film className="w-10 h-10 text-[#38BDF8] mx-auto" />
          <div>
            <p className="text-base font-medium text-[#18181B] dark:text-[#F5F5F5]">
              Drop a video file here or click Upload Video
            </p>
            <p className="text-xs text-[#71717A] dark:text-[#929292] mt-1">
              Supports MP4, MKV, WebM, MOV, AVI locally via FFmpeg & FFprobe · Max 100 MB per clip · Zero external auto-upload
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs font-medium text-[#18181B] dark:text-[#F5F5F5] hover:border-[#38BDF8] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Select Video File</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left column: Video library & player */}
          <div className="xl:col-span-5 space-y-4">
            {/* Uploaded videos selector */}
            <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#E4E4E7] dark:border-[#202020]">
                <span className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">
                  Local Media Library ({videos.length})
                </span>
              </div>
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020] max-h-48 overflow-y-auto">
                {videos.map((v) => {
                  const active = v.id === selectedVideo?.id;
                  return (
                    <div
                      key={v.id}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                        active ? 'bg-[#F4F4F5] dark:bg-[#171717]' : 'hover:bg-[#F4F4F5]/60 dark:hover:bg-[#171717]/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(v.id)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <p className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">{v.fileName}</p>
                        <p className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#929292] mt-0.5 truncate">
                          {v.width}×{v.height} · {v.durationSec.toFixed(1)}s · {v.codecSummary} · {formatBytes(v.sizeBytes)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteVideo(v.id)}
                        className="p-1.5 text-[#71717A] dark:text-[#929292] hover:text-[#EF4444] cursor-pointer shrink-0"
                        aria-label={`Delete ${v.fileName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Video Player + Frame Step Controls */}
            {selectedVideo ? (
              <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-3.5 space-y-3">
                <div className="rounded-md overflow-hidden bg-[#080808] border border-[#202020]">
                  <video
                    ref={videoRef}
                    key={selectedVideo.id}
                    src={`/api/media/videos/${encodeURIComponent(selectedVideo.id)}/stream`}
                    controls
                    onTimeUpdate={(e) => setCurrentTimeSec(e.currentTarget.currentTime)}
                    className="w-full max-h-64 object-contain"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepFrame(-1)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-[#18181B] dark:text-[#F5F5F5] hover:border-[#38BDF8] cursor-pointer whitespace-nowrap"
                    >
                      <SkipBack className="w-3.5 h-3.5" />
                      <span>-1 Frame</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => stepFrame(1)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-[#18181B] dark:text-[#F5F5F5] hover:border-[#38BDF8] cursor-pointer whitespace-nowrap"
                    >
                      <span>+1 Frame</span>
                      <SkipForward className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExtractFrames('manual')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#38BDF8] text-[#080808] font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Capture Frame</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2 font-mono tabular-nums text-[11px] text-[#71717A] dark:text-[#929292]">
                    <span>{formatMs(currentTimeSec * 1000)}</span>
                    <select
                      aria-label="Playback speed"
                      value={playbackRate}
                      onChange={(e) => {
                        const r = Number(e.target.value);
                        setPlaybackRate(r);
                        if (videoRef.current) videoRef.current.playbackRate = r;
                      }}
                      className="px-1.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#171717] text-[#18181B] dark:text-[#F5F5F5]"
                    >
                      <option value={0.5}>0.5x</option>
                      <option value={1}>1.0x</option>
                      <option value={1.5}>1.5x</option>
                      <option value={2}>2.0x</option>
                    </select>
                  </div>
                </div>
              </section>
            ) : null}
          </div>

          {/* Right column: Workspace Tabs */}
          {selectedVideo ? (
            <div className="xl:col-span-7 space-y-4">
              {/* Tab Strip */}
              <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#E4E4E7]/60 dark:bg-[#121212] border border-[#E4E4E7] dark:border-[#202020]">
                {(
                  [
                    { id: 'frames', label: `Frames (${selectedVideo.frames.length})`, icon: Camera },
                    { id: 'ocr', label: 'Video OCR', icon: ScanText },
                    { id: 'audio', label: 'Audio & Subtitles', icon: AudioLines },
                    { id: 'metadata', label: 'Metadata & Integrity', icon: FileText },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#FFFFFF] dark:bg-[#202020] text-[#18181B] dark:text-[#F5F5F5]'
                          : 'text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#38BDF8]' : ''}`} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: FRAMES, SCENE CUTS & DIFF */}
              {activeTab === 'frames' ? (
                <div className="space-y-4">
                  <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">
                        FFmpeg Frame & Scene Extraction
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleExtractFrames('keyframe')}
                          className="px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs font-medium hover:border-[#38BDF8] cursor-pointer whitespace-nowrap"
                        >
                          Extract Keyframes
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExtractFrames('scene')}
                          className="px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs font-medium hover:border-[#38BDF8] cursor-pointer whitespace-nowrap"
                        >
                          Detect Scene Cuts
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-[#E4E4E7] dark:border-[#202020] text-xs">
                      <label className="space-y-1">
                        <span className="block text-[11px] text-[#71717A] dark:text-[#929292]">Start (sec)</span>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={rangeStartSec}
                          onChange={(e) => setRangeStartSec(e.target.value)}
                          className="w-20 px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] font-mono tabular-nums"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[11px] text-[#71717A] dark:text-[#929292]">End (sec)</span>
                        <input
                          type="number"
                          min="0.5"
                          step="0.5"
                          value={rangeEndSec}
                          onChange={(e) => setRangeEndSec(e.target.value)}
                          className="w-20 px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] font-mono tabular-nums"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[11px] text-[#71717A] dark:text-[#929292]">FPS Rate</span>
                        <input
                          type="number"
                          min="0.2"
                          max="4"
                          step="0.5"
                          value={rangeFps}
                          onChange={(e) => setRangeFps(e.target.value)}
                          className="w-20 px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] font-mono tabular-nums"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleExtractFrames('range')}
                        className="px-3 py-1.5 rounded bg-[#38BDF8] text-[#080808] font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap"
                      >
                        Sample Range
                      </button>
                    </div>
                  </section>

                  {/* Extracted Frames Grid */}
                  <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">
                        Extracted Frames ({selectedVideo.frames.length})
                      </span>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="OCR language"
                          value={ocrLang}
                          onChange={(e) => setOcrLang(e.target.value as 'eng' | 'hin' | 'eng+hin')}
                          className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs"
                        >
                          <option value="eng">English (eng)</option>
                          <option value="hin">Hindi (hin)</option>
                          <option value="eng+hin">Multilingual (eng+hin)</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleRunVideoOcr()}
                          disabled={selectedVideo.frames.length === 0}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          <ScanText className="w-3.5 h-3.5" />
                          <span>OCR All Frames</span>
                        </button>
                      </div>
                    </div>

                    {selectedVideo.frames.length === 0 ? (
                      <p className="py-8 text-center text-xs text-[#71717A] dark:text-[#929292]">
                        No frames extracted yet. Use Capture Frame, Keyframes, or Scene Cuts above.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[28rem] overflow-y-auto pr-1">
                        {selectedVideo.frames.map((frame) => (
                          <div
                            key={frame.id}
                            className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/40 dark:bg-[#171717]/60 overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => seekToMs(frame.timestampMs)}
                              className="block w-full bg-[#080808] cursor-pointer"
                              title="Click to jump video to this timestamp"
                            >
                              <img
                                src={resolveApiUrl(`/api/media/frames/${encodeURIComponent(frame.id)}/preview`)}
                                alt={`Frame at ${formatMs(frame.timestampMs)}`}
                                referrerPolicy="no-referrer"
                                className="w-full h-32 object-contain"
                              />
                            </button>
                            <div className="p-2.5 space-y-2 text-xs">
                              <div className="flex items-center justify-between gap-2 font-mono tabular-nums text-[11px] text-[#71717A] dark:text-[#929292]">
                                <span>
                                  {formatMs(frame.timestampMs)} · {frame.mode}
                                </span>
                                <span>{frame.duplicateOfId ? 'Near-duplicate' : `dHash ${frame.dhash.slice(0, 8)}`}</span>
                              </div>
                              {frame.ocr?.fullText.trim() ? (
                                <p className="text-[11px] text-[#18181B] dark:text-[#F5F5F5] line-clamp-2">
                                  {frame.ocr.fullText.trim()}
                                </p>
                              ) : null}
                              {frame.symbols.length > 0 ? (
                                <p className="text-[11px] text-[#38BDF8] truncate">
                                  Symbols: {frame.symbols.map((s) => `${s.name}${s.value ? ` (${s.value})` : ''}`).join(', ')}
                                </p>
                              ) : null}
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                <button
                                  type="button"
                                  onClick={() => void handleRunVideoOcr([frame.id])}
                                  className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-[11px] hover:border-[#38BDF8] cursor-pointer whitespace-nowrap"
                                >
                                  OCR
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDetectFrameSymbols(frame)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-[11px] hover:border-[#38BDF8] cursor-pointer whitespace-nowrap"
                                >
                                  <Shapes className="w-3 h-3" />
                                  <span>Symbols</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handlePromoteFrame(frame.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-[11px] text-[#38BDF8] hover:border-[#38BDF8] cursor-pointer whitespace-nowrap"
                                >
                                  <ScanEye className="w-3 h-3" />
                                  <span>{frame.promotedVisualId ? 'In Visual Intel' : 'Visual Intel'}</span>
                                </button>
                                {frame.promotedVisualId ? (
                                  <button
                                    type="button"
                                    onClick={() => onNavigate('visual')}
                                    className="text-[11px] underline text-[#38BDF8] cursor-pointer ml-auto"
                                  >
                                    Open
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Frame-to-Frame Comparison */}
                  {selectedVideo.frames.length >= 2 ? (
                    <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5] flex items-center gap-1.5">
                          <Diff className="w-3.5 h-3.5 text-[#38BDF8]" />
                          Frame Comparison & Pixel Diff
                        </span>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <select
                            aria-label="Frame A"
                            value={diffFrameA}
                            onChange={(e) => setDiffFrameA(e.target.value)}
                            className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] font-mono text-[11px]"
                          >
                            {selectedVideo.frames.map((f) => (
                              <option key={f.id} value={f.id}>
                                {formatMs(f.timestampMs)} ({f.mode})
                              </option>
                            ))}
                          </select>
                          <span className="text-[#71717A] dark:text-[#929292]">vs</span>
                          <select
                            aria-label="Frame B"
                            value={diffFrameB}
                            onChange={(e) => setDiffFrameB(e.target.value)}
                            className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] font-mono text-[11px]"
                          >
                            {selectedVideo.frames.map((f) => (
                              <option key={f.id} value={f.id}>
                                {formatMs(f.timestampMs)} ({f.mode})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => void handleCompareFrames()}
                            className="px-3 py-1 rounded bg-[#38BDF8] text-[#080808] font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Compare
                          </button>
                        </div>
                      </div>
                      {diffResult ? (
                        <div className="space-y-2 pt-2 border-t border-[#E4E4E7] dark:border-[#202020]">
                          <p className="text-xs font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                            Changed pixels (&gt;12 delta): {diffResult.changedPixelPct}% · Mean delta: {diffResult.meanDifference}
                          </p>
                          <img
                            src={diffResult.dataUrl}
                            alt="Frame pixel difference visualization"
                            className="w-full max-h-56 object-contain rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#080808]"
                          />
                        </div>
                      ) : null}
                    </section>
                  ) : null}
                </div>
              ) : null}

              {/* TAB 2: VIDEO OCR & REPEATED TEXT MERGER */}
              {activeTab === 'ocr' ? (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">
                        Timestamped Video OCR & Caption Merger
                      </h2>
                      <p className="text-xs text-[#71717A] dark:text-[#929292]">
                        Extracts subtitles, signs, slides, UI panels & merges duplicate text across consecutive frames.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {(['srt', 'txt', 'json'] as const).map((fmt) => (
                        <a
                          key={fmt}
                          href={resolveApiUrl(`/api/media/videos/${encodeURIComponent(selectedVideo.id)}/transcript-export?source=ocr&format=${fmt}`)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs hover:border-[#38BDF8]"
                        >
                          <Download className="w-3 h-3" />
                          <span className="uppercase">{fmt}</span>
                        </a>
                      ))}
                    </div>
                  </div>

                  {mergedOcr.length === 0 ? (
                    <div className="py-10 text-center space-y-3">
                      <p className="text-xs text-[#71717A] dark:text-[#929292]">
                        Run OCR across extracted frames to build a deduplicated timestamped transcript.
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleRunVideoOcr()}
                        disabled={selectedVideo.frames.length === 0}
                        className="px-4 py-2 rounded-lg bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Run Batch Video OCR ({ocrLang})
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020] border border-[#E4E4E7] dark:border-[#202020] rounded-lg overflow-hidden">
                      {mergedOcr.map((seg) => (
                        <div key={seg.id} className="p-3 space-y-1.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => seekToMs(seg.startMs)}
                              className="font-mono tabular-nums text-[#38BDF8] hover:underline cursor-pointer"
                            >
                              {formatMs(seg.startMs)} – {formatMs(seg.endMs)}
                            </button>
                            <span className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                              {seg.meanConfidence}% confidence · {seg.repeatCount} frame(s){seg.uncertain ? ' · Uncertain' : ''}
                            </span>
                          </div>
                          <p className="text-sm text-[#18181B] dark:text-[#F5F5F5] whitespace-pre-wrap">{seg.text}</p>
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => onNavigate('search')}
                              className="inline-flex items-center gap-1 text-[11px] text-[#38BDF8] hover:underline cursor-pointer"
                            >
                              <Search className="w-3 h-3" />
                              <span>Research extracted text in Hybrid Search</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              ) : null}

              {/* TAB 3: LOCAL-FIRST AUDIO & SUBTITLE INTELLIGENCE */}
              {activeTab === 'audio' ? (
                <div className="space-y-4">
                  {/* Audio Waveform + Offline Subtitles */}
                  <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">
                          Offline Audio Waveform & Embedded Subtitles
                        </h2>
                        <p className="text-xs text-[#71717A] dark:text-[#929292]">
                          Decoded 100% locally via FFmpeg without external network transmission.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRefreshAudio()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs font-medium hover:border-[#38BDF8] cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Extract Audio & Subtitles</span>
                      </button>
                    </div>

                    {selectedVideo.waveform?.hasAudio ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                          <span>
                            {selectedVideo.waveform.codec?.toUpperCase()} · {selectedVideo.waveform.sampleRate} Hz ·{' '}
                            {selectedVideo.waveform.channels} ch
                          </span>
                          {selectedVideo.waveform.extractedAudioAvailable ? (
                            <a
                              href={resolveApiUrl(`/api/media/videos/${encodeURIComponent(selectedVideo.id)}/audio`)}
                              download={`${selectedVideo.id}.wav`}
                              className="text-[#38BDF8] hover:underline"
                            >
                              Download 16kHz WAV
                            </a>
                          ) : null}
                        </div>

                        {selectedVideo.waveform.extractedAudioAvailable ? (
                          <audio
                            controls
                            src={resolveApiUrl(`/api/media/videos/${encodeURIComponent(selectedVideo.id)}/audio`)}
                            className="w-full h-9"
                          />
                        ) : null}

                        {/* Real RMS Waveform Bars */}
                        {selectedVideo.waveform.peaks.length > 0 ? (
                          <div
                            className="h-20 flex items-end gap-[2px] p-2 rounded border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#080808]"
                            aria-label="Audio amplitude waveform"
                          >
                            {selectedVideo.waveform.peaks.map((pk, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() =>
                                  seekToMs((idx / selectedVideo.waveform!.peaks.length) * (selectedVideo.durationSec * 1000))
                                }
                                style={{ height: `${Math.max(8, pk)}%` }}
                                className="flex-1 bg-[#38BDF8]/75 hover:bg-[#38BDF8] rounded-t-[1px] cursor-pointer transition-opacity"
                                title={`Jump to ${formatMs((idx / selectedVideo.waveform!.peaks.length) * (selectedVideo.durationSec * 1000))}`}
                              />
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-xs text-[#71717A] dark:text-[#929292]">
                        No audio track present in this container.
                      </p>
                    )}

                    {/* Search Transcript / Subtitles */}
                    <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#202020] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-1 min-w-[200px] px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717]">
                          <Search className="w-3.5 h-3.5 text-[#71717A] dark:text-[#929292]" />
                          <input
                            type="text"
                            value={transcriptQuery}
                            onChange={(e) => setTranscriptQuery(e.target.value)}
                            placeholder="Search subtitle or speech transcript..."
                            className="w-full bg-transparent text-xs focus:outline-none"
                          />
                        </div>
                        <div className="flex items-center gap-1.5 text-xs">
                          {(['srt', 'vtt', 'txt', 'json'] as const).map((fmt) => (
                            <a
                              key={fmt}
                              href={resolveApiUrl(`/api/media/videos/${encodeURIComponent(selectedVideo.id)}/transcript-export?format=${fmt}`)}
                              className="px-2 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] uppercase text-[11px]"
                            >
                              {fmt}
                            </a>
                          ))}
                        </div>
                      </div>

                      {selectedVideo.subtitles.length > 0 ? (
                        <div className="space-y-1.5">
                          <p className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5]">
                            Embedded FFmpeg Subtitles ({filteredSubtitles.length})
                          </p>
                          <div className="max-h-40 overflow-y-auto divide-y divide-[#E4E4E7] dark:divide-[#202020] border border-[#E4E4E7] dark:border-[#202020] rounded">
                            {filteredSubtitles.map((cue) => (
                              <div key={cue.id} className="px-3 py-2 text-xs flex items-start gap-3">
                                <button
                                  type="button"
                                  onClick={() => seekToMs(cue.startMs)}
                                  className="font-mono tabular-nums text-[#38BDF8] hover:underline shrink-0 cursor-pointer"
                                >
                                  {formatMs(cue.startMs)}
                                </button>
                                <span className="text-[#18181B] dark:text-[#F5F5F5] flex-1">{cue.text}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-[#71717A] dark:text-[#929292]">
                          No text-based embedded subtitle track found in this video file.
                        </p>
                      )}
                    </div>
                  </section>

                  {/* Local Whisper Speech-to-Text Section */}
                  <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5] flex items-center gap-2">
                          <Server className="w-4 h-4 text-[#38BDF8]" />
                          Local Whisper-Compatible Speech-to-Text
                        </h3>
                        <p className="text-xs text-[#71717A] dark:text-[#929292] mt-0.5">
                          Cloud upload disabled by default · Supports English (en), Hindi (hi), and multilingual models on local loopback servers.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs">
                        {whisper?.available ? (
                          <span className="inline-flex items-center gap-1 text-[#22C55E] font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Available</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#EAB308] font-medium">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Not detected</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Availability Banner */}
                    <div className="p-3 rounded-md border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#171717] text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[#18181B] dark:text-[#F5F5F5]">
                          {whisper?.configuredUrl} · {whisper?.isLoopback ? 'Loopback (Private)' : 'External Endpoint'}
                        </span>
                        <span className="text-[#71717A] dark:text-[#929292]">
                          Backend: {whisper?.detectedBackend || 'Unavailable'}
                          {whisper?.latencyMs !== null && whisper?.latencyMs !== undefined ? ` · ${whisper.latencyMs}ms` : ''}
                        </span>
                      </div>
                      {whisper?.error ? <p className="text-[#EAB308]">{whisper.error}</p> : null}
                      {whisper?.installedModels.length ? (
                        <p className="text-[#71717A] dark:text-[#929292]">
                          Detected models: <span className="font-mono">{whisper.installedModels.slice(0, 6).join(', ')}</span>
                        </p>
                      ) : null}
                    </div>

                    {/* Run Speech-to-Text Controls */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <select
                        aria-label="Transcription language"
                        value={transcribeLang}
                        onChange={(e) => setTranscribeLang(e.target.value as 'auto' | 'en' | 'hi')}
                        className="px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] text-xs"
                      >
                        <option value="auto">Auto-detect language (EN / HI / Multilingual)</option>
                        <option value="en">English (en)</option>
                        <option value="hi">Hindi (hi)</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => void handleStartTranscription()}
                        disabled={!selectedVideo.waveform?.hasAudio || (activeJob?.status === 'running')}
                        className="px-3.5 py-1.5 rounded bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        Transcribe Audio
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowSetupGuide((s) => !s)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs hover:border-[#38BDF8] cursor-pointer whitespace-nowrap"
                      >
                        <Terminal className="w-3.5 h-3.5" />
                        <span>{showSetupGuide ? 'Hide Install Guide' : 'Local Whisper Setup Guide'}</span>
                      </button>
                    </div>

                    {!whisper?.isLoopback ? (
                      <label className="flex items-center gap-2 text-xs text-[#EAB308]">
                        <input
                          type="checkbox"
                          checked={consentRemoteAudio}
                          onChange={(e) => setConsentRemoteAudio(e.target.checked)}
                        />
                        <span>Explicit consent: transmit extracted WAV audio to configured non-loopback endpoint</span>
                      </label>
                    ) : null}

                    {/* Progress bar */}
                    {activeJob ? (
                      <div className="p-3 rounded border border-[#38BDF8]/40 bg-[#F4F4F5]/60 dark:bg-[#171717] space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                          <span>{activeJob.stage}</span>
                          <div className="flex items-center gap-2">
                            <span>
                              {activeJob.progress}% ({activeJob.chunksCompleted}/{activeJob.totalChunks} chunks)
                            </span>
                            {(activeJob.status === 'queued' || activeJob.status === 'running') ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const r = await mediaOsintApi.cancelTranscription(activeJob.taskId);
                                    if (r.job) setActiveJob(r.job);
                                    onNotify('Transcription cancelled', 'warning', activeJob.taskId);
                                  } catch (err) {
                                    onNotify('Cancel failed', 'error', err instanceof Error ? err.message : undefined);
                                  }
                                }}
                                className="px-2 py-0.5 rounded border border-[#EF4444]/60 text-[#EF4444] hover:bg-[#EF4444]/10 font-sans text-[11px] cursor-pointer"
                              >
                                Cancel
                              </button>
                            ) : null}
                          </div>
                        </div>
                        <progress
                          value={activeJob.progress}
                          max={100}
                          className={`w-full h-1.5 rounded overflow-hidden ${
                            activeJob.status === 'failed'
                              ? 'accent-[#EF4444]'
                              : activeJob.status === 'completed'
                                ? 'accent-[#22C55E]'
                                : 'accent-[#38BDF8]'
                          }`}
                        />
                        {activeJob.error ? <p className="text-[#EF4444]">{activeJob.error}</p> : null}
                      </div>
                    ) : null}

                    {/* Configurable Endpoint Form */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[#E4E4E7] dark:border-[#202020] text-xs">
                      <label className="space-y-1">
                        <span className="text-[11px] text-[#71717A] dark:text-[#929292]">Whisper Server URL</span>
                        <input
                          type="text"
                          value={whisperUrlInput}
                          onChange={(e) => setWhisperUrlInput(e.target.value)}
                          placeholder="http://127.0.0.1:8000"
                          className="w-full px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-[#71717A] dark:text-[#929292]">Model ID (EN + HI)</span>
                        <input
                          type="text"
                          value={whisperModelInput}
                          onChange={(e) => setWhisperModelInput(e.target.value)}
                          placeholder="base or Systran/faster-whisper-small"
                          className="w-full px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717] font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-[#71717A] dark:text-[#929292]">Protocol Mode</span>
                        <select
                          value={whisperKindInput}
                          onChange={(e) => setWhisperKindInput(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717]"
                        >
                          <option value="auto">Auto-detect (OpenAI / whisper.cpp)</option>
                          <option value="openai-whisper">OpenAI-compatible (/v1/audio/transcriptions)</option>
                          <option value="whisper-cpp">whisper.cpp server (/inference)</option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-[#71717A] dark:text-[#929292]">
                          Optional Bearer Token ({whisper?.hasApiKey ? 'Encrypted secret saved' : 'None'})
                        </span>
                        <input
                          type="password"
                          value={whisperApiKeyInput}
                          onChange={(e) => setWhisperApiKeyInput(e.target.value)}
                          placeholder="Leave empty for local unauthenticated servers"
                          className="w-full px-2.5 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5] dark:bg-[#171717]"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <label className="flex items-center gap-2 text-[#71717A] dark:text-[#929292]">
                        <input
                          type="checkbox"
                          checked={allowCloudAudio}
                          onChange={(e) => setAllowCloudAudio(e.target.checked)}
                        />
                        <Lock className="w-3.5 h-3.5" />
                        <span>Allow non-loopback Whisper URLs (disabled by default)</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSaveWhisperConfig(false)}
                          className="px-3 py-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] hover:border-[#38BDF8] cursor-pointer"
                        >
                          Save URL
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveWhisperConfig(true)}
                          className="px-3 py-1.5 rounded bg-[#18181B] dark:bg-[#202020] text-[#F5F5F5] border border-[#292929] hover:border-[#38BDF8] cursor-pointer"
                        >
                          Save & Test Connection
                        </button>
                      </div>
                    </div>

                    {/* Local Whisper Setup Guide */}
                    {showSetupGuide && whisper?.setupGuide ? (
                      <div className="p-3.5 rounded-lg border border-[#E4E4E7] dark:border-[#292929] bg-[#F4F4F5]/70 dark:bg-[#0D0D0D] space-y-2.5 text-xs">
                        <p className="font-medium text-[#18181B] dark:text-[#F5F5F5] flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-[#22C55E]" />
                          Installing & Connecting a Local Whisper Service
                        </p>
                        <p className="text-[#71717A] dark:text-[#929292]">{whisper.setupGuide.summary}</p>
                        <div className="space-y-2">
                          {whisper.setupGuide.commands.map((cmd) => (
                            <div key={cmd.title} className="space-y-1">
                              <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">{cmd.title}</p>
                              <pre className="p-2 rounded bg-[#18181B] text-[#F5F5F5] font-mono text-[11px] overflow-x-auto">
                                {cmd.command}
                              </pre>
                            </div>
                          ))}
                        </div>
                        <div className="space-y-1">
                          <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">Recommended Multilingual Models (English + Hindi)</p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {whisper.setupGuide.recommendedModels.map((m) => (
                              <div key={m.name} className="p-2 rounded border border-[#E4E4E7] dark:border-[#202020]">
                                <p className="font-mono font-medium">{m.name}</p>
                                <p className="text-[11px] text-[#71717A] dark:text-[#929292]">{m.languages}</p>
                                <p className="text-[11px] text-[#71717A] dark:text-[#929292]">{m.ramNote}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {/* Saved Speech Transcript Display */}
                    {selectedVideo.transcript ? (
                      <div className="space-y-2 pt-2 border-t border-[#E4E4E7] dark:border-[#202020]">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#18181B] dark:text-[#F5F5F5]">
                            Speech Transcript ({filteredTranscript.length} segments · {selectedVideo.transcript.language})
                          </span>
                          <span className="font-mono text-[11px] text-[#71717A] dark:text-[#929292]">
                            {selectedVideo.transcript.engine} ({selectedVideo.transcript.model})
                          </span>
                        </div>
                        <div className="max-h-48 overflow-y-auto divide-y divide-[#E4E4E7] dark:divide-[#202020] border border-[#E4E4E7] dark:border-[#202020] rounded">
                          {filteredTranscript.map((seg) => (
                            <div key={seg.id} className="px-3 py-2 text-xs flex items-start gap-3">
                              <button
                                type="button"
                                onClick={() => seekToMs(seg.startMs)}
                                className="font-mono tabular-nums text-[#38BDF8] hover:underline shrink-0 cursor-pointer"
                              >
                                {formatMs(seg.startMs)}
                              </button>
                              <span className="flex-1 text-[#18181B] dark:text-[#F5F5F5]">{seg.text}</span>
                              {seg.confidence !== null ? (
                                <span className="font-mono tabular-nums text-[11px] text-[#71717A] dark:text-[#929292]">
                                  {seg.confidence}%
                                </span>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </section>
                </div>
              ) : null}

              {/* TAB 4: VIDEO METADATA & INTEGRITY */}
              {activeTab === 'metadata' ? (
                <section className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-4 space-y-4 text-xs">
                  <div>
                    <h2 className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">
                      FFprobe Stream Metadata & Cryptographic Hashes
                    </h2>
                    <p className="text-[#71717A] dark:text-[#929292] mt-0.5">
                      Extracted strictly from binary headers without inventing missing fields.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
                    <div className="p-2.5 rounded border border-[#E4E4E7] dark:border-[#202020]">
                      <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Duration</p>
                      <p className="text-sm font-semibold mt-0.5">{selectedVideo.durationSec.toFixed(2)}s</p>
                    </div>
                    <div className="p-2.5 rounded border border-[#E4E4E7] dark:border-[#202020]">
                      <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Resolution</p>
                      <p className="text-sm font-semibold mt-0.5">{selectedVideo.width}×{selectedVideo.height}</p>
                    </div>
                    <div className="p-2.5 rounded border border-[#E4E4E7] dark:border-[#202020]">
                      <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Frame Rate</p>
                      <p className="text-sm font-semibold mt-0.5">{selectedVideo.fps} fps</p>
                    </div>
                    <div className="p-2.5 rounded border border-[#E4E4E7] dark:border-[#202020]">
                      <p className="text-[11px] text-[#71717A] dark:text-[#929292]">Container</p>
                      <p className="text-sm font-semibold mt-0.5 truncate">{selectedVideo.metadata?.containerFormat || selectedVideo.extension}</p>
                    </div>
                  </div>

                  <div className="space-y-1.5 font-mono text-[11px]">
                    <p><span className="text-[#71717A] dark:text-[#929292]">SHA-256: </span>{selectedVideo.sha256}</p>
                    <p className="break-all"><span className="text-[#71717A] dark:text-[#929292]">SHA-512: </span>{selectedVideo.sha512}</p>
                    <p>
                      <span className="text-[#71717A] dark:text-[#929292]">Overall Bitrate: </span>
                      {selectedVideo.metadata?.overallBitRate ? `${Math.round(selectedVideo.metadata.overallBitRate / 1000)} kbps` : 'Unavailable in container'}
                    </p>
                    <p>
                      <span className="text-[#71717A] dark:text-[#929292]">Creation Time / Encoder: </span>
                      {selectedVideo.metadata?.creationTime || 'None'} · {selectedVideo.metadata?.encoder || 'Unspecified'}
                    </p>
                  </div>

                  {selectedVideo.integrity ? (
                    <div className="p-3 rounded border border-[#E4E4E7] dark:border-[#202020] space-y-1">
                      <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">
                        Container Integrity: {selectedVideo.integrity.ok ? 'Valid Streams Detected' : 'Warnings Found'}
                      </p>
                      {selectedVideo.integrity.notes.map((n, idx) => (
                        <p key={idx} className="text-[#71717A] dark:text-[#929292]">{n}</p>
                      ))}
                      {selectedVideo.integrity.ffprobeErrors.map((e, idx) => (
                        <p key={idx} className="text-[#EF4444] font-mono">{e}</p>
                      ))}
                    </div>
                  ) : null}

                  {selectedVideo.metadata ? (
                    <div className="space-y-2">
                      <p className="font-medium text-[#18181B] dark:text-[#F5F5F5]">
                        Streams ({selectedVideo.metadata.videoStreams.length} Video · {selectedVideo.metadata.audioStreams.length} Audio · {selectedVideo.metadata.subtitleStreams.length} Subtitle)
                      </p>
                      <div className="grid grid-cols-1 gap-2">
                        {selectedVideo.metadata.videoStreams.map((vs) => (
                          <div key={`v-${vs.index}`} className="p-2.5 rounded border border-[#E4E4E7] dark:border-[#202020] font-mono text-[11px]">
                            Video #{vs.index}: {vs.codecName.toUpperCase()} ({vs.width}×{vs.height} @ {vs.fps} fps) · Pixel format: {vs.pixFmt || 'n/a'}
                          </div>
                        ))}
                        {selectedVideo.metadata.audioStreams.map((as) => (
                          <div key={`a-${as.index}`} className="p-2.5 rounded border border-[#E4E4E7] dark:border-[#202020] font-mono text-[11px]">
                            Audio #{as.index}: {as.codecName.toUpperCase()} · {as.sampleRate || '?'} Hz · {as.channels || '?'} ch {as.language ? `(${as.language})` : ''}
                          </div>
                        ))}
                        {selectedVideo.metadata.subtitleStreams.map((ss) => (
                          <div key={`s-${ss.index}`} className="p-2.5 rounded border border-[#E4E4E7] dark:border-[#202020] font-mono text-[11px]">
                            Subtitle #{ss.index}: {ss.codecName.toUpperCase()} · {ss.language || 'und'} {ss.title ? `(${ss.title})` : ''}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
