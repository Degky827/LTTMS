/**
 * Client-side image compression for 3G KYC uploads (lazy-loaded on demand).
 * - Parses JPEG EXIF orientation (tag 0x0112) and normalizes canvas orientation.
 * - Reduces JPEG quality stepwise to target <= 500 KB while preserving legibility.
 * - Flags `aboveTarget: true` if even minimum legible quality exceeds 500 KB.
 */

export const TARGET_MAX_BYTES = 500 * 1024; // 500 KB

export function readExifOrientation(buffer: ArrayBuffer): number {
  const view = new DataView(buffer);
  if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) {
    return 1;
  }
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset, false);
    offset += 2;
    if (marker === 0xffe1) {
      if (offset + 10 > view.byteLength) return 1;
      // "Exif\0\0" = 0x45786966
      if (view.getUint32(offset + 2, false) !== 0x45786966) return 1;
      const tiffOffset = offset + 8;
      if (tiffOffset + 8 > view.byteLength) return 1;
      const littleEndian = view.getUint16(tiffOffset, false) === 0x4949;
      const firstIfdOffset = view.getUint32(tiffOffset + 4, littleEndian);
      const ifdStart = tiffOffset + firstIfdOffset;
      if (ifdStart + 2 > view.byteLength) return 1;
      const entries = view.getUint16(ifdStart, littleEndian);
      for (let i = 0; i < entries; i += 1) {
        const entryOffset = ifdStart + 2 + i * 12;
        if (entryOffset + 12 > view.byteLength) break;
        const tag = view.getUint16(entryOffset, littleEndian);
        if (tag === 0x0112) {
          const val = view.getUint16(entryOffset + 8, littleEndian);
          return val >= 1 && val <= 8 ? val : 1;
        }
      }
      return 1;
    }
    if ((marker & 0xff00) !== 0xff00) break;
    const size = view.getUint16(offset, false);
    if (size < 2) break;
    offset += size;
  }
  return 1;
}

export function getOrientedDimensions(width: number, height: number, orientation: number, maxDim: number) {
  const swap = orientation >= 5 && orientation <= 8;
  const srcW = swap ? height : width;
  const srcH = swap ? width : height;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH, 1));
  return {
    drawWidth: Math.round(width * scale),
    drawHeight: Math.round(height * scale),
    outWidth: Math.round(srcW * scale),
    outHeight: Math.round(srcH * scale)
  };
}

export function applyExifTransform(
  ctx: { transform: (a: number, b: number, c: number, d: number, e: number, f: number) => void },
  orientation: number,
  drawWidth: number,
  drawHeight: number
) {
  switch (orientation) {
    case 2:
      ctx.transform(-1, 0, 0, 1, drawWidth, 0);
      break;
    case 3:
      ctx.transform(-1, 0, 0, -1, drawWidth, drawHeight);
      break;
    case 4:
      ctx.transform(1, 0, 0, -1, 0, drawHeight);
      break;
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0);
      break;
    case 6:
      ctx.transform(0, 1, -1, 0, drawHeight, 0);
      break;
    case 7:
      ctx.transform(0, -1, -1, 0, drawHeight, drawWidth);
      break;
    case 8:
      ctx.transform(0, -1, 1, 0, 0, drawWidth);
      break;
    default:
      break;
  }
}

export interface CompressResult {
  blob: Blob;
  sizeBytes: number;
  aboveTarget: boolean;
  orientation: number;
  width: number;
  height: number;
  qualityUsed: number;
  previewUrl: string | null;
}

export interface CompressDeps {
  targetBytes?: number;
  loadImage?: (file: Blob) => Promise<{ width: number; height: number; source: unknown; cleanup?: () => void }>;
  createCanvas?: (w: number, h: number) => {
    width: number;
    height: number;
    getContext: (type: '2d') => {
      transform: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
      drawImage: (img: unknown, x: number, y: number, w: number, h: number) => void;
    } | null;
    toBlob: (cb: (blob: Blob | null) => void, mime: string, quality: number) => void;
  };
  createPreviewUrl?: (blob: Blob) => string | null;
}

async function defaultLoadImage(file: Blob) {
  const url = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to decode image'));
    el.src = url;
  });
  return {
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    source: img,
    cleanup: () => URL.revokeObjectURL(url)
  };
}

export async function compressImageForUpload(file: Blob, deps: CompressDeps = {}): Promise<CompressResult> {
  const targetBytes = deps.targetBytes ?? TARGET_MAX_BYTES;
  const buffer = await file.arrayBuffer();
  const orientation = readExifOrientation(buffer);

  const loadImage = deps.loadImage || defaultLoadImage;
  const createCanvas =
    deps.createCanvas ||
    ((w: number, h: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      return canvas;
    });
  const createPreviewUrl =
    deps.createPreviewUrl ||
    ((b: Blob) => (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(b) : null));

  const decoded = await loadImage(file);
  try {
    // Convert any input format (including PNG) to JPEG before reducing quality;
    // if quality alone cannot reach <= targetBytes, reduce long-edge dimensions stepwise.
    const dimensionSteps = [1600, 1200, 900];
    const qualitySteps = [0.85, 0.72, 0.58, 0.45, 0.35];

    let bestBlob: Blob = file;
    let bestWidth = decoded.width;
    let bestHeight = decoded.height;
    let bestQuality = 0.85;

    for (const maxDim of dimensionSteps) {
      const dims = getOrientedDimensions(decoded.width, decoded.height, orientation, maxDim);
      const canvas = createCanvas(dims.outWidth, dims.outHeight);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      applyExifTransform(ctx, orientation, dims.drawWidth, dims.drawHeight);
      ctx.drawImage(decoded.source as CanvasImageSource, 0, 0, dims.drawWidth, dims.drawHeight);

      for (const quality of qualitySteps) {
        const candidate = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Canvas encoding failed'))),
            'image/jpeg',
            quality
          );
        });
        bestBlob = candidate;
        bestWidth = dims.outWidth;
        bestHeight = dims.outHeight;
        bestQuality = quality;
        if (candidate.size <= targetBytes) {
          return {
            blob: candidate,
            sizeBytes: candidate.size,
            aboveTarget: false,
            orientation,
            width: dims.outWidth,
            height: dims.outHeight,
            qualityUsed: quality,
            previewUrl: createPreviewUrl(candidate)
          };
        }
      }
    }

    return {
      blob: bestBlob,
      sizeBytes: bestBlob.size,
      aboveTarget: bestBlob.size > targetBytes,
      orientation,
      width: bestWidth,
      height: bestHeight,
      qualityUsed: bestQuality,
      previewUrl: createPreviewUrl(bestBlob)
    };
  } finally {
    decoded.cleanup?.();
  }
}
