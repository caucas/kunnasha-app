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

export function isValidFaidaId(value: unknown): value is string {
  return typeof value === 'string' && FAIDA_ID_RE.test(value);
}

export function isValidCategory(value: unknown): value is Category {
  return typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value);
}

function cleanOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of value) {
    if (typeof raw !== 'string') {
      continue;
    }
    const cleaned = raw.replace(/^#+/, '').replace(/\s+/g, ' ').trim();
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }

  return result;
}

function isValidIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

export function validateFaidaPayload(
  raw: unknown,
): { ok: true; faida: Faida } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'بيانات الفائدة غير صالحة' };
  }

  const record = raw as Record<string, unknown>;

  if (!isValidFaidaId(record.id)) {
    return { ok: false, error: 'معرّف الفائدة غير صالح' };
  }

  const title = typeof record.title === 'string' ? record.title.trim() : '';
  if (!title) {
    return { ok: false, error: 'عنوان الفائدة مطلوب' };
  }

  const content = typeof record.content === 'string' ? record.content.trim() : '';
  if (!content) {
    return { ok: false, error: 'نص الفائدة مطلوب' };
  }

  if (!isValidCategory(record.category)) {
    return { ok: false, error: 'القسم المحدد غير صالح' };
  }

  const nowIso = new Date().toISOString();
  const createdAt = isValidIsoTimestamp(record.createdAt) ? record.createdAt : nowIso;
  const updatedAt = isValidIsoTimestamp(record.updatedAt) ? record.updatedAt : nowIso;

  const faida: Faida = {
    id: record.id,
    title,
    content,
    category: record.category,
    tags: cleanTags(record.tags),
    favorite: Boolean(record.favorite),
    createdAt,
    updatedAt,
  };

  const comment = cleanOptionalString(record.comment);
  if (comment !== undefined) {
    faida.comment = comment;
  }

  const book = cleanOptionalString(record.book);
  if (book !== undefined) {
    faida.book = book;
  }

  const author = cleanOptionalString(record.author);
  if (author !== undefined) {
    faida.author = author;
  }

  const sourceRef = cleanOptionalString(record.sourceRef);
  if (sourceRef !== undefined) {
    faida.sourceRef = sourceRef;
  }

  return { ok: true, faida };
}
