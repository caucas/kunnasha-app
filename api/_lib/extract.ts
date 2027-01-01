import { GoogleGenAI, Type, type Schema } from '@google/genai';
import {
  CATEGORIES,
  isValidCategory,
  MAX_COMMENT_LENGTH,
  MAX_CONTENT_LENGTH,
  MAX_META_FIELD_LENGTH,
  MAX_TAG_LENGTH,
  MAX_TITLE_LENGTH,
  type Category,
} from './faida.js';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_REQUEST_TIMEOUT_MS = 50_000;
export const MAX_IMAGE_BASE64_BYTES = 4_000_000;
export const MAX_EXTRACT_TEXT_LENGTH = 20_000;
export const MAX_EXTRACTED_DRAFTS = 5;
export const MAX_DRAFT_TAGS = 5;
export const MAX_WARNING_LENGTH = 500;

export type ExtractFailureStage =
  | 'sdk_call'
  | 'json_parse'
  | 'schema_validation'
  | 'timeout';

export interface ExtractErrorLogEntry {
  stage: ExtractFailureStage;
  model: string;
  status: number | null;
  code: string | number | null;
  message: string;
}

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type ExtractImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export interface ExtractSourceHint {
  book?: string;
  author?: string;
  sourceRef?: string;
}

export interface ValidatedImageExtractRequest {
  mode: 'image';
  imageBase64: string;
  mimeType: ExtractImageMimeType;
  sourceHint?: ExtractSourceHint;
}

export interface ValidatedTextExtractRequest {
  mode: 'text';
  text: string;
  sourceHint?: ExtractSourceHint;
}

export type ValidatedExtractRequest =
  | ValidatedImageExtractRequest
  | ValidatedTextExtractRequest;

export interface ExtractedFaidaDraft {
  title: string;
  content: string;
  category: Category;
  book?: string;
  author?: string;
  sourceRef?: string;
  tags: string[];
  comment?: string;
}

export interface ExtractResult {
  drafts: ExtractedFaidaDraft[];
  warning?: string;
}

export interface GeminiGenerateContentParams {
  model: string;
  contents: Array<
    | { text: string }
    | { inlineData: { mimeType: ExtractImageMimeType; data: string } }
  >;
  config: {
    systemInstruction: string;
    responseMimeType: 'application/json';
    responseSchema: Schema;
    temperature?: number;
    abortSignal?: AbortSignal;
    httpOptions?: {
      timeout: number;
    };
  };
}

export interface GeminiClientLike {
  models: {
    generateContent: (
      params: GeminiGenerateContentParams,
    ) => Promise<{ text?: string | null }>;
  };
}

export interface ExtractErrorMeta {
  stage?: ExtractFailureStage;
  code?: string | number | null;
  logMessage?: string;
}

export class ExtractError extends Error {
  readonly status: number;
  readonly stage?: ExtractFailureStage;
  readonly code?: string | number | null;
  readonly logMessage?: string;

  constructor(status: number, message: string, meta?: ExtractErrorMeta) {
    super(message);
    this.name = 'ExtractError';
    this.status = status;
    this.stage = meta?.stage;
    this.code = meta?.code;
    this.logMessage = meta?.logMessage;
  }
}

const DATA_URL_PREFIX_RE = /^data:[a-zA-Z0-9/+.-]+;base64,/i;
const BASE64_BODY_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export const EXTRACTION_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    drafts: {
      type: Type.ARRAY,
      maxItems: String(MAX_EXTRACTED_DRAFTS),
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'عنوان عربي موجز ودقيق للفائدة.',
          },
          content: {
            type: Type.STRING,
            description:
              'النص العربي الدقيق للفائدة مع المحافظة على التشكيل المهم للقراءة والمعنى دون اختلاق.',
          },
          category: {
            type: Type.STRING,
            enum: [...CATEGORIES],
            description: 'القسم العلمي الأنسب من القائمة المحددة فقط.',
          },
          book: {
            type: Type.STRING,
            nullable: true,
            description: 'اسم الكتاب أو المصدر إن وُجد.',
          },
          author: {
            type: Type.STRING,
            nullable: true,
            description: 'اسم المؤلف أو الشيخ إن وُجد.',
          },
          sourceRef: {
            type: Type.STRING,
            nullable: true,
            description: 'الجزء أو الصفحة أو رقم الدرس (مثل: ج ٢ ص ٤٥) إن وُجد.',
          },
          tags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'من ١ إلى ٥ وسوم عربية نظيفة بدون علامة #.',
          },
          comment: {
            type: Type.STRING,
            nullable: true,
            description: 'تعليق أو ملخص إيضاحي اختياري فقط إن ورد في النص تعليق واضح.',
          },
        },
        required: ['title', 'content', 'category', 'tags'],
      },
    },
    warning: {
      type: Type.STRING,
      nullable: true,
      description: 'تنبيه عربي واضح فقط إذا كانت الصورة غير مقروءة أو لم يوجد نص صالح.',
    },
  },
  required: ['drafts'],
};

export const EXTRACTION_SYSTEM_INSTRUCTION = `أنت مساعد علمي متخصص في استخراج الفوائد العلمية العربية لتطبيق «كُنّاشة الفوائد».

التعليمات الصارمة:
1. استخرج النص العربي الدقيق للفائدة من الصورة أو النص المُعطى دون اختلاق أو زيادة اقتباسات غير موجودة في الأصل.
2. حافظ على علامات التشكيل الموجودة، وأعد ضبط التشكيل الأساسي المهم للقراءة وفهم المعنى فقط (خاصة في مسائل النحو والصرف واللغة والشواهد والألفاظ المشكلة).
3. إذا احتوت الصفحة أو النص على فكرة علمية واحدة فاستخرج مسودة واحدة (1). وإذا احتوت على عدة فوائد مستقلة فافصلها في مسودات متعددة بحد أقصى 5 مسودات.
4. اختر حقل category حصراً من القائمة المغلقة: ${CATEGORIES.join('، ')}.
5. أنشئ من 1 إلى 5 وسوم عربية دقيقة في tags بدون علامة # (مثل: الإعراب، الصلاة، أصول الفقه).
6. إذا قدّم المستخدم تلميحاً للمصدر (sourceHint: الكتاب أو المؤلف أو الصفحة) فاعتبره المصدر الأساسي المعتمد، ما لم يظهر في الصفحة نفسها تفصيل أدق (مثل رقم صفحة أو جزء محدد).
7. إذا كانت الصورة غير واضحة أو غير مقروءة أو لا تحتوي على نص علمي قابل للاستخراج، فأعد drafts كمصفوفة فارغة [] مع توضيح السبب بعبارة عربية مختصرة في warning.
8. أعد جميع النصوص باللغة العربية الفصحى الواضحة ووفق مخطط JSON المحدد فقط.`;

function isAllowedImageMimeType(value: unknown): value is ExtractImageMimeType {
  return (
    typeof value === 'string' &&
    (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(value)
  );
}

function cleanBoundedOptional(
  value: unknown,
  maxLength: number,
): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.slice(0, maxLength).trim() || undefined;
}

function parseSourceHint(raw: unknown): ExtractSourceHint | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;
  const book = cleanBoundedOptional(obj.book, MAX_META_FIELD_LENGTH);
  const author = cleanBoundedOptional(obj.author, MAX_META_FIELD_LENGTH);
  const sourceRef = cleanBoundedOptional(obj.sourceRef, MAX_META_FIELD_LENGTH);

  if (!book && !author && !sourceRef) {
    return undefined;
  }

  return {
    ...(book ? { book } : {}),
    ...(author ? { author } : {}),
    ...(sourceRef ? { sourceRef } : {}),
  };
}

export function validateExtractRequest(raw: unknown): ValidatedExtractRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ExtractError(400, 'بيانات الطلب غير صالحة');
  }

  const record = raw as Record<string, unknown>;
  const mode = record.mode;
  const sourceHint = parseSourceHint(record.sourceHint);

  if (mode === 'image') {
    if (!isAllowedImageMimeType(record.mimeType)) {
      throw new ExtractError(
        400,
        'نوع الصورة غير مدعوم — يُسمح فقط بصيغ JPEG وPNG وWebP',
      );
    }

    if (typeof record.imageBase64 !== 'string') {
      throw new ExtractError(400, 'بيانات الصورة مطلوبة');
    }

    const stripped = record.imageBase64
      .trim()
      .replace(DATA_URL_PREFIX_RE, '')
      .replace(/\s+/g, '');

    if (!stripped) {
      throw new ExtractError(400, 'بيانات الصورة فارغة');
    }

    if (Buffer.byteLength(stripped, 'utf8') > MAX_IMAGE_BASE64_BYTES) {
      throw new ExtractError(
        413,
        'حجم الصورة يتجاوز الحد المسموح (٤ ميغابايت) — يرجى تصغيرها والمحاولة مجدداً',
      );
    }

    if (stripped.length % 4 !== 0 || !BASE64_BODY_RE.test(stripped)) {
      throw new ExtractError(400, 'ترميز الصورة غير صالح');
    }

    return {
      mode: 'image',
      imageBase64: stripped,
      mimeType: record.mimeType,
      ...(sourceHint ? { sourceHint } : {}),
    };
  }

  if (mode === 'text') {
    if (typeof record.text !== 'string') {
      throw new ExtractError(400, 'يرجى إدخال نص للاستخراج');
    }

    const trimmed = record.text.trim();
    if (!trimmed) {
      throw new ExtractError(400, 'يرجى إدخال نص للاستخراج');
    }

    if (trimmed.length > MAX_EXTRACT_TEXT_LENGTH) {
      throw new ExtractError(
        413,
        'النص المُدخل طويل جداً — الحد الأقصى ٢٠٬٠٠٠ حرف',
      );
    }

    return {
      mode: 'text',
      text: trimmed,
      ...(sourceHint ? { sourceHint } : {}),
    };
  }

  throw new ExtractError(400, 'وضع الاستخراج غير صالح');
}

function sanitizeDraftTags(rawTags: unknown): string[] {
  if (!Array.isArray(rawTags)) {
    return [];
  }

  const seen = new Set<string>();
  const tags: string[] = [];

  for (const raw of rawTags) {
    if (typeof raw !== 'string') {
      continue;
    }
    const cleaned = raw
      .replace(/^#+/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_TAG_LENGTH)
      .trim();

    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      tags.push(cleaned);
      if (tags.length >= MAX_DRAFT_TAGS) {
        break;
      }
    }
  }

  return tags;
}

function stripCodeFences(rawText: string): string {
  const trimmed = rawText.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match?.[1]?.trim() ?? trimmed;
}

export function sanitizeExtractResponse(
  rawJsonText: string | null | undefined,
  sourceHint?: ExtractSourceHint,
): ExtractResult {
  if (!rawJsonText || !rawJsonText.trim()) {
    throw new ExtractError(
      502,
      'لم يُرجع الذكاء الاصطناعي استجابة صالحة — يرجى المحاولة مجدداً',
      {
        stage: 'schema_validation',
        code: 'EMPTY_RESPONSE',
        logMessage: 'Gemini returned an empty response payload',
      },
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFences(rawJsonText));
  } catch {
    throw new ExtractError(
      502,
      'تعذّرت قراءة استجابة الذكاء الاصطناعي — يرجى المحاولة مجدداً',
      {
        stage: 'json_parse',
        code: 'JSON_PARSE_ERROR',
        logMessage: 'Failed to parse JSON response from Gemini',
      },
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ExtractError(
      502,
      'تنسيق استجابة الذكاء الاصطناعي غير صالح — يرجى المحاولة مجدداً',
      {
        stage: 'schema_validation',
        code: 'INVALID_ROOT_TYPE',
        logMessage: 'Gemini JSON response root is not an object',
      },
    );
  }

  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.drafts)) {
    throw new ExtractError(
      502,
      'تنسيق استجابة الذكاء الاصطناعي غير صالح — يرجى المحاولة مجدداً',
      {
        stage: 'schema_validation',
        code: 'INVALID_DRAFTS_FIELD',
        logMessage: 'Gemini JSON response missing drafts array',
      },
    );
  }

  const rawDrafts = record.drafts;
  const drafts: ExtractedFaidaDraft[] = [];

  for (const item of rawDrafts) {
    if (drafts.length >= MAX_EXTRACTED_DRAFTS) {
      break;
    }
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }

    const obj = item as Record<string, unknown>;
    const title = cleanBoundedOptional(obj.title, MAX_TITLE_LENGTH);
    const content = cleanBoundedOptional(obj.content, MAX_CONTENT_LENGTH);
    if (!title || !content) {
      continue;
    }

    const category: Category = isValidCategory(obj.category)
      ? obj.category
      : 'متفرقات';
    const book =
      cleanBoundedOptional(obj.book, MAX_META_FIELD_LENGTH) ?? sourceHint?.book;
    const author =
      cleanBoundedOptional(obj.author, MAX_META_FIELD_LENGTH) ?? sourceHint?.author;
    const sourceRef =
      cleanBoundedOptional(obj.sourceRef, MAX_META_FIELD_LENGTH) ??
      sourceHint?.sourceRef;
    const comment = cleanBoundedOptional(obj.comment, MAX_COMMENT_LENGTH);
    const tags = sanitizeDraftTags(obj.tags);

    const draft: ExtractedFaidaDraft = {
      title,
      content,
      category,
      tags,
    };

    if (book) {
      draft.book = book;
    }
    if (author) {
      draft.author = author;
    }
    if (sourceRef) {
      draft.sourceRef = sourceRef;
    }
    if (comment) {
      draft.comment = comment;
    }

    drafts.push(draft);
  }

  const warning = cleanBoundedOptional(record.warning, MAX_WARNING_LENGTH);

  if (drafts.length === 0) {
    if (rawDrafts.length > 0 && !warning) {
      throw new ExtractError(
        502,
        'تنسيق استجابة الذكاء الاصطناعي غير صالح — يرجى المحاولة مجدداً',
        {
          stage: 'schema_validation',
          code: 'EMPTY_VALID_DRAFTS',
          logMessage: 'Gemini returned drafts entries without valid title/content',
        },
      );
    }
    return {
      drafts: [],
      warning:
        warning ?? 'لم يتم العثور على نص فائدة واضح للاستخراج — يرجى التحقق من المحتوى.',
    };
  }

  return warning ? { drafts, warning } : { drafts };
}

function buildSourceHintPrompt(sourceHint?: ExtractSourceHint): string {
  if (!sourceHint) {
    return '';
  }

  const lines: string[] = [];
  if (sourceHint.book) {
    lines.push(`- الكتاب: ${sourceHint.book}`);
  }
  if (sourceHint.author) {
    lines.push(`- المؤلف: ${sourceHint.author}`);
  }
  if (sourceHint.sourceRef) {
    lines.push(`- المرجع/الصفحة: ${sourceHint.sourceRef}`);
  }

  if (lines.length === 0) {
    return '';
  }

  return `\n\nبيانات المصدر التي أدخلها المستخدم (اعتمدها ما لم يرد تفصيل أدق داخل النص/الصفحة):\n${lines.join('\n')}`;
}

interface UpstreamErrorDetails {
  status: number | null;
  code: string | number | null;
  rawMessage: string;
  name?: string;
}

function readUpstreamErrorDetails(error: unknown): UpstreamErrorDetails {
  const errObj = error as
    | { status?: unknown; code?: unknown; name?: unknown; message?: unknown }
    | null
    | undefined;
  const status = typeof errObj?.status === 'number' ? errObj.status : null;
  const code =
    typeof errObj?.code === 'number' || typeof errObj?.code === 'string'
      ? errObj.code
      : null;
  const rawMessage = typeof errObj?.message === 'string' ? errObj.message : '';
  const name = typeof errObj?.name === 'string' ? errObj.name : undefined;

  return { status, code, rawMessage, name };
}

const MIN_FRAGMENT_REDACT_LEN = 24;
const MAX_LINE_SCAN_LENGTH = 25_000;

function redactExact(text: string, needle: string): string {
  if (!needle || needle.length < 4 || !text.includes(needle)) {
    return text;
  }
  return text.split(needle).join('[REDACTED]');
}

function redactSubstringFragments(text: string, source: string): string {
  if (source.length < MIN_FRAGMENT_REDACT_LEN || text.length < MIN_FRAGMENT_REDACT_LEN) {
    return text;
  }

  let result = text;
  const maxOffset = Math.min(source.length, MAX_LINE_SCAN_LENGTH) - MIN_FRAGMENT_REDACT_LEN;

  for (let offset = 0; offset <= maxOffset; offset += MIN_FRAGMENT_REDACT_LEN) {
    const anchor = source.slice(offset, offset + MIN_FRAGMENT_REDACT_LEN);
    let idx = result.indexOf(anchor);
    while (idx !== -1) {
      let start = idx;
      let srcStart = offset;
      while (start > 0 && srcStart > 0 && result[start - 1] === source[srcStart - 1]) {
        start -= 1;
        srcStart -= 1;
      }

      let end = idx + MIN_FRAGMENT_REDACT_LEN;
      let srcEnd = offset + MIN_FRAGMENT_REDACT_LEN;
      while (
        end < result.length &&
        srcEnd < source.length &&
        result[end] === source[srcEnd]
      ) {
        end += 1;
        srcEnd += 1;
      }

      result = `${result.slice(0, start)}[REDACTED]${result.slice(end)}`;
      idx = result.indexOf(anchor, start + '[REDACTED]'.length);
    }
  }

  if (source.length > MIN_FRAGMENT_REDACT_LEN && source.length <= MAX_LINE_SCAN_LENGTH) {
    const tailAnchor = source.slice(source.length - MIN_FRAGMENT_REDACT_LEN);
    let idx = result.indexOf(tailAnchor);
    while (idx !== -1) {
      let start = idx;
      let srcStart = source.length - MIN_FRAGMENT_REDACT_LEN;
      while (start > 0 && srcStart > 0 && result[start - 1] === source[srcStart - 1]) {
        start -= 1;
        srcStart -= 1;
      }
      result = `${result.slice(0, start)}[REDACTED]${result.slice(idx + MIN_FRAGMENT_REDACT_LEN)}`;
      idx = result.indexOf(tailAnchor, start + '[REDACTED]'.length);
    }
  }

  return result;
}

export function sanitizeLogMessage(
  rawMessage: string,
  sensitiveValues: readonly string[] = [],
): string {
  let cleaned = rawMessage.replace(/[\r\n]+/g, ' ').trim();

  // Redact data-URI images, known key/header patterns, and long raw base64 chunks first
  cleaned = cleaned
    .replace(
      /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi,
      '[REDACTED_IMAGE]',
    )
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(
      /((?:x-goog-api-key|api[-_]?key)\s*[:=]\s*["']?)[^\s"',;}{]+/gi,
      '$1[REDACTED]',
    )
    .replace(
      /(authorization\s*[:=]\s*["']?bearer\s+)[^\s"',;}{]+/gi,
      '$1[REDACTED]',
    )
    .replace(/(\bbearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]')
    .replace(/[A-Za-z0-9+/]{64,}={0,2}/g, '[REDACTED_BASE64]');

  for (const secret of sensitiveValues) {
    if (!secret || secret.length < 4) {
      continue;
    }

    const normalized = secret.replace(/[\r\n]+/g, ' ').trim();
    const jsonEscaped = JSON.stringify(secret).slice(1, -1);

    cleaned = redactExact(cleaned, secret);
    cleaned = redactExact(cleaned, normalized);
    cleaned = redactExact(cleaned, jsonEscaped);

    if (secret.length >= MIN_FRAGMENT_REDACT_LEN) {
      const lines = secret.split(/[\r\n]+/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (line.length < MIN_FRAGMENT_REDACT_LEN) {
          continue;
        }
        cleaned = redactExact(cleaned, line);
        cleaned = redactExact(cleaned, JSON.stringify(line).slice(1, -1));
        if (line.length <= MAX_LINE_SCAN_LENGTH) {
          cleaned = redactSubstringFragments(cleaned, line);
        } else {
          // For oversized inputs (e.g. large base64 images), redact leading prefix if echoed
          cleaned = redactSubstringFragments(cleaned, line.slice(0, 256));
        }
      }

      if (normalized.length >= MIN_FRAGMENT_REDACT_LEN && normalized.length <= MAX_LINE_SCAN_LENGTH) {
        cleaned = redactSubstringFragments(cleaned, normalized);
      }
      if (jsonEscaped.length >= MIN_FRAGMENT_REDACT_LEN && jsonEscaped.length <= MAX_LINE_SCAN_LENGTH) {
        cleaned = redactSubstringFragments(cleaned, jsonEscaped);
      }
    }
  }

  if (!cleaned) {
    return 'Unknown extraction error';
  }

  return cleaned.length > 240 ? `${cleaned.slice(0, 240)}…` : cleaned;
}

export function logExtractFailure(entry: ExtractErrorLogEntry): void {
  console.error({
    stage: entry.stage,
    model: entry.model,
    status: entry.status,
    code: entry.code,
    message: entry.message,
  });
}

export function resolveGeminiApiKey(override?: string): string {
  const raw = override !== undefined ? override : process.env.GEMINI_API_KEY;
  return (raw ?? '').trim();
}

export function resolveGeminiModel(override?: string): string {
  const raw = override !== undefined ? override : process.env.GEMINI_MODEL;
  return (raw ?? '').trim() || DEFAULT_GEMINI_MODEL;
}

function classifyUpstreamError(error: unknown): ExtractError {
  if (error instanceof ExtractError) {
    return error;
  }

  const { status, code, rawMessage: message, name } = readUpstreamErrorDetails(error);

  if (
    status === 429 ||
    code === 429 ||
    message.includes('429') ||
    message.includes('RESOURCE_EXHAUSTED') ||
    message.toLowerCase().includes('rate limit')
  ) {
    return new ExtractError(
      429,
      'تم تجاوز حد طلبات الذكاء الاصطناعي حالياً — يرجى المحاولة بعد قليل',
      { stage: 'sdk_call', code: code ?? 429 },
    );
  }

  if (
    status === 504 ||
    status === 408 ||
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    message.includes('DEADLINE_EXCEEDED') ||
    message.toLowerCase().includes('timeout')
  ) {
    return new ExtractError(
      504,
      'انتهت مهلة الاستجابة من خدمة الذكاء الاصطناعي — يرجى المحاولة مجدداً',
      { stage: 'timeout', code: code ?? 'DEADLINE_EXCEEDED' },
    );
  }

  return new ExtractError(
    502,
    'تعذّر تحليل المحتوى عبر خدمة الذكاء الاصطناعي — يرجى المحاولة مجدداً',
    { stage: 'sdk_call', code },
  );
}

export interface ExtractFawaidOptions {
  apiKey?: string;
  model?: string;
  client?: GeminiClientLike;
  timeoutMs?: number;
}

export async function extractFawaid(
  input: ValidatedExtractRequest,
  options: ExtractFawaidOptions = {},
): Promise<ExtractResult> {
  const apiKey = resolveGeminiApiKey(options.apiKey);
  const model = resolveGeminiModel(options.model);
  const timeoutMs = options.timeoutMs ?? GEMINI_REQUEST_TIMEOUT_MS;

  if (!options.client && !apiKey) {
    logExtractFailure({
      stage: 'sdk_call',
      model,
      status: 503,
      code: 'MISSING_API_KEY',
      message: 'GEMINI_API_KEY is missing or empty',
    });
    throw new ExtractError(
      503,
      'خدمة الاستخراج بالذكاء الاصطناعي غير مفعّلة على الخادم',
      { stage: 'sdk_call', code: 'MISSING_API_KEY' },
    );
  }

  const client: GeminiClientLike =
    options.client ?? (new GoogleGenAI({ apiKey }) as unknown as GeminiClientLike);

  const hintBlock = buildSourceHintPrompt(input.sourceHint);
  const contents: GeminiGenerateContentParams['contents'] =
    input.mode === 'image'
      ? [
          {
            inlineData: {
              mimeType: input.mimeType,
              data: input.imageBase64,
            },
          },
          {
            text: `استخرج الفوائد العلمية من صورة هذه الصفحة بدقة وفق التعليمات.${hintBlock}`,
          },
        ]
      : [
          {
            text: `استخرج الفوائد العلمية من النص التالي بدقة وفق التعليمات:${hintBlock}\n\n---\n${input.text}\n---`,
          },
        ];

  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      const timeoutError = new Error('DEADLINE_EXCEEDED');
      timeoutError.name = 'TimeoutError';
      controller.abort(timeoutError);
      reject(timeoutError);
    }, timeoutMs);
  });

  const generateConfig: GeminiGenerateContentParams['config'] = {
    systemInstruction: EXTRACTION_SYSTEM_INSTRUCTION,
    responseMimeType: 'application/json',
    responseSchema: EXTRACTION_RESPONSE_SCHEMA,
    temperature: 0.2,
    abortSignal: controller.signal,
    httpOptions: {
      timeout: timeoutMs,
    },
  };

  const sensitiveValues = [
    apiKey,
    ...(input.mode === 'image' ? [input.imageBase64] : [input.text]),
  ].filter(Boolean);

  let response: { text?: string | null };
  try {
    const generatePromise = client.models.generateContent({
      model,
      contents,
      config: generateConfig,
    });
    // Prevent unhandled rejection if timeout fires before generatePromise settles
    generatePromise.catch(() => {});

    response = await Promise.race([generatePromise, timeoutPromise]);
  } catch (error) {
    const classified = classifyUpstreamError(error);
    const details = readUpstreamErrorDetails(error);
    const stage: ExtractFailureStage =
      classified.stage === 'timeout' || classified.status === 504
        ? 'timeout'
        : 'sdk_call';

    logExtractFailure({
      stage,
      model,
      status: details.status ?? classified.status,
      code: details.code ?? classified.code ?? null,
      message: sanitizeLogMessage(details.rawMessage || classified.name, sensitiveValues),
    });

    throw classified;
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }

  try {
    return sanitizeExtractResponse(response.text, input.sourceHint);
  } catch (error) {
    if (error instanceof ExtractError) {
      logExtractFailure({
        stage: error.stage ?? 'schema_validation',
        model,
        status: error.status,
        code: error.code ?? null,
        message: error.logMessage ?? 'Gemini response validation failed',
      });
    } else {
      const details = readUpstreamErrorDetails(error);
      logExtractFailure({
        stage: 'schema_validation',
        model,
        status: 502,
        code: details.code,
        message: sanitizeLogMessage(details.rawMessage, sensitiveValues),
      });
    }
    throw error;
  }
}
