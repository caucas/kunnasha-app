// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GEMINI_MODEL,
  ExtractError,
  extractFawaid,
  MAX_EXTRACT_TEXT_LENGTH,
  MAX_IMAGE_BASE64_BYTES,
  sanitizeExtractResponse,
  sanitizeLogMessage,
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

  it('defaults to gemini-3.5-flash-lite, trims GEMINI_MODEL and GEMINI_API_KEY env vars, omits thinkingConfig, and enforces server timeout with 504', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const validated = validateExtractRequest({ mode: 'text', text: 'فائدة نافعة.' });

    const prevModel = process.env.GEMINI_MODEL;
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;

    try {
      expect(DEFAULT_GEMINI_MODEL).toBe('gemini-3.5-flash-lite');

      const { client: defaultClient, spy: defaultSpy } = createMockGeminiClient(
        async () => ({
          text: JSON.stringify({
            drafts: [
              { title: 'عنوان', content: 'محتوى', category: 'نحو', tags: ['نحو'] },
            ],
          }),
        }),
      );
      await extractFawaid(validated, { client: defaultClient });
      const defaultArgs = defaultSpy.mock.calls[0]?.[0] as GeminiGenerateContentParams;
      expect(defaultArgs.model).toBe('gemini-3.5-flash-lite');
      expect('thinkingConfig' in defaultArgs.config).toBe(false);
      expect(defaultArgs.config.httpOptions?.timeout).toBe(50_000);
      expect(defaultArgs.config.abortSignal).toBeInstanceOf(AbortSignal);

      // Trims whitespace around GEMINI_MODEL override and never passes thinkingConfig even for 2.5 models
      process.env.GEMINI_MODEL = '  gemini-2.5-flash \n';
      const { client: overrideClient, spy: overrideSpy } = createMockGeminiClient(
        async () => ({
          text: JSON.stringify({
            drafts: [
              { title: 'عنوان', content: 'محتوى', category: 'نحو', tags: ['نحو'] },
            ],
          }),
        }),
      );
      await extractFawaid(validated, { client: overrideClient });
      const overrideArgs = overrideSpy.mock.calls[0]?.[0] as GeminiGenerateContentParams;
      expect(overrideArgs.model).toBe('gemini-2.5-flash');
      expect('thinkingConfig' in overrideArgs.config).toBe(false);

      // Whitespace-only GEMINI_MODEL falls back to default, and whitespace-only GEMINI_API_KEY triggers 503
      process.env.GEMINI_MODEL = '   \t ';
      process.env.GEMINI_API_KEY = '   \n  ';
      await expect(extractFawaid(validated)).rejects.toMatchObject({ status: 503 });

      // Enforces server timeout with 504 and logs structured timeout stage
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
      expect(errorSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          stage: 'timeout',
          model: 'gemini-3.5-flash-lite',
          status: 504,
        }),
      );
    } finally {
      errorSpy.mockRestore();
      if (prevModel === undefined) {
        delete process.env.GEMINI_MODEL;
      } else {
        process.env.GEMINI_MODEL = prevModel;
      }
      if (prevKey === undefined) {
        delete process.env.GEMINI_API_KEY;
      } else {
        process.env.GEMINI_API_KEY = prevKey;
      }
    }
  });

  it('logs structured failures across sdk_call, json_parse, and schema_validation without leaking API key, imageBase64, or user text', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const secretKey = 'AIzaSyTestSecretKey9876543210';
    const userSecretText = 'نص شخصي سري للغاية لا يجوز تسجيله في السجلات';

    try {
      const textInput = validateExtractRequest({
        mode: 'text',
        text: userSecretText,
      });

      const { client: leakingSdkClient } = createMockGeminiClient(async () => {
        throw Object.assign(
          new Error(
            `Upstream rejected request?key=${secretKey} while reading "${userSecretText}"`,
          ),
          { status: 400, code: 'INVALID_ARGUMENT' },
        );
      });

      await expect(
        extractFawaid(textInput, {
          client: leakingSdkClient,
          apiKey: `  ${secretKey}  `,
          model: '  gemini-3.5-flash-lite  ',
        }),
      ).rejects.toMatchObject({ status: 502 });

      const sdkLog = errorSpy.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(Object.keys(sdkLog).sort()).toEqual([
        'code',
        'message',
        'model',
        'stage',
        'status',
      ]);
      expect(sdkLog).toMatchObject({
        stage: 'sdk_call',
        model: 'gemini-3.5-flash-lite',
        status: 400,
        code: 'INVALID_ARGUMENT',
      });
      const sdkSerialized = JSON.stringify(sdkLog);
      expect(sdkSerialized).not.toContain(secretKey);
      expect(sdkSerialized).not.toContain(userSecretText);

      // Image failure must never leak imageBase64
      const imageInput = validateExtractRequest({
        mode: 'image',
        mimeType: 'image/jpeg',
        imageBase64: VALID_BASE64,
      });
      const { client: imageFailClient } = createMockGeminiClient(async () => {
        throw Object.assign(new Error(`Bad inline data: ${VALID_BASE64}`), {
          status: 500,
          code: 'INTERNAL',
        });
      });

      await expect(
        extractFawaid(imageInput, { client: imageFailClient, apiKey: secretKey }),
      ).rejects.toMatchObject({ status: 502 });

      const imageLog = errorSpy.mock.calls[1]?.[0] as Record<string, unknown>;
      expect(JSON.stringify(imageLog)).not.toContain(VALID_BASE64);
      expect(JSON.stringify(imageLog)).not.toContain(secretKey);

      // json_parse failure
      const { client: badJsonClient } = createMockGeminiClient(async () => ({
        text: `{not-json ${userSecretText}`,
      }));
      await expect(
        extractFawaid(textInput, { client: badJsonClient }),
      ).rejects.toMatchObject({ status: 502 });

      const jsonParseLog = errorSpy.mock.calls[2]?.[0] as Record<string, unknown>;
      expect(jsonParseLog).toMatchObject({
        stage: 'json_parse',
        model: 'gemini-3.5-flash-lite',
        status: 502,
        code: 'JSON_PARSE_ERROR',
      });
      expect(JSON.stringify(jsonParseLog)).not.toContain(userSecretText);

      // schema_validation failure
      const { client: badSchemaClient } = createMockGeminiClient(async () => ({
        text: JSON.stringify({ wrong: userSecretText }),
      }));
      await expect(
        extractFawaid(textInput, { client: badSchemaClient }),
      ).rejects.toMatchObject({ status: 502 });

      const schemaLog = errorSpy.mock.calls[3]?.[0] as Record<string, unknown>;
      expect(schemaLog).toMatchObject({
        stage: 'schema_validation',
        model: 'gemini-3.5-flash-lite',
        status: 502,
        code: 'INVALID_DRAFTS_FIELD',
      });
      expect(JSON.stringify(schemaLog)).not.toContain(userSecretText);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('redacts multiline user text, JSON-escaped newlines, >=24-char fragments, raw base64 snippets, and auth headers', async () => {
    const multilineText =
      'السطر الأول السري جداً من دفتر الطالب الشخصي الخاص\nالسطر الثاني يحتوي على ملاحظات خاصة لا يجوز تسريبها';
    const rawBase64Full = Buffer.from('kunnasha-page-photo-binary-payload-'.repeat(12)).toString(
      'base64',
    );
    const truncatedRawBase64 = rawBase64Full.slice(12, 108); // 96 chars, no data: prefix

    // 1. Multiline text echoed verbatim (newlines collapsed in cleaned message)
    const multilineRedacted = sanitizeLogMessage(
      `Upstream failed while processing:\n${multilineText}`,
      [multilineText],
    );
    expect(multilineRedacted).not.toContain('السطر الأول السري');
    expect(multilineRedacted).not.toContain('السطر الثاني يحتوي');
    expect(multilineRedacted).toContain('[REDACTED]');

    // 2. JSON-escaped newline form (`\\n`) echoed inside serialized JSON API error
    const jsonEscapedEcho = `{"error":{"message":"Invalid prompt: ${multilineText.replace(/\n/g, '\\n')}"}}`;
    const jsonRedacted = sanitizeLogMessage(jsonEscapedEcho, [multilineText]);
    expect(jsonRedacted).not.toContain('السطر الأول السري');
    expect(jsonRedacted).not.toContain('السطر الثاني يحتوي');
    expect(jsonRedacted).toContain('[REDACTED]');

    // 3. Partial >=24-char fragment quoted from one line of user text
    const partialFragment = 'السطر الأول السري جداً من دفتر الطالب';
    const fragmentRedacted = sanitizeLogMessage(
      `Rejected snippet: "${partialFragment}" due to policy`,
      [multilineText],
    );
    expect(fragmentRedacted).not.toContain('السطر الأول السري');
    expect(fragmentRedacted).toContain('[REDACTED]');

    // 4. Truncated raw base64 snippet without data:image/... prefix
    const rawBase64Redacted = sanitizeLogMessage(
      `Invalid inlineData payload near ${truncatedRawBase64} at offset 0`,
      [rawBase64Full],
    );
    expect(rawBase64Redacted).not.toContain(truncatedRawBase64.slice(0, 20));
    expect(rawBase64Redacted).toContain('[REDACTED_BASE64]');

    // Also redacted even when not passed in sensitiveValues
    const standaloneBase64Redacted = sanitizeLogMessage(
      `Payload rejected: ${truncatedRawBase64}`,
    );
    expect(standaloneBase64Redacted).not.toContain(truncatedRawBase64.slice(0, 20));
    expect(standaloneBase64Redacted).toContain('[REDACTED_BASE64]');

    // 5. x-goog-api-key and Authorization: Bearer headers
    const headersRedacted = sanitizeLogMessage(
      'HTTP 401 failed with x-goog-api-key: custom-non-aiza-secret-999 and Authorization: Bearer ya29.super-secret-oauth-token',
    );
    expect(headersRedacted).not.toContain('custom-non-aiza-secret-999');
    expect(headersRedacted).not.toContain('ya29.super-secret-oauth-token');
    expect(headersRedacted).toContain('x-goog-api-key: [REDACTED]');
    expect(headersRedacted).toContain('Authorization: Bearer [REDACTED]');

    // 6. End-to-end extractFawaid failure with multiline text & truncated raw base64 never leaks to console.error
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const textReq = validateExtractRequest({ mode: 'text', text: multilineText });
      const { client: multilineClient } = createMockGeminiClient(async () => {
        throw Object.assign(
          new Error(
            `Upstream rejected x-goog-api-key: hidden-header-key-123 for:\n${multilineText}`,
          ),
          { status: 400, code: 'INVALID_ARGUMENT' },
        );
      });
      await expect(
        extractFawaid(textReq, { client: multilineClient }),
      ).rejects.toMatchObject({ status: 502 });

      const textLogStr = JSON.stringify(errorSpy.mock.calls[0]?.[0]);
      expect(textLogStr).not.toContain('السطر الأول السري');
      expect(textLogStr).not.toContain('السطر الثاني يحتوي');
      expect(textLogStr).not.toContain('hidden-header-key-123');

      const imgReq = validateExtractRequest({
        mode: 'image',
        mimeType: 'image/jpeg',
        imageBase64: rawBase64Full,
      });
      const { client: imgClient } = createMockGeminiClient(async () => {
        throw Object.assign(
          new Error(
            `Authorization: Bearer secret-bearer-987654321 invalid image ${truncatedRawBase64}`,
          ),
          { status: 400, code: 'INVALID_ARGUMENT' },
        );
      });
      await expect(
        extractFawaid(imgReq, { client: imgClient }),
      ).rejects.toMatchObject({ status: 502 });

      const imgLogStr = JSON.stringify(errorSpy.mock.calls[1]?.[0]);
      expect(imgLogStr).not.toContain(truncatedRawBase64.slice(0, 20));
      expect(imgLogStr).not.toContain('secret-bearer-987654321');
    } finally {
      errorSpy.mockRestore();
    }
  });
});
