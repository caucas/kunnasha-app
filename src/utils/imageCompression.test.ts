import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  compressImageFile,
  computeTargetDimensions,
  estimateBase64DecodedBytes,
  FALLBACK_JPEG_QUALITY,
  FALLBACK_MAX_DIMENSION,
  formatArabicFileSize,
  HARD_BASE64_LIMIT_BYTES,
  PRIMARY_JPEG_QUALITY,
  PRIMARY_MAX_DIMENSION,
  SAFE_BASE64_THRESHOLD_BYTES,
  stripDataUrlPrefix,
} from './imageCompression';

function mockImageEnvironment(options: {
  naturalWidth: number;
  naturalHeight: number;
  toDataURL: (type?: string, quality?: number) => string;
  shouldFailLoad?: boolean;
}) {
  const createObjectURL = vi.fn(() => 'blob:mock-image-url');
  const revokeObjectURL = vi.fn();

  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: createObjectURL,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: revokeObjectURL,
  });

  class MockImage {
    naturalWidth = options.naturalWidth;
    naturalHeight = options.naturalHeight;
    width = options.naturalWidth;
    height = options.naturalHeight;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;

    set src(_value: string) {
      queueMicrotask(() => {
        if (options.shouldFailLoad) {
          this.onerror?.();
        } else {
          this.onload?.();
        }
      });
    }
  }

  vi.stubGlobal('Image', MockImage);

  const canvasSizes: Array<{ width: number; height: number }> = [];
  const toDataURLCalls: Array<{ type?: string; quality?: number }> = [];

  const originalCreateElement = document.createElement.bind(document);
  const createElementSpy = vi
    .spyOn(document, 'createElement')
    .mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() !== 'canvas') {
        return originalCreateElement(tagName);
      }

      const ctx = {
        fillStyle: '',
        fillRect: vi.fn(),
        drawImage: vi.fn(),
      };

      const fakeCanvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => ctx),
        toDataURL: vi.fn((type?: string, quality?: number) => {
          canvasSizes.push({ width: fakeCanvas.width, height: fakeCanvas.height });
          toDataURLCalls.push({ type, quality });
          return options.toDataURL(type, quality);
        }),
      };

      return fakeCanvas as unknown as HTMLCanvasElement;
    });

  return {
    createObjectURL,
    revokeObjectURL,
    canvasSizes,
    toDataURLCalls,
    restore: () => {
      createElementSpy.mockRestore();
      vi.unstubAllGlobals();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('src/utils/imageCompression', () => {
  it('computes proportional dimensions without upscaling smaller images', () => {
    expect(computeTargetDimensions(2800, 2100, PRIMARY_MAX_DIMENSION)).toEqual({
      width: 1400,
      height: 1050,
    });
    expect(computeTargetDimensions(1000, 2000, PRIMARY_MAX_DIMENSION)).toEqual({
      width: 700,
      height: 1400,
    });
    expect(computeTargetDimensions(800, 600, PRIMARY_MAX_DIMENSION)).toEqual({
      width: 800,
      height: 600,
    });
  });

  it('strips data URL prefixes, estimates decoded byte size, and formats Arabic sizes', () => {
    expect(stripDataUrlPrefix('data:image/jpeg;base64,QUJD')).toBe('QUJD');
    expect(stripDataUrlPrefix('QUJD')).toBe('QUJD');
    expect(estimateBase64DecodedBytes('QUJD')).toBe(3);
    expect(estimateBase64DecodedBytes('QUI=')).toBe(2);
    expect(formatArabicFileSize(512)).toBe('٥١٢ بايت');
    expect(formatArabicFileSize(240 * 1024)).toBe('٢٤٠ ك.ب');
    expect(formatArabicFileSize(1.5 * 1024 * 1024)).toBe('١٫٥ م.ب');
  });

  it('rejects unsupported non-image files, SVG, and empty files with Arabic messages', async () => {
    const pdfFile = new File(['%PDF-1.4'], 'book.pdf', { type: 'application/pdf' });
    await expect(compressImageFile(pdfFile)).rejects.toThrow(
      'يرجى اختيار ملف صورة صالح',
    );

    const svgFile = new File(['<svg></svg>'], 'icon.svg', { type: 'image/svg+xml' });
    await expect(compressImageFile(svgFile)).rejects.toThrow(
      'يرجى اختيار ملف صورة صالح',
    );

    const emptyImg = new File([], 'empty.jpg', { type: 'image/jpeg' });
    await expect(compressImageFile(emptyImg)).rejects.toThrow('ملف الصورة فارغ');
  });

  it('resizes large photos to 1400px JPEG (0.82), strips data prefix, and revokes object URL', async () => {
    const mock = mockImageEnvironment({
      naturalWidth: 2800,
      naturalHeight: 2100,
      toDataURL: () => 'data:image/jpeg;base64,QUJDRA==',
    });

    try {
      const file = new File(['raw-image-bytes'], 'page.png', { type: 'image/png' });
      const result = await compressImageFile(file);

      expect(result).toEqual({
        base64: 'QUJDRA==',
        mimeType: 'image/jpeg',
        width: 1400,
        height: 1050,
        sizeBytes: 4,
      });
      expect(mock.canvasSizes).toEqual([{ width: 1400, height: 1050 }]);
      expect(mock.toDataURLCalls).toEqual([
        { type: 'image/jpeg', quality: PRIMARY_JPEG_QUALITY },
      ]);
      expect(mock.revokeObjectURL).toHaveBeenCalledWith('blob:mock-image-url');
    } finally {
      mock.restore();
    }
  });

  it('runs second fallback compression pass (1100px / 0.68) when primary pass exceeds threshold', async () => {
    let callCount = 0;
    const mock = mockImageEnvironment({
      naturalWidth: 2200,
      naturalHeight: 1650,
      toDataURL: () => {
        callCount += 1;
        if (callCount === 1) {
          return `data:image/jpeg;base64,${'A'.repeat(SAFE_BASE64_THRESHOLD_BYTES + 100)}`;
        }
        return 'data:image/jpeg;base64,QUJDRA==';
      },
    });

    try {
      const file = new File(['huge-image'], 'scan.jpg', { type: 'image/jpeg' });
      const result = await compressImageFile(file);

      expect(result.width).toBe(FALLBACK_MAX_DIMENSION);
      expect(result.height).toBe(825);
      expect(result.base64).toBe('QUJDRA==');
      expect(mock.toDataURLCalls).toEqual([
        { type: 'image/jpeg', quality: PRIMARY_JPEG_QUALITY },
        { type: 'image/jpeg', quality: FALLBACK_JPEG_QUALITY },
      ]);
      expect(mock.revokeObjectURL).toHaveBeenCalledWith('blob:mock-image-url');
    } finally {
      mock.restore();
    }
  });

  it('throws clear Arabic error and still revokes object URL when image remains too large after pass 2', async () => {
    const mock = mockImageEnvironment({
      naturalWidth: 3000,
      naturalHeight: 3000,
      toDataURL: () => `data:image/jpeg;base64,${'A'.repeat(HARD_BASE64_LIMIT_BYTES + 100)}`,
    });

    try {
      const file = new File(['huge'], 'huge.jpg', { type: 'image/jpeg' });
      expect(HARD_BASE64_LIMIT_BYTES).toBe(3_500_000);
      await expect(compressImageFile(file)).rejects.toThrow(
        'حجم الصورة كبير جداً حتى بعد الضغط',
      );
      expect(mock.revokeObjectURL).toHaveBeenCalledWith('blob:mock-image-url');
    } finally {
      mock.restore();
    }
  });

  it('handles empty MIME type gracefully by extension and rejects non-JPEG canvas output', async () => {
    const emptyMimePdf = new File(['%PDF'], 'book.pdf', { type: '' });
    await expect(compressImageFile(emptyMimePdf)).rejects.toThrow(
      'يرجى اختيار ملف صورة صالح',
    );

    const mock = mockImageEnvironment({
      naturalWidth: 800,
      naturalHeight: 600,
      toDataURL: () => 'data:image/jpeg;base64,QUJDRA==',
    });

    try {
      const emptyMimeJpg = new File(['jpeg-bytes'], 'camera.JPG', { type: '' });
      const result = await compressImageFile(emptyMimeJpg);
      expect(result.mimeType).toBe('image/jpeg');
      expect(result.base64).toBe('QUJDRA==');
    } finally {
      mock.restore();
    }

    const pngFallbackMock = mockImageEnvironment({
      naturalWidth: 800,
      naturalHeight: 600,
      toDataURL: () => 'data:image/png;base64,QUJDRA==',
    });

    try {
      const file = new File(['raw'], 'page.jpg', { type: 'image/jpeg' });
      await expect(compressImageFile(file)).rejects.toThrow(
        'تعذّر ضغط الصورة بصيغة JPEG قبل الإرسال',
      );
      expect(pngFallbackMock.revokeObjectURL).toHaveBeenCalledWith(
        'blob:mock-image-url',
      );
    } finally {
      pngFallbackMock.restore();
    }
  });
});
