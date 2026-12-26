import { useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, MousePointer, Crop, Eye, EyeOff, SplitSquareHorizontal } from 'lucide-react';
import type { DetectedSymbol, OcrWord, PixelRegion } from '@/src/types/visual';

interface ImageCanvasProps {
  previewUrl: string;
  enhancedDataUrl: string | null;
  imageWidth: number;
  imageHeight: number;
  words: OcrWord[];
  symbols: DetectedSymbol[];
  highlightedWordId: string | null;
  highlightedSymbolId: string | null;
  selectedRegion: PixelRegion | null;
  onSelectWord: (word: OcrWord) => void;
  onSelectSymbol: (sym: DetectedSymbol) => void;
  onSelectRegion: (region: PixelRegion | null) => void;
}

export function ImageCanvas({
  previewUrl,
  enhancedDataUrl,
  imageWidth,
  imageHeight,
  words,
  symbols,
  highlightedWordId,
  highlightedSymbolId,
  selectedRegion,
  onSelectWord,
  onSelectSymbol,
  onSelectRegion,
}: ImageCanvasProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [toolMode, setToolMode] = useState<'select' | 'pan'>('select');
  const [showBoxes, setShowBoxes] = useState(true);
  const [compareSplit, setCompareSplit] = useState<number | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragStartRef = useRef<{
    type: 'region' | 'pan';
    clientX: number;
    clientY: number;
    imgX: number;
    imgY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const [draftRegion, setDraftRegion] = useState<PixelRegion | null>(null);

  const clientToImageCoords = (clientX: number, clientY: number) => {
    const el = imgRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const rx = (clientX - rect.left) / Math.max(1, rect.width);
    const ry = (clientY - rect.top) / Math.max(1, rect.height);
    return {
      x: Math.max(0, Math.min(imageWidth, Math.round(rx * imageWidth))),
      y: Math.max(0, Math.min(imageHeight, Math.round(ry * imageHeight))),
    };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (toolMode === 'pan') {
      dragStartRef.current = {
        type: 'pan',
        clientX: e.clientX,
        clientY: e.clientY,
        imgX: 0,
        imgY: 0,
        startPanX: pan.x,
        startPanY: pan.y,
      };
      return;
    }
    const coords = clientToImageCoords(e.clientX, e.clientY);
    dragStartRef.current = {
      type: 'region',
      clientX: e.clientX,
      clientY: e.clientY,
      imgX: coords.x,
      imgY: coords.y,
      startPanX: pan.x,
      startPanY: pan.y,
    };
    setDraftRegion({ x: coords.x, y: coords.y, width: 0, height: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const d = dragStartRef.current;
    if (!d) return;
    if (d.type === 'pan') {
      setPan({
        x: d.startPanX + (e.clientX - d.clientX),
        y: d.startPanY + (e.clientY - d.clientY),
      });
      return;
    }
    const cur = clientToImageCoords(e.clientX, e.clientY);
    const x = Math.min(d.imgX, cur.x);
    const y = Math.min(d.imgY, cur.y);
    const width = Math.abs(cur.x - d.imgX);
    const height = Math.abs(cur.y - d.imgY);
    setDraftRegion({ x, y, width, height });
  };

  const handlePointerUp = () => {
    const d = dragStartRef.current;
    dragStartRef.current = null;
    if (d?.type === 'region' && draftRegion) {
      if (draftRegion.width >= 6 && draftRegion.height >= 6) {
        onSelectRegion(draftRegion);
      }
      setDraftRegion(null);
    }
  };

  const activeRegion = draftRegion && draftRegion.width > 3 ? draftRegion : selectedRegion;
  const splitPct = compareSplit ?? 50;

  return (
    <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5]/60 dark:bg-[#0D0D0D]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setToolMode('select')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs cursor-pointer whitespace-nowrap ${
              toolMode === 'select'
                ? 'bg-[#38BDF8] text-[#080808] font-semibold'
                : 'text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
            }`}
          >
            <Crop className="w-3.5 h-3.5" />
            Select Region
          </button>
          <button
            type="button"
            onClick={() => setToolMode('pan')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs cursor-pointer whitespace-nowrap ${
              toolMode === 'pan'
                ? 'bg-[#38BDF8] text-[#080808] font-semibold'
                : 'text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5]'
            }`}
          >
            <MousePointer className="w-3.5 h-3.5" />
            Pan
          </button>
          {selectedRegion ? (
            <button
              type="button"
              onClick={() => onSelectRegion(null)}
              className="px-2 py-1 rounded text-xs text-[#EF4444] hover:underline cursor-pointer whitespace-nowrap"
            >
              Clear ({selectedRegion.width}×{selectedRegion.height})
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          {enhancedDataUrl ? (
            <button
              type="button"
              onClick={() => setCompareSplit((prev) => (prev === null ? 50 : null))}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs cursor-pointer whitespace-nowrap ${
                compareSplit !== null
                  ? 'border-[#38BDF8] text-[#38BDF8] bg-[#38BDF8]/10'
                  : 'border-[#E4E4E7] dark:border-[#292929] text-[#71717A] dark:text-[#929292]'
              }`}
            >
              <SplitSquareHorizontal className="w-3.5 h-3.5" />
              {compareSplit !== null ? 'Before / After On' : 'Compare Enhanced'}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setShowBoxes((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs text-[#71717A] dark:text-[#929292] hover:text-[#18181B] dark:hover:text-[#F5F5F5] cursor-pointer whitespace-nowrap"
          >
            {showBoxes ? <Eye className="w-3.5 h-3.5 text-[#38BDF8]" /> : <EyeOff className="w-3.5 h-3.5" />}
            Boxes ({words.length + symbols.filter((s) => s.bbox).length})
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.4, Math.round((z - 0.2) * 10) / 10))}
            className="p-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] hover:bg-[#E4E4E7]/50 dark:hover:bg-[#171717] cursor-pointer"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-xs font-mono tabular-nums w-11 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(4, Math.round((z + 0.2) * 10) / 10))}
            className="p-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] hover:bg-[#E4E4E7]/50 dark:hover:bg-[#171717] cursor-pointer"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="p-1.5 rounded border border-[#E4E4E7] dark:border-[#292929] hover:bg-[#E4E4E7]/50 dark:hover:bg-[#171717] cursor-pointer"
            aria-label="Reset zoom and pan"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Before / After slider bar */}
      {compareSplit !== null && enhancedDataUrl ? (
        <div className="flex items-center gap-3 px-4 py-2 border-b border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] text-xs">
          <span className="text-[#71717A] dark:text-[#929292] whitespace-nowrap">Original</span>
          <input
            type="range"
            min={0}
            max={100}
            value={splitPct}
            onChange={(e) => setCompareSplit(Number(e.target.value))}
            className="flex-1 accent-[#38BDF8]"
            aria-label="Before and after split comparison"
          />
          <span className="text-[#38BDF8] font-medium whitespace-nowrap">Enhanced ({splitPct}%)</span>
        </div>
      ) : null}

      {/* Viewport */}
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        className={`relative h-[420px] sm:h-[480px] overflow-hidden bg-[#080808] flex items-center justify-center select-none ${
          toolMode === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
        }`}
      >
        <div
          className="relative inline-block"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
          }}
        >
          <img
            ref={imgRef}
            src={previewUrl}
            alt="Visual Intelligence asset"
            draggable={false}
            referrerPolicy="no-referrer"
            className="max-h-[440px] max-w-full w-auto h-auto block pointer-events-none"
          />

          {/* Before/after enhanced overlay */}
          {compareSplit !== null && enhancedDataUrl ? (
            <img
              src={enhancedDataUrl}
              alt="Enhanced preview"
              draggable={false}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none"
              style={{ clipPath: `inset(0 0 0 ${100 - splitPct}%)` }}
            />
          ) : null}

          {/* OCR Word Bounding Boxes */}
          {showBoxes &&
            words.map((w) => {
              const leftPct = (w.bbox.x0 / Math.max(1, imageWidth)) * 100;
              const topPct = (w.bbox.y0 / Math.max(1, imageHeight)) * 100;
              const widthPct = ((w.bbox.x1 - w.bbox.x0) / Math.max(1, imageWidth)) * 100;
              const heightPct = ((w.bbox.y1 - w.bbox.y0) / Math.max(1, imageHeight)) * 100;
              const isHighlighted = highlightedWordId === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectWord(w);
                  }}
                  title={`${w.text} (${w.confidence}%)`}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${widthPct}%`,
                    height: `${heightPct}%`,
                  }}
                  className={`absolute border transition-colors cursor-pointer ${
                    isHighlighted
                      ? 'border-[#38BDF8] bg-[#38BDF8]/30 ring-2 ring-[#38BDF8]'
                      : w.uncertain
                        ? 'border-[#EAB308]/80 bg-[#EAB308]/10 hover:bg-[#EAB308]/25'
                        : 'border-[#22C55E]/70 bg-[#22C55E]/10 hover:bg-[#22C55E]/25'
                  }`}
                />
              );
            })}

          {/* Symbol Bounding Boxes */}
          {showBoxes &&
            symbols.map((sym) => {
              if (!sym.bbox) return null;
              const leftPct = (sym.bbox.x0 / Math.max(1, imageWidth)) * 100;
              const topPct = (sym.bbox.y0 / Math.max(1, imageHeight)) * 100;
              const widthPct = ((sym.bbox.x1 - sym.bbox.x0) / Math.max(1, imageWidth)) * 100;
              const heightPct = ((sym.bbox.y1 - sym.bbox.y0) / Math.max(1, imageHeight)) * 100;
              const isHighlighted = highlightedSymbolId === sym.id;
              return (
                <button
                  key={sym.id}
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectSymbol(sym);
                  }}
                  title={`${sym.name}: ${sym.value}`}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${widthPct}%`,
                    height: `${heightPct}%`,
                  }}
                  className={`absolute border-2 border-dashed cursor-pointer ${
                    isHighlighted
                      ? 'border-[#38BDF8] bg-[#38BDF8]/25'
                      : 'border-[#38BDF8]/80 bg-[#38BDF8]/10 hover:bg-[#38BDF8]/20'
                  }`}
                />
              );
            })}

          {/* Selected Region Box */}
          {activeRegion ? (
            <div
              className="absolute border-2 border-[#EF4444] bg-[#EF4444]/15 pointer-events-none"
              style={{
                left: `${(activeRegion.x / Math.max(1, imageWidth)) * 100}%`,
                top: `${(activeRegion.y / Math.max(1, imageHeight)) * 100}%`,
                width: `${(activeRegion.width / Math.max(1, imageWidth)) * 100}%`,
                height: `${(activeRegion.height / Math.max(1, imageHeight)) * 100}%`,
              }}
            />
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t border-[#E4E4E7] dark:border-[#202020] text-xs text-[#71717A] dark:text-[#929292]">
        <span>
          Drag on image to select a region · Green: detected OCR · Yellow: uncertain (&lt;60%) · Blue dashed: symbol/barcode
        </span>
        <span className="font-mono tabular-nums">
          {imageWidth} × {imageHeight} px
        </span>
      </div>
    </div>
  );
}
