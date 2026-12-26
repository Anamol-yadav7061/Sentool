import { useEffect, useRef, useState } from 'react';
import { Upload, Trash2, Image as ImageIcon } from 'lucide-react';
import type {
  DetectedSymbol,
  EnhancementOptions,
  EnhancementPreset,
  OcrComparisonEntry,
  OcrWord,
  PixelRegion,
  VisualImageRecord,
  VisualTab,
} from '@/src/types/visual';
import { visualApi } from '@/src/services/visualApi';
import { ImageCanvas } from './visual/ImageCanvas';
import { OverviewTab } from './visual/OverviewTab';
import { OcrTab } from './visual/OcrTab';
import { SymbolsTab } from './visual/SymbolsTab';
import { MetadataTab } from './visual/MetadataTab';
import { ForensicsTab } from './visual/ForensicsTab';
import { ReverseSearchTab } from './visual/ReverseSearchTab';
import { RegionTab } from './visual/RegionTab';
import { VisualReportsTab } from './visual/VisualReportsTab';

interface VisualIntelligenceViewProps {
  initialTab?: VisualTab;
  onNotify: (title: string, tone: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
  onDataChanged: () => void;
}

const TABS: { id: VisualTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'ocr', label: 'OCR' },
  { id: 'symbols', label: 'Symbols' },
  { id: 'metadata', label: 'Metadata' },
  { id: 'forensics', label: 'Image Forensics' },
  { id: 'reverse-search', label: 'Reverse Search' },
  { id: 'region', label: 'Region Analysis' },
  { id: 'reports', label: 'Reports' },
];

export function VisualIntelligenceView({
  initialTab = 'overview',
  onNotify,
  onDataChanged,
}: VisualIntelligenceViewProps) {
  const [tab, setTab] = useState<VisualTab>(initialTab);
  const [images, setImages] = useState<VisualImageRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [installedLanguages, setInstalledLanguages] = useState<string[]>(['eng', 'hin']);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const [enhancedDataUrl, setEnhancedDataUrl] = useState<string | null>(null);
  const [selectedRegion, setSelectedRegion] = useState<PixelRegion | null>(null);
  const [highlightedWordId, setHighlightedWordId] = useState<string | null>(null);
  const [highlightedSymbolId, setHighlightedSymbolId] = useState<string | null>(null);

  const [ocrRunning, setOcrRunning] = useState(false);
  const [ocrComparing, setOcrComparing] = useState(false);
  const [comparisons, setComparisons] = useState<OcrComparisonEntry[]>([]);
  const [symbolsRunning, setSymbolsRunning] = useState(false);
  const [revealedGps, setRevealedGps] = useState<{
    latitude: number | null;
    longitude: number | null;
    altitude: number | null;
  } | null>(null);
  const [history, setHistory] = useState<{
    analyses: Array<{ id: string; analysis_type: string; variant: string; summary: string; created_at: string }>;
    regions: Array<{ id: string; x: number; y: number; width: number; height: number; label: string; createdAt: string }>;
  }>({ analyses: [], regions: [] });

  const [searchSeed, setSearchSeed] = useState<{ query: string; mode: string }>({ query: '', mode: 'exact' });

  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedImage = images.find((i) => i.id === selectedId) ?? images[0] ?? null;

  const loadWorkspace = async () => {
    setLoading(true);
    try {
      const [statusRes, listRes] = await Promise.all([visualApi.status(), visualApi.listImages()]);
      setInstalledLanguages(statusRes.installedLanguages);
      setImages(listRes.images);
      if (listRes.images.length > 0 && !selectedId) {
        setSelectedId(listRes.images[0].id);
      }
    } catch (err) {
      onNotify('Failed to load Visual Intelligence', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setEnhancedDataUrl(null);
    setSelectedRegion(null);
    setHighlightedWordId(null);
    setHighlightedSymbolId(null);
    setComparisons([]);
    setRevealedGps(null);
    if (selectedImage) {
      visualApi
        .history(selectedImage.id)
        .then(setHistory)
        .catch(() => setHistory({ analyses: [], regions: [] }));
    }
  }, [selectedImage?.id]);

  const readFileAsBase64 = (file: File): Promise<{ name: string; mimeType: string; contentBase64: string }> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const b64 = res.includes(',') ? res.split(',')[1] : res;
        resolve({ name: file.name, mimeType: file.type || 'application/octet-stream', contentBase64: b64 });
      };
      reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
      reader.readAsDataURL(file);
    });

  const handleFilesUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const filesArr = Array.from(fileList).slice(0, 10);
    setUploading(true);
    try {
      const encoded = await Promise.all(filesArr.map(readFileAsBase64));
      const res = await visualApi.uploadImages(encoded);
      setImages((prev) => [...res.images, ...prev]);
      if (res.images[0]) setSelectedId(res.images[0].id);
      onDataChanged();
      onNotify(
        `Ingested ${res.images.length} image(s)`,
        'success',
        'Normalized preview, metadata, and perceptual hashes computed locally.'
      );
    } catch (err) {
      onNotify('Upload failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) imageFiles.push(file);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        const dt = new DataTransfer();
        imageFiles.forEach((f) => dt.items.add(f));
        void handleFilesUpload(dt.files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDeleteImage = async (id: string) => {
    try {
      await visualApi.deleteImage(id);
      const remaining = images.filter((i) => i.id !== id);
      setImages(remaining);
      if (selectedId === id) {
        setSelectedId(remaining[0]?.id ?? null);
      }
      onDataChanged();
      onNotify('Image removed', 'warning');
    } catch (err) {
      onNotify('Delete failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handlePreviewEnhance = async (preset: EnhancementPreset, options: Partial<EnhancementOptions>) => {
    if (!selectedImage) return;
    try {
      const res = await visualApi.enhancePreview(selectedImage.id, preset, options);
      setEnhancedDataUrl(res.dataUrl);
    } catch (err) {
      onNotify('Enhancement preview failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleRunOcr = async (params: {
    language: string;
    psm: number;
    preset: EnhancementPreset;
    options: Partial<EnhancementOptions>;
    useRegion: boolean;
  }) => {
    if (!selectedImage) return;
    setOcrRunning(true);
    try {
      const res = await visualApi.runOcr(selectedImage.id, {
        language: params.language,
        psm: params.psm,
        preset: params.preset,
        options: params.options,
        region: params.useRegion && selectedRegion ? selectedRegion : undefined,
      });
      setEnhancedDataUrl(res.enhancedDataUrl);
      setImages((prev) =>
        prev.map((img) => (img.id === selectedImage.id ? { ...img, lastOcr: res.ocr } : img))
      );
      const h = await visualApi.history(selectedImage.id);
      setHistory(h);
      onDataChanged();
      onNotify(
        'OCR complete',
        'success',
        `${res.ocr.wordCount} words extracted (${res.ocr.meanConfidence}% confidence).`
      );
    } catch (err) {
      onNotify('OCR failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setOcrRunning(false);
    }
  };

  const handleCompareVariants = async (language: string, psm: number) => {
    if (!selectedImage) return;
    setOcrComparing(true);
    try {
      const res = await visualApi.compareOcr(selectedImage.id, language, psm);
      setComparisons(res.comparisons);
      const h = await visualApi.history(selectedImage.id);
      setHistory(h);
      onNotify('Preset comparison complete', 'success', 'Compared 4 preprocessing variants.');
    } catch (err) {
      onNotify('Comparison failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setOcrComparing(false);
    }
  };

  const handleDetectSymbols = async () => {
    if (!selectedImage) return;
    setSymbolsRunning(true);
    try {
      const res = await visualApi.detectSymbols(selectedImage.id);
      setImages((prev) =>
        prev.map((img) => (img.id === selectedImage.id ? { ...img, lastSymbols: res.symbols } : img))
      );
      const h = await visualApi.history(selectedImage.id);
      setHistory(h);
      onNotify('Symbol scan complete', 'success', `Found ${res.symbols.length} symbols or codes.`);
    } catch (err) {
      onNotify('Symbol scan failed', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSymbolsRunning(false);
    }
  };

  const handleRevealGps = async () => {
    if (!selectedImage) return;
    try {
      const res = await visualApi.revealGps(selectedImage.id);
      setRevealedGps(res.gps);
      onNotify('GPS coordinates revealed', 'warning');
    } catch (err) {
      onNotify('Could not reveal GPS', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleSearchTextOnline = (query: string, mode = 'exact') => {
    setSearchSeed({ query, mode });
    setTab('reverse-search');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            SENTOOL Visual Intelligence Engine
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Offline-first English &amp; Hindi OCR, low-visibility discovery, QR/barcode &amp; symbol recognition, EXIF forensics, and search intelligence.
          </p>
        </div>

        <div className="shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.bmp,.tif,.tiff,.webp,.png,.jpg,.jpeg"
            className="hidden"
            onChange={(e) => void handleFilesUpload(e.target.files)}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold hover:bg-[#38BDF8]/90 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            {uploading ? 'Processing…' : 'Upload Images'}
          </button>
        </div>
      </div>

      {/* Drag and drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          void handleFilesUpload(e.dataTransfer.files);
        }}
        className={`rounded-lg border border-dashed px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3 transition-colors ${
          dragActive
            ? 'border-[#38BDF8] bg-[#38BDF8]/10 text-[#18181B] dark:text-[#F5F5F5]'
            : 'border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-[#71717A] dark:text-[#929292]'
        }`}
      >
        <span>
          Drag &amp; drop, upload, or paste (Ctrl+V) images here (JPG, JPEG, PNG, WEBP, BMP, TIFF, GIF, SVG)
        </span>
        <span className="font-mono">
          OCR languages ready: {installedLanguages.join(', ') || 'eng'}
        </span>
      </div>

      {/* Uploaded images strip */}
      {images.length > 0 ? (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {images.map((img) => {
            const active = selectedImage?.id === img.id;
            return (
              <div
                key={img.id}
                className={`group flex items-center gap-2.5 px-2.5 py-2 rounded-lg border shrink-0 transition-colors ${
                  active
                    ? 'border-[#38BDF8] bg-[#38BDF8]/10'
                    : 'border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedId(img.id)}
                  className="flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <img
                    src={img.previewUrl}
                    alt={img.fileName}
                    className="w-9 h-9 object-cover rounded border border-[#E4E4E7] dark:border-[#292929] bg-[#080808]"
                  />
                  <div className="max-w-[150px]">
                    <p className="text-xs font-medium text-[#18181B] dark:text-[#F5F5F5] truncate">
                      {img.fileName}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#929292]">
                      {img.width}×{img.height}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteImage(img.id)}
                  className="p-1 text-[#71717A] dark:text-[#929292] hover:text-[#EF4444] cursor-pointer"
                  aria-label={`Delete ${img.fileName}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Main empty state or active workspace */}
      {loading && images.length === 0 ? (
        <div className="h-64 rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] animate-pulse" />
      ) : !selectedImage ? (
        <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] p-12 text-center space-y-3">
          <ImageIcon className="w-8 h-8 text-[#38BDF8] mx-auto" />
          <p className="text-base font-medium text-[#18181B] dark:text-[#F5F5F5]">
            Upload an image to begin visual intelligence analysis
          </p>
          <p className="text-xs text-[#71717A] dark:text-[#929292] max-w-md mx-auto">
            SENTOOL extracts text in English and Hindi, decodes QR/barcodes, inspects EXIF/IPTC/XMP metadata, computes perceptual hashes and ELA maps, and builds exportable forensic reports locally.
          </p>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Select Image(s)
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Interactive Image Canvas */}
          <ImageCanvas
            previewUrl={selectedImage.previewUrl}
            enhancedDataUrl={enhancedDataUrl}
            imageWidth={selectedImage.width}
            imageHeight={selectedImage.height}
            words={selectedImage.lastOcr?.words ?? []}
            symbols={selectedImage.lastSymbols ?? []}
            highlightedWordId={highlightedWordId}
            highlightedSymbolId={highlightedSymbolId}
            selectedRegion={selectedRegion}
            onSelectWord={(w: OcrWord) => {
              setHighlightedWordId(w.id);
              setTab('ocr');
            }}
            onSelectSymbol={(sym: DetectedSymbol) => {
              setHighlightedSymbolId(sym.id);
              setTab('symbols');
            }}
            onSelectRegion={(reg) => {
              setSelectedRegion(reg);
            }}
          />

          {/* 8 Tabs Navigation */}
          <div className="flex items-center gap-1 overflow-x-auto border-b border-[#E4E4E7] dark:border-[#202020] pb-px">
            {TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#38BDF8] text-[#38BDF8]'
                      : 'border-transparent text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* Active Tab Content */}
          {tab === 'overview' && (
            <OverviewTab
              image={selectedImage}
              history={history}
              installedLanguages={installedLanguages}
              onRunQuickOcr={() => {
                setTab('ocr');
                void handleRunOcr({
                  language: installedLanguages.includes('hin') ? 'eng+hin' : 'eng',
                  psm: 3,
                  preset: 'original',
                  options: {},
                  useRegion: false,
                });
              }}
              onRunSymbols={() => {
                setTab('symbols');
                void handleDetectSymbols();
              }}
            />
          )}

          {tab === 'ocr' && (
            <OcrTab
              ocr={selectedImage.lastOcr}
              installedLanguages={installedLanguages}
              selectedRegion={selectedRegion}
              highlightedWordId={highlightedWordId}
              running={ocrRunning}
              comparing={ocrComparing}
              comparisons={comparisons}
              onRunOcr={(p) => void handleRunOcr(p)}
              onPreviewEnhance={(preset, opts) => void handlePreviewEnhance(preset, opts)}
              onCompareVariants={(lang, psm) => void handleCompareVariants(lang, psm)}
              onHighlightWord={(w) => setHighlightedWordId(w.id)}
              onSearchTextOnline={handleSearchTextOnline}
            />
          )}

          {tab === 'symbols' && (
            <SymbolsTab
              symbols={selectedImage.lastSymbols}
              running={symbolsRunning}
              highlightedSymbolId={highlightedSymbolId}
              onDetectSymbols={() => void handleDetectSymbols()}
              onHighlightSymbol={(sym) => setHighlightedSymbolId(sym.id)}
              onSearchSymbol={handleSearchTextOnline}
            />
          )}

          {tab === 'metadata' && (
            <MetadataTab
              metadata={selectedImage.metadata}
              revealedGps={revealedGps}
              onRevealGps={() => void handleRevealGps()}
            />
          )}

          {tab === 'forensics' && (
            <ForensicsTab
              image={selectedImage}
              allImages={images}
              onGenerateDiff={async (compareImageId) => {
                try {
                  return await visualApi.visualDiff(selectedImage.id, {
                    compareImageId,
                    preset: 'enhanced',
                  });
                } catch (err) {
                  onNotify('Diff failed', 'error', err instanceof Error ? err.message : undefined);
                  return null;
                }
              }}
            />
          )}

          {tab === 'reverse-search' && (
            <ReverseSearchTab
              image={selectedImage}
              initialQuery={searchSeed.query}
              initialMode={searchSeed.mode}
              onNotify={onNotify}
            />
          )}

          {tab === 'region' && (
            <RegionTab
              selectedRegion={selectedRegion}
              installedLanguages={installedLanguages}
              onAnalyzeRegion={async (region, language) => {
                try {
                  const res = await visualApi.analyzeRegion(selectedImage.id, {
                    region,
                    language,
                    preset: 'enhanced',
                  });
                  onNotify('Region analyzed', 'success');
                  return res;
                } catch (err) {
                  onNotify('Region analysis failed', 'error', err instanceof Error ? err.message : undefined);
                  return null;
                }
              }}
              onSearchText={(q) => handleSearchTextOnline(q, 'exact')}
            />
          )}

          {tab === 'reports' && (
            <VisualReportsTab
              image={selectedImage}
              onSaveToReportCenter={async (includeGps) => {
                try {
                  await visualApi.saveReport(selectedImage.id, undefined, includeGps);
                  onDataChanged();
                  onNotify('Saved to Report Center', 'success');
                } catch (err) {
                  onNotify('Save report failed', 'error', err instanceof Error ? err.message : undefined);
                }
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
