// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GEMINI_MODEL,
  ExtractError,
  extractFawaid,
  MAX_EXTRACT_TEXT_LENGTH,
  MAX_IMAGE_BASE64_BYTES,
  sanitizeExtractResponse,
  validateExtractRequest,
  type GeminiClientLike,
  type GeminiGenerateContentParams,
} from './extract.js';
import { MAX_META_FIELD_LENGTH, MAX_TITLE_LENGTH } from './faida.js';

const VALID_BASE64 = Buffer.from('fake-jpeg-bytes-for-unit-test').toString('base64');

function createMockGeminiClient(
  impl: (params: GeminiGenerateContentParams) => Promise<{ text?: string | null }>,
): { client: GeminiClientLike; spy: ReturnType<typeof vi.fn> } {
  const spy = vi.fn(impl);
  return {
    client: {
      models: {
        generateContent: spy,
      },
    },
    spy,
  };
}

describe('api/_lib/extract — validateExtractRequest', () => {
  it('validates image mode, strips data URL prefix, and rejects unsupported MIME types or oversized payloads', () => {
    const valid = validateExtractRequest({
      mode: 'image',
      mimeType: 'image/jpeg',
      imageBase64: `data:image/jpeg;base64,${VALID_BASE64}`,
      sourceHint: { book: '  متممة الآجرومية ', author: ' الحطّاب ', sourceRef: 'ص ١٩' },
    });

    expect(valid).toEqual({
      mode: 'image',
      mimeType: 'image/jpeg',
      imageBase64: VALID_BASE64,
      sourceHint: {
        book: 'متممة الآجرومية',
        author: 'الحطّاب',
        sourceRef: 'ص ١٩',
      },
    });

    expect(() =>
      validateExtractRequest({
        mode: 'image',
        mimeType: 'image/svg+xml',
        imageBase64: VALID_BASE64,
      }),
    ).toThrow(ExtractError);

    try {
      validateExtractRequest({
        mode: 'image',
        mimeType: 'image/png',
        imageBase64: 'A'.repeat(MAX_IMAGE_BASE64_BYTES + 4),
      });
      expect.unreachable('should have thrown 413');
    } catch (err) {
      expect(err).toBeInstanceOf(ExtractError);
      expect((err as ExtractError).status).toBe(413);
    }

    try {
      validateExtractRequest({
        mode: 'image',
        mimeType: 'image/webp',
        imageBase64: 'not-valid-base64!!!',
      });
      expect.unreachable('should have thrown 400');
    } catch (err) {
      expect(err).toBeInstanceOf(ExtractError);
      expect((err as ExtractError).status).toBe(400);
    }
  });

  it('validates text mode and rejects empty or oversized text', () => {
    const valid = validateExtractRequest({
      mode: 'text',
      text: '  ضابِطٌ نَحويٌّ نافِعٌ.  ',
    });
    expect(valid).toEqual({
      mode: 'text',
      text: 'ضابِطٌ نَحويٌّ نافِعٌ.',
    });

    try {
      validateExtractRequest({ mode: 'text', text: '   ' });
      expect.unreachable('should have thrown 400');
    } catch (err) {
      expect(err).toBeInstanceOf(ExtractError);
      expect((err as ExtractError).status).toBe(400);
    }

    try {
      validateExtractRequest({
        mode: 'text',
        text: 'أ'.repeat(MAX_EXTRACT_TEXT_LENGTH + 1),
      });
      expect.unreachable('should have thrown 413');
    } catch (err) {
      expect(err).toBeInstanceOf(ExtractError);
      expect((err as ExtractError).status).toBe(413);
    }

    expect(() => validateExtractRequest({ mode: 'audio' })).toThrow(ExtractError);
  });
});

describe('api/_lib/extract — Gemini structured extraction & sanitization', () => {
  it('extracts a single vocalized draft from text using strict JSON Schema and applies sourceHint', async () => {
    const { client, spy } = createMockGeminiClient(async () => ({
      text: JSON.stringify({
        drafts: [
          {
            title: 'ضابطُ الفاعلِ في الجُملةِ الفِعليَّةِ',
            content: 'الفاعلُ اسمٌ مرفوعٌ تقدَّمَهُ فعلٌ تامٌّ مبنيٌّ للمعلومِ.',
            category: 'نحو',
            tags: ['#النحو', 'الفاعل', '#النحو'],
            sourceRef: 'ص ٣٤',
          },
        ],
      }),
    }));

    const validated = validateExtractRequest({
      mode: 'text',
      text: 'الفاعل اسم مرفوع تقدمه فعل تام مبني للمعلوم.',
      sourceHint: {
        book: 'متممة الآجرومية',
        author: 'شمس الدين الحطّاب',
        sourceRef: 'ص ٣٠',
      },
    });

    const result = await extractFawaid(validated, { client });

    expect(spy).toHaveBeenCalledTimes(1);
    const callArgs = spy.mock.calls[0]?.[0] as GeminiGenerateContentParams;
    expect(callArgs.model).toBe(DEFAULT_GEMINI_MODEL);
    expect(callArgs.config.responseMimeType).toBe('application/json');
    expect(callArgs.config.responseSchema).toBeDefined();

    // Respects AI-extracted more specific page while filling book & author from sourceHint
    expect(result.drafts).toEqual([
      {
        title: 'ضابطُ الفاعلِ في الجُملةِ الفِعليَّةِ',
        content: 'الفاعلُ اسمٌ مرفوعٌ تقدَّمَهُ فعلٌ تامٌّ مبنيٌّ للمعلومِ.',
        category: 'نحو',
        book: 'متممة الآجرومية',
        author: 'شمس الدين الحطّاب',
        sourceRef: 'ص ٣٤',
        tags: ['النحو', 'الفاعل'],
      },
    ]);
    expect(result.warning).toBeUndefined();
  });

  it('extracts multiple drafts from image, falls back unknown category to متفرقات, caps drafts at 5, and bounds field lengths', async () => {
    const rawDrafts = Array.from({ length: 7 }, (_, idx) => ({
      title: `${'ع'.repeat(MAX_TITLE_LENGTH + 20)} ${idx}`,
      content: `نص الفائدة رقم ${idx + 1}`,
      category: idx === 0 ? 'تصنيف غير موجود' : 'فقه',
      book: 'ك'.repeat(MAX_META_FIELD_LENGTH + 10),
      tags: ['#وسم١', 'وسم٢', '#وسم١', 'وسم٣', 'وسم٤', 'وسم٥', 'وسم٦'],
    }));

    const { client, spy } = createMockGeminiClient(async () => ({
      text: JSON.stringify({ drafts: rawDrafts }),
    }));

    const validated = validateExtractRequest({
      mode: 'image',
      mimeType: 'image/jpeg',
      imageBase64: VALID_BASE64,
    });

    const result = await extractFawaid(validated, {
      client,
      model: 'gemini-2.5-pro',
    });

    const callArgs = spy.mock.calls[0]?.[0] as GeminiGenerateContentParams;
    expect(callArgs.model).toBe('gemini-2.5-pro');
    expect(callArgs.contents[0]).toEqual({
      inlineData: {
        mimeType: 'image/jpeg',
        data: VALID_BASE64,
      },
    });

    expect(result.drafts).toHaveLength(5);
    expect(result.drafts[0]?.category).toBe('متفرقات');
    expect(result.drafts[0]?.title.length).toBeLessThanOrEqual(MAX_TITLE_LENGTH);
    expect(result.drafts[0]?.book?.length).toBeLessThanOrEqual(MAX_META_FIELD_LENGTH);
    expect(result.drafts[0]?.tags).toEqual(['وسم١', 'وسم٢', 'وسم٣', 'وسم٤', 'وسم٥']);
  });

  it('returns empty drafts with Arabic warning when image is unreadable', async () => {
    const { client } = createMockGeminiClient(async () => ({
      text: JSON.stringify({
        drafts: [],
        warning: 'الصورة غير واضحة ولا تحتوي على نص مقروء.',
      }),
    }));

    const validated = validateExtractRequest({
      mode: 'image',
      mimeType: 'image/png',
      imageBase64: VALID_BASE64,
    });

    const result = await extractFawaid(validated, { client });
    expect(result).toEqual({
      drafts: [],
      warning: 'الصورة غير واضحة ولا تحتوي على نص مقروء.',
    });
  });

  it('maps 429 rate limits, 504 timeouts, malformed JSON, and missing API keys cleanly', async () => {
    const validated = validateExtractRequest({ mode: 'text', text: 'فائدة قصيرة.' });

    const { client: rateLimitClient } = createMockGeminiClient(async () => {
      throw Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 });
    });
    await expect(
      extractFawaid(validated, { client: rateLimitClient }),
    ).rejects.toMatchObject({ status: 429 });

    const { client: timeoutClient } = createMockGeminiClient(async () => {
      const err = new Error('DEADLINE_EXCEEDED');
      err.name = 'AbortError';
      throw err;
    });
    await expect(
      extractFawaid(validated, { client: timeoutClient }),
    ).rejects.toMatchObject({ status: 504 });

    const { client: networkClient } = createMockGeminiClient(async () => {
      throw new Error('ECONNRESET');
    });
    await expect(
      extractFawaid(validated, { client: networkClient }),
    ).rejects.toMatchObject({ status: 502 });

    expect(() => sanitizeExtractResponse('{bad-json')).toThrow(ExtractError);

    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      await expect(extractFawaid(validated)).rejects.toMatchObject({ status: 503 });
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      }
    }
  });

  it('rejects schema-violating responses ({}, { drafts: null }, all-invalid drafts) with 502', () => {
    for (const payload of [
      '{}',
      JSON.stringify({ drafts: null }),
      JSON.stringify({ drafts: 'not-an-array' }),
      JSON.stringify({ drafts: [{ title: '', content: '' }, { foo: 'bar' }, 'bad'] }),
    ]) {
      try {
        sanitizeExtractResponse(payload);
        expect.unreachable(`expected 502 for ${payload}`);
      } catch (err) {
        expect(err).toBeInstanceOf(ExtractError);
        expect((err as ExtractError).status).toBe(502);
      }
    }
  });

  it('sets thinkingBudget: 0 for gemini-2.5* models, omits it for older models, and enforces server timeout with 504', async () => {
    const validated = validateExtractRequest({ mode: 'text', text: 'فائدة نافعة.' });

    const { client: flashClient, spy: flashSpy } = createMockGeminiClient(async () => ({
      text: JSON.stringify({
        drafts: [
          { title: 'عنوان', content: 'محتوى', category: 'نحو', tags: ['نحو'] },
        ],
      }),
    }));
    await extractFawaid(validated, { client: flashClient });
    const flashArgs = flashSpy.mock.calls[0]?.[0] as GeminiGenerateContentParams;
    expect(flashArgs.config.thinkingConfig).toEqual({ thinkingBudget: 0 });
    expect(flashArgs.config.httpOptions?.timeout).toBe(50_000);
    expect(flashArgs.config.abortSignal).toBeInstanceOf(AbortSignal);

    const { client: legacyClient, spy: legacySpy } = createMockGeminiClient(async () => ({
      text: JSON.stringify({
        drafts: [
          { title: 'عنوان', content: 'محتوى', category: 'نحو', tags: ['نحو'] },
        ],
      }),
    }));
    await extractFawaid(validated, { client: legacyClient, model: 'gemini-2.0-flash' });
    const legacyArgs = legacySpy.mock.calls[0]?.[0] as GeminiGenerateContentParams;
    expect(legacyArgs.config.thinkingConfig).toBeUndefined();

    let capturedSignal: AbortSignal | undefined;
    const { client: hangingClient } = createMockGeminiClient(
      (params) =>
        new Promise((_resolve, reject) => {
          capturedSignal = params.config.abortSignal;
          params.config.abortSignal?.addEventListener('abort', () => {
            reject(params.config.abortSignal?.reason ?? new Error('aborted'));
          });
        }),
    );

    await expect(
      extractFawaid(validated, { client: hangingClient, timeoutMs: 25 }),
    ).rejects.toMatchObject({ status: 504 });
    expect(capturedSignal?.aborted).toBe(true);
  });
});
