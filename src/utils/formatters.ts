const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'] as const;

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
] as const;

export function toArabicDigits(value: number | string): string {
  return String(value).replace(/\d/g, (digit) => ARABIC_DIGITS[Number(digit)] ?? digit);
}

export function formatFaidaCount(count: number): string {
  if (count <= 0) {
    return 'لا توجد فوائد';
  }
  if (count === 1) {
    return 'فائدة واحدة';
  }
  if (count === 2) {
    return 'فائدتان';
  }
  if (count <= 10) {
    return `${toArabicDigits(count)} فوائد`;
  }
  return `${toArabicDigits(count)} فائدة`;
}

export function formatBookCount(count: number): string {
  if (count <= 0) {
    return 'لا توجد كتب';
  }
  if (count === 1) {
    return 'كتاب واحد';
  }
  if (count === 2) {
    return 'كتابان';
  }
  if (count <= 10) {
    return `${toArabicDigits(count)} كتب`;
  }
  return `${toArabicDigits(count)} كتاباً`;
}

export function formatPendingChangesCount(count: number): string {
  if (count <= 0) {
    return 'لا توجد تغييرات';
  }
  if (count === 1) {
    return 'تغيير واحد';
  }
  if (count === 2) {
    return 'تغييران';
  }
  if (count <= 10) {
    return `${toArabicDigits(count)} تغييرات`;
  }
  return `${toArabicDigits(count)} تغييراً`;
}

export function formatArabicDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }

  const day = toArabicDigits(parsed.getUTCDate());
  const month = ARABIC_MONTHS[parsed.getUTCMonth()] ?? '';
  const year = toArabicDigits(parsed.getUTCFullYear());

  return `${day} ${month} ${year}`;
}

export function formatArabicDateTime(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }

  const day = toArabicDigits(parsed.getDate());
  const month = ARABIC_MONTHS[parsed.getMonth()] ?? '';
  const year = toArabicDigits(parsed.getFullYear());
  const hours = toArabicDigits(String(parsed.getHours()).padStart(2, '0'));
  const minutes = toArabicDigits(String(parsed.getMinutes()).padStart(2, '0'));

  return `${day} ${month} ${year} · ${hours}:${minutes}`;
}

const ARABIC_DIACRITIC_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED]/;

export function formatArabicExcerpt(text: string, maxBaseChars: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized || maxBaseChars <= 0) {
    return '';
  }

  let baseCount = 0;
  let cutIndex = -1;

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i] ?? '';
    if (!ARABIC_DIACRITIC_RE.test(ch)) {
      baseCount += 1;
      if (baseCount > maxBaseChars) {
        cutIndex = i;
        break;
      }
    }
  }

  if (cutIndex === -1) {
    return normalized;
  }

  const candidate = normalized.slice(0, cutIndex);
  const lastSpace = candidate.lastIndexOf(' ');
  const boundary = lastSpace > 0 ? candidate.slice(0, lastSpace) : candidate;
  const cleaned = boundary.replace(/[،؛:,.!؟\-\s]+$/u, '');

  return `${cleaned}…`;
}
