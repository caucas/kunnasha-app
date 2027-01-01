import { describe, expect, it, vi } from 'vitest';
import type { Faida } from '../types/faida';
import {
  canvasToPngBlob,
  PNG_CARD_MAX_HEIGHT,
  PNG_CARD_MIN_HEIGHT,
  PNG_CARD_WIDTH,
  renderFaidaCardToCanvas,
  splitArabicClusters,
  truncateWrappedLines,
  wrapCanvasText,
} from './exportPng';

interface RecordedCanvasContext {
  ctx: CanvasRenderingContext2D;
  drawnTexts: string[];
  fillStyles: string[];
  directions: string[];
  textAligns: string[];
  textBaselines: string[];
}

function createMockCanvasContext(charWidth = 18): RecordedCanvasContext {
  const drawnTexts: string[] = [];
  const fillStyles: string[] = [];
  const directions: string[] = [];
  const textAligns: string[] = [];
  const textBaselines: string[] = [];

  let currentFillStyle = '';
  let currentDirection = 'ltr';
  let currentTextAlign = 'start';
  let currentTextBaseline = 'alphabetic';

  const mock = {
    font: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    get fillStyle() {
      return currentFillStyle;
    },
    set fillStyle(val: string) {
      currentFillStyle = val;
      fillStyles.push(val);
    },
    get direction() {
      return currentDirection;
    },
    set direction(val: string) {
      currentDirection = val;
      directions.push(val);
    },
    get textAlign() {
      return currentTextAlign;
    },
    set textAlign(val: string) {
      currentTextAlign = val;
      textAligns.push(val);
    },
    get textBaseline() {
      return currentTextBaseline;
    },
    set textBaseline(val: string) {
      currentTextBaseline = val;
      textBaselines.push(val);
    },
    measureText: vi.fn((text: string) => ({
      width: splitArabicClusters(text).length * charWidth,
    })),
    fillRect: vi.fn(),
    fillText: vi.fn((text: string) => {
      drawnTexts.push(text);
    }),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arcTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
  };

  return {
    ctx: mock as unknown as CanvasRenderingContext2D,
    drawnTexts,
    fillStyles,
    directions,
    textAligns,
    textBaselines,
  };
}

function createFakeCanvas(
  ctx: CanvasRenderingContext2D,
  toBlobImpl?: HTMLCanvasElement['toBlob'],
): HTMLCanvasElement {
  return {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
    toBlob:
      toBlobImpl ??
      vi.fn((cb: BlobCallback) => {
        cb(new Blob(['png-bytes'], { type: 'image/png' }));
      }),
  } as unknown as HTMLCanvasElement;
}

const SAMPLE_FAIDA: Faida = {
  id: 'f_20261231_png1',
  title: 'ضابِطُ الإعرابِ التقديريِّ في الأسماءِ والأفعالِ',
  content:
    'تُقدَّرُ الحركاتُ الثلاثُ جميعُها على الاسمِ المقصورِ مثلَ «الفَتَى» للتعذُّرِ.\nوتَظهرُ الفتحةُ على الاسمِ المنقوصِ لخِفَّتِها.',
  comment: 'خلاصة نافعة للتمييز السريع بين التعذُّر والثِّقَل.',
  category: 'نحو',
  book: 'متممة الآجرومية',
  author: 'شمس الدين الحطّاب',
  sourceRef: 'ص ١٩',
  tags: ['النحو', 'المقصور'],
  favorite: true,
  createdAt: '2026-12-31T08:15:00.000Z',
  updatedAt: '2026-12-31T08:15:00.000Z',
};

describe('src/utils/exportPng', () => {
  it('wraps Arabic paragraphs cleanly, preserves diacritics on long words, and truncates safely with ellipsis', () => {
    const { ctx } = createMockCanvasContext(20);

    const wrapped = wrapCanvasText(
      ctx,
      'السطرُ الأولُ طويلٌ قليلاً ليتمَّ لفُّهُ على أكثرَ من سطرٍ.\nالفقرةُ الثَّانيةُ.',
      340,
    );
    expect(wrapped.length).toBeGreaterThanOrEqual(3);
    expect(wrapped.some((line) => line.paragraphEnd)).toBe(true);
    expect(wrapped[wrapped.length - 1]?.text).toBe('الفقرةُ الثَّانيةُ.');

    // Super-long vocalized unbroken token must split only between letter+tashkeel clusters
    const longToken = 'مُستَخرَجاتُهُمُالمُتَواصِلَةُ'.repeat(3);
    const longWrapped = wrapCanvasText(ctx, longToken, 160);
    expect(longWrapped.length).toBeGreaterThan(2);
    for (const line of longWrapped) {
      // No line may start with a lone combining diacritic
      expect(/^[\u064B-\u065F\u0670\u06D6-\u06ED]/.test(line.text)).toBe(false);
    }

    const truncated = truncateWrappedLines(ctx, wrapped, 2, 260);
    expect(truncated).toHaveLength(2);
    expect(truncated[1]?.text.endsWith('…')).toBe(true);
  });

  it('awaits document.fonts.ready and fonts.load, enforces RTL alignment, and renders all 3 bookish styles', async () => {
    const loadSpy = vi.fn(async () => []);
    const readyPromise = Promise.resolve();
    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');

    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        ready: readyPromise,
        load: loadSpy,
      },
    });

    try {
      const styleExpectations = [
        { style: 'classic' as const, bg: '#FAF8F3' },
        { style: 'night' as const, bg: '#141412' },
        { style: 'emerald' as const, bg: '#102E24' },
      ];

      for (const { style, bg } of styleExpectations) {
        const recorded = createMockCanvasContext(18);
        const canvas = createFakeCanvas(recorded.ctx);

        await renderFaidaCardToCanvas(SAMPLE_FAIDA, { style, canvas });

        expect(canvas.width).toBe(PNG_CARD_WIDTH);
        expect(canvas.height).toBeGreaterThanOrEqual(PNG_CARD_MIN_HEIGHT);
        expect(canvas.height).toBeLessThanOrEqual(PNG_CARD_MAX_HEIGHT);
        expect(recorded.directions).toContain('rtl');
        expect(recorded.textAligns).toContain('right');
        expect(recorded.textBaselines).toContain('alphabetic');
        expect(recorded.fillStyles).toContain(bg);
        expect(recorded.drawnTexts).toContain(SAMPLE_FAIDA.category);
        expect(recorded.drawnTexts).toContain('كُنّاشة الفوائد');
        expect(recorded.drawnTexts.join(' ')).toContain('تعليقي');
        expect(recorded.drawnTexts.join(' ')).toContain('متممة الآجرومية');
      }

      expect(loadSpy).toHaveBeenCalledWith(
        expect.stringContaining('Amiri'),
        expect.any(String),
      );
      expect(loadSpy).toHaveBeenCalledWith(
        expect.stringContaining('IBM Plex Sans Arabic'),
        expect.any(String),
      );
    } finally {
      if (originalFonts) {
        Object.defineProperty(document, 'fonts', originalFonts);
      } else {
        delete (document as unknown as Record<string, unknown>).fonts;
      }
    }
  });

  it('respects includeComment option, handles missing document.fonts, and grows/caps height for very long text', async () => {
    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: undefined,
    });

    try {
      const noCommentRec = createMockCanvasContext(18);
      const noCommentCanvas = createFakeCanvas(noCommentRec.ctx);
      await renderFaidaCardToCanvas(SAMPLE_FAIDA, {
        includeComment: false,
        canvas: noCommentCanvas,
      });
      expect(noCommentRec.drawnTexts).not.toContain('تعليقي');

      const hugeFaida: Faida = {
        ...SAMPLE_FAIDA,
        content: Array.from(
          { length: 45 },
          (_, i) =>
            `فقرةٌ علميَّةٌ رقم ${i + 1}: تُقدَّرُ الحركاتُ على المقصورِ وتظهرُ الفتحةُ على المنقوصِ لخِفَّتِها.`,
        ).join('\n'),
      };

      const longRec = createMockCanvasContext(18);
      const longCanvas = createFakeCanvas(longRec.ctx);
      await renderFaidaCardToCanvas(hugeFaida, {
        includeComment: true,
        canvas: longCanvas,
      });
      expect(longCanvas.height).toBeGreaterThan(PNG_CARD_MIN_HEIGHT);
      expect(longCanvas.height).toBeLessThanOrEqual(PNG_CARD_MAX_HEIGHT);
      expect(longRec.drawnTexts.some((text) => text.endsWith('…'))).toBe(true);
    } finally {
      if (originalFonts) {
        Object.defineProperty(document, 'fonts', originalFonts);
      }
    }
  });

  it('resolves PNG Blob from canvasToPngBlob and throws clear Arabic error when toBlob returns null', async () => {
    const { ctx } = createMockCanvasContext();
    const okCanvas = createFakeCanvas(ctx);
    const blob = await canvasToPngBlob(okCanvas);
    expect(blob.type).toBe('image/png');

    const nullCanvas = createFakeCanvas(
      ctx,
      vi.fn((cb: BlobCallback) => cb(null)),
    );
    await expect(canvasToPngBlob(nullCanvas)).rejects.toThrow(
      'تعذّر تحويل البطاقة إلى صورة PNG',
    );
  });

  it('sets ctx.direction to rtl before Pass 1 measurements and reserves dynamic width for wide fallback brand metrics', async () => {
    const recorded = createMockCanvasContext(26); // Wide fallback font: brandLabel ('كُنّاشة الفوائد') > 240px
    let directionAtFirstMeasure: string | null = null;
    const origMeasure = recorded.ctx.measureText;
    recorded.ctx.measureText = vi.fn((text: string) => {
      if (directionAtFirstMeasure === null) {
        directionAtFirstMeasure = recorded.ctx.direction;
      }
      return origMeasure(text);
    });

    const canvas = createFakeCanvas(recorded.ctx);
    const wideSourceFaida: Faida = {
      ...SAMPLE_FAIDA,
      book: 'كتاب طويل العنوان جداً في أصول الفقه واللغة العربية المعاصرة',
    };

    await renderFaidaCardToCanvas(wideSourceFaida, { canvas });

    expect(directionAtFirstMeasure).toBe('rtl');
    // Book line should wrap/truncate cleanly within dynamically reduced sourceMaxWidth
    const drawnBookLines = recorded.drawnTexts.filter((t) => t.includes('كتاب'));
    expect(drawnBookLines.length).toBeGreaterThan(0);
    for (const line of drawnBookLines) {
      expect(recorded.ctx.measureText(line).width).toBeLessThanOrEqual(
        PNG_CARD_WIDTH - 200 - (Math.ceil(recorded.ctx.measureText('كُنّاشة الفوائد').width) + 48),
      );
    }
  });
});
