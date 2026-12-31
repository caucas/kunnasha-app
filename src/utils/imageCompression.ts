import { toArabicDigits } from './formatters';

export const PRIMARY_MAX_DIMENSION = 1400;
export const PRIMARY_JPEG_QUALITY = 0.82;
export const FALLBACK_MAX_DIMENSION = 1100;
export const FALLBACK_JPEG_QUALITY = 0.68;
export const SAFE_BASE64_THRESHOLD_BYTES = 2_800_000;
export const HARD_BASE64_LIMIT_BYTES = 3_500_000;

const JPEG_DATA_URL_PREFIX = 'data:image/jpeg;base64,';
const SUPPORTED_IMAGE_EXT_RE = /\.(jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i;
const HAS_EXTENSION_RE = /\.[a-z0-9]+$/i;

export interface CompressedImageResult {
  base64: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  sizeBytes: number;
}

export interface TargetDimensions {
  width: number;
  height: number;
}

export function computeTargetDimensions(
  sourceWidth: number,
  sourceHeight: number,
  maxDimension: number,
): TargetDimensions {
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    throw new Error('أبعاد الصورة غير صالحة');
  }

  const longest = Math.max(sourceWidth, sourceHeight);
  if (longest <= maxDimension) {
    return {
      width: Math.round(sourceWidth),
      height: Math.round(sourceHeight),
    };
  }

  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
  };
}

export function stripDataUrlPrefix(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx === -1 ? dataUrl.trim() : dataUrl.slice(commaIdx + 1).trim();
}

export function estimateBase64DecodedBytes(base64: string): number {
  if (!base64) {
    return 0;
  }
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

export function formatArabicFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${toArabicDigits(bytes)} بايت`;
  }
  if (bytes < 1024 * 1024) {
    return `${toArabicDigits(Math.round(bytes / 1024))} ك.ب`;
  }
  const mb = (bytes / (1024 * 1024)).toFixed(1).replace('.', '٫');
  return `${toArabicDigits(mb)} م.ب`;
}

function isSupportedInputImage(file: File): boolean {
  const mime = file.type.trim().toLowerCase();
  if (mime) {
    return mime.startsWith('image/') && mime !== 'image/svg+xml';
  }
  const name = file.name.trim();
  if (!name || !HAS_EXTENSION_RE.test(name)) {
    // Some mobile pickers omit both MIME type and extension; let the image decoder decide
    return true;
  }
  return SUPPORTED_IMAGE_EXT_RE.test(name);
}

function loadImageElement(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('تعذّرت قراءة ملف الصورة — تأكد أنه غير تالف'));
    img.src = objectUrl;
  });
}

function encodeCanvasJpeg(
  image: HTMLImageElement,
  sourceWidth: number,
  sourceHeight: number,
  maxDimension: number,
  quality: number,
): { base64: string; width: number; height: number } {
  const { width, height } = computeTargetDimensions(
    sourceWidth,
    sourceHeight,
    maxDimension,
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error('المتصفح لا يدعم معالجة الصور محلياً');
  }

  try {
    // Paint opaque white background so transparent PNG scans don't turn black in JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (!dataUrl.startsWith(JPEG_DATA_URL_PREFIX)) {
      throw new Error('تعذّر ضغط الصورة بصيغة JPEG قبل الإرسال');
    }
    const base64 = stripDataUrlPrefix(dataUrl);
    if (!base64) {
      throw new Error('تعذّر ضغط الصورة قبل الإرسال');
    }

    return { base64, width, height };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function compressImageFile(file: File): Promise<CompressedImageResult> {
  if (!isSupportedInputImage(file)) {
    throw new Error('يرجى اختيار ملف صورة صالح (JPG أو PNG أو WebP)');
  }

  if (file.size === 0) {
    throw new Error('ملف الصورة فارغ');
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const image = await loadImageElement(objectUrl);
    const sourceWidth = image.naturalWidth || image.width;
    const sourceHeight = image.naturalHeight || image.height;

    let encoded = encodeCanvasJpeg(
      image,
      sourceWidth,
      sourceHeight,
      PRIMARY_MAX_DIMENSION,
      PRIMARY_JPEG_QUALITY,
    );

    if (encoded.base64.length > SAFE_BASE64_THRESHOLD_BYTES) {
      encoded = encodeCanvasJpeg(
        image,
        sourceWidth,
        sourceHeight,
        FALLBACK_MAX_DIMENSION,
        FALLBACK_JPEG_QUALITY,
      );
    }

    if (encoded.base64.length > HARD_BASE64_LIMIT_BYTES) {
      throw new Error('حجم الصورة كبير جداً حتى بعد الضغط — يرجى اختيار صورة أصغر');
    }

    return {
      base64: encoded.base64,
      mimeType: 'image/jpeg',
      width: encoded.width,
      height: encoded.height,
      sizeBytes: estimateBase64DecodedBytes(encoded.base64),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
