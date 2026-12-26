export type VisualTab =
  | 'overview'
  | 'ocr'
  | 'symbols'
  | 'metadata'
  | 'forensics'
  | 'reverse-search'
  | 'region'
  | 'reports';

export type EnhancementPreset =
  | 'original'
  | 'enhanced'
  | 'grayscale'
  | 'high-contrast'
  | 'low-light'
  | 'small-text'
  | 'custom';

export interface EnhancementOptions {
  preset: EnhancementPreset;
  brightness: number; // 0.5 to 2.0 (1.0 default)
  contrast: number;   // 0.5 to 2.5 (1.0 default)
  gamma: number;      // 1.0 to 3.0 (1.0 default)
  sharpen: boolean;
  grayscale: boolean;
  adaptiveThreshold: boolean;
  denoise: boolean;
  upscale: number;    // 1 | 2 | 3
  rotateDeg: number;  // -180 to 180
  perspectiveSkewX: number; // -0.25 to 0.25
  perspectiveSkewY: number; // -0.25 to 0.25
}

export interface BoundingBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PixelRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrWord {
  id: string;
  text: string;
  confidence: number;
  uncertain: boolean;
  bbox: BoundingBox;
  language: string;
  engine: string;
  status: 'detected' | 'uncertain';
  lineIndex: number;
  paragraphIndex: number;
}

export interface OcrLine {
  id: string;
  text: string;
  confidence: number;
  bbox: BoundingBox;
  wordCount: number;
}

export interface OcrParagraph {
  id: string;
  text: string;
  confidence: number;
  bbox: BoundingBox;
}

export interface ExtractedEntities {
  numbers: string[];
  dates: string[];
  urls: string[];
  emails: string[];
  phones: string[];
  identifiers: string[];
  specialChars: string[];
  unicodeSymbols: { char: string; codepoint: string; name: string }[];
}

export interface OcrResult {
  engine: string;
  language: string;
  psm: number;
  variant: string;
  fullText: string;
  meanConfidence: number;
  processingMs: number;
  imageWidth: number;
  imageHeight: number;
  wordCount: number;
  uncertainWordCount: number;
  words: OcrWord[];
  lines: OcrLine[];
  paragraphs: OcrParagraph[];
  entities: ExtractedEntities;
  limitationNotice: string;
}

export interface OcrComparisonEntry {
  variant: string;
  label: string;
  meanConfidence: number;
  wordCount: number;
  uncertainWordCount: number;
  fullText: string;
  processingMs: number;
}

export interface DetectedSymbol {
  id: string;
  kind: 'barcode' | 'qr' | 'unicode' | 'geometric-mark';
  name: string;
  category: string;
  value: string;
  unicode: string | null;
  confidence: number;
  bbox: BoundingBox | null;
  previewDataUrl: string | null;
  relatedInfo: string;
  similarityMatches?: { referenceName: string; category: string; score: number }[];
}

export interface MetadataFieldStatus {
  key: string;
  label: string;
  group: 'basic' | 'exif' | 'iptc' | 'xmp' | 'icc' | 'gps';
  value: string | null;
  status: 'present' | 'missing' | 'invalid';
  sensitive?: boolean;
}

export interface ImageMetadataResult {
  basic: {
    fileName: string;
    fileSizeBytes: number;
    mimeType: string;
    extension: string;
    detectedFormat: string;
    width: number;
    height: number;
    aspectRatio: string;
    colorMode: string;
    bitDepth: number | null;
    channels: number;
    compression: string | null;
    hasAlpha: boolean;
  };
  exif: Record<string, string | number | null>;
  iptc: Record<string, string>;
  xmp: Record<string, string>;
  icc: {
    present: boolean;
    description: string | null;
    colorSpace: string | null;
  };
  gps: {
    present: boolean;
    latitude: number | null;
    longitude: number | null;
    altitude: number | null;
  };
  embeddedThumbnail: {
    present: boolean;
    dataUrl: string | null;
    width: number | null;
    height: number | null;
  };
  fields: MetadataFieldStatus[];
  inconsistencies: string[];
  warnings: string[];
}

export interface ImageForensicsResult {
  sha256: string;
  sha512: string;
  dhash: string;
  phash: string;
  magicBytesHex: string;
  signatureMatch: boolean;
  detectedFormat: string;
  expectedExtensionMatch: boolean;
  compressionIndicators: {
    format: string;
    bytesPerPixel: number;
    isProgressive: boolean | null;
    chromaSubsampling: string | null;
    note: string;
  };
  ela: {
    dataUrl: string;
    qualityTested: number;
    meanResidual: number;
    maxResidual: number;
    highVariancePct: number;
    disclaimer: string;
  } | null;
  thumbnailComparison: {
    hasEmbeddedThumbnail: boolean;
    thumbnailDhash: string | null;
    similarityPct: number | null;
    note: string;
  };
  metadataConsistencyChecks: {
    check: string;
    status: 'pass' | 'warning' | 'info';
    detail: string;
  }[];
  similarImages: {
    imageId: string;
    fileName: string;
    hammingDistance: number;
    similarityPct: number;
    isDuplicate: boolean;
  }[];
  disclaimer: string;
}

export interface RegionColorSwatch {
  hex: string;
  rgb: string;
  percentage: number;
}

export interface RegionAnalysisResult {
  region: PixelRegion;
  cropDataUrl: string;
  meanLuminance: number;
  dominantColors: RegionColorSwatch[];
  ocr: OcrResult | null;
  symbols: DetectedSymbol[];
}

export interface VisualImageRecord {
  id: string;
  fileName: string;
  storedName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  width: number;
  height: number;
  sha256: string;
  sha512: string;
  dhash: string;
  phash: string;
  previewUrl: string;
  createdAt: string;
  metadata: ImageMetadataResult | null;
  forensics: ImageForensicsResult | null;
  lastOcr: OcrResult | null;
  lastSymbols: DetectedSymbol[];
}

export interface VisualSearchMatch {
  title: string;
  url: string;
  snippet: string;
  source: string;
  matchType: 'exact' | 'partial' | 'related';
}

export interface VisualTextSearchResponse {
  query: string;
  effectiveQuery: string;
  mode: string;
  scope: 'local' | 'online' | 'hybrid';
  localMatches: {
    sourceType: string;
    title: string;
    snippet: string;
    imageId?: string;
  }[];
  onlineMatches: VisualSearchMatch[];
  externalLinks: { name: string; url: string; note: string }[];
  statusMessage: string;
  aiNote: string | null;
}
