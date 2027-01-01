export const CATEGORIES = [
  'نحو',
  'صرف',
  'فقه',
  'عقيدة',
  'تفسير',
  'حديث',
  'لغة',
  'متفرقات',
] as const;

export type Category = (typeof CATEGORIES)[number];

export interface Faida {
  id: string;
  title: string;
  content: string;
  comment?: string;
  category: Category;
  book?: string;
  author?: string;
  sourceRef?: string;
  tags: string[];
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export const FAIDA_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
export const MAX_FAIDA_PAYLOAD_BYTES = 100_000;
export const MAX_TITLE_LENGTH = 300;
export const MAX_CONTENT_LENGTH = 30_000;
export const MAX_COMMENT_LENGTH = 10_000;
export const MAX_META_FIELD_LENGTH = 300;
export const MAX_TAGS_COUNT = 30;
export const MAX_TAG_LENGTH = 64;

export function isValidFaidaId(value: unknown): value is string {
  return typeof value === 'string' && FAIDA_ID_RE.test(value);
}

export function isValidCategory(value: unknown): value is Category {
  return typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value);
}

const UTF8_ENCODER = new TextEncoder();

export function isPayloadWithinSizeLimit(
  rawBody: unknown,
  maxBytes: number = MAX_FAIDA_PAYLOAD_BYTES,
): boolean {
  if (typeof rawBody === 'string') {
    return UTF8_ENCODER.encode(rawBody).byteLength <= maxBytes;
  }
  if (rawBody && typeof rawBody === 'object') {
    try {
      return UTF8_ENCODER.encode(JSON.stringify(rawBody)).byteLength <= maxBytes;
    } catch {
      return false;
    }
  }
  return true;
}

function cleanOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function validateAndCleanTags(
  value: unknown,
): { ok: true; tags: string[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) {
    return { ok: true, tags: [] };
  }

  if (value.length > MAX_TAGS_COUNT * 2) {
    return { ok: false, error: 'عدد الوسوم يتجاوز الحد المسموح' };
  }

  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of value) {
    if (typeof raw !== 'string') {
      continue;
    }
    const cleaned = raw.replace(/^#+/, '').replace(/\s+/g, ' ').trim();
    if (!cleaned) {
      continue;
    }
    if (cleaned.length > MAX_TAG_LENGTH) {
      return { ok: false, error: 'أحد الوسوم يتجاوز الطول المسموح' };
    }
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
      if (result.length > MAX_TAGS_COUNT) {
        return { ok: false, error: 'عدد الوسوم يتجاوز الحد المسموح' };
      }
    }
  }

  return { ok: true, tags: result };
}

function isValidIsoTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 64 &&
    !Number.isNaN(Date.parse(value))
  );
}

export function validateFaidaPayload(
  raw: unknown,
): { ok: true; faida: Faida } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'بيانات الفائدة غير صالحة' };
  }

  if (!isPayloadWithinSizeLimit(raw)) {
    return { ok: false, error: 'حجم بيانات الفائدة يتجاوز الحد المسموح' };
  }

  const record = raw as Record<string, unknown>;

  if (!isValidFaidaId(record.id)) {
    return { ok: false, error: 'معرّف الفائدة غير صالح' };
  }

  const title = typeof record.title === 'string' ? record.title.trim() : '';
  if (!title) {
    return { ok: false, error: 'عنوان الفائدة مطلوب' };
  }
  if (title.length > MAX_TITLE_LENGTH) {
    return { ok: false, error: 'عنوان الفائدة يتجاوز الطول المسموح' };
  }

  const content = typeof record.content === 'string' ? record.content.trim() : '';
  if (!content) {
    return { ok: false, error: 'نص الفائدة مطلوب' };
  }
  if (content.length > MAX_CONTENT_LENGTH) {
    return { ok: false, error: 'نص الفائدة يتجاوز الطول المسموح' };
  }

  if (!isValidCategory(record.category)) {
    return { ok: false, error: 'القسم المحدد غير صالح' };
  }

  const tagsResult = validateAndCleanTags(record.tags);
  if (!tagsResult.ok) {
    return tagsResult;
  }

  const comment = cleanOptionalString(record.comment);
  if (comment && comment.length > MAX_COMMENT_LENGTH) {
    return { ok: false, error: 'التعليق الشخصي يتجاوز الطول المسموح' };
  }

  const book = cleanOptionalString(record.book);
  if (book && book.length > MAX_META_FIELD_LENGTH) {
    return { ok: false, error: 'اسم الكتاب يتجاوز الطول المسموح' };
  }

  const author = cleanOptionalString(record.author);
  if (author && author.length > MAX_META_FIELD_LENGTH) {
    return { ok: false, error: 'اسم المؤلف يتجاوز الطول المسموح' };
  }

  const sourceRef = cleanOptionalString(record.sourceRef);
  if (sourceRef && sourceRef.length > MAX_META_FIELD_LENGTH) {
    return { ok: false, error: 'بيانات المرجع تتجاوز الطول المسموح' };
  }

  const nowIso = new Date().toISOString();
  const createdAt = isValidIsoTimestamp(record.createdAt) ? record.createdAt : nowIso;
  const updatedAt = isValidIsoTimestamp(record.updatedAt) ? record.updatedAt : nowIso;

  const faida: Faida = {
    id: record.id,
    title,
    content,
    category: record.category,
    tags: tagsResult.tags,
    favorite: Boolean(record.favorite),
    createdAt,
    updatedAt,
  };

  if (comment !== undefined) {
    faida.comment = comment;
  }

  if (book !== undefined) {
    faida.book = book;
  }

  if (author !== undefined) {
    faida.author = author;
  }

  if (sourceRef !== undefined) {
    faida.sourceRef = sourceRef;
  }

  return { ok: true, faida };
}
