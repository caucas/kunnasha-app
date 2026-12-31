import { describe, expect, it } from 'vitest';
import { MOCK_FAWAID } from '../data/mockFawaid';
import {
  filterFawaidBySubstring,
  getDailyFaida,
  groupFawaidByBook,
} from './fawaid';
import {
  formatArabicDate,
  formatArabicExcerpt,
  formatBookCount,
  formatFaidaCount,
  toArabicDigits,
} from './formatters';

describe('formatters', () => {
  it('converts digits to Arabic-Indic digits', () => {
    expect(toArabicDigits(2026)).toBe('٢٠٢٦');
    expect(toArabicDigits('ج 2 ص 45')).toBe('ج ٢ ص ٤٥');
  });

  it('formats Arabic singular, dual, and plural counts cleanly', () => {
    expect(formatFaidaCount(0)).toBe('لا توجد فوائد');
    expect(formatFaidaCount(1)).toBe('فائدة واحدة');
    expect(formatFaidaCount(2)).toBe('فائدتان');
    expect(formatFaidaCount(3)).toBe('٣ فوائد');
    expect(formatFaidaCount(12)).toBe('١٢ فائدة');

    expect(formatBookCount(1)).toBe('كتاب واحد');
    expect(formatBookCount(2)).toBe('كتابان');
    expect(formatBookCount(5)).toBe('٥ كتب');
  });

  it('formats ISO UTC dates deterministically in Arabic', () => {
    expect(formatArabicDate('2026-12-31T08:15:00.000Z')).toBe('٣١ ديسمبر ٢٠٢٦');
    expect(formatArabicDate('2026-01-05T00:00:00.000Z')).toBe('٥ يناير ٢٠٢٦');
  });

  it('truncates vocalized Arabic text cleanly on word boundaries without cutting diacritics', () => {
    const shortText = 'العِلمُ النَّافعُ نورٌ في القلبِ.';
    expect(formatArabicExcerpt(shortText, 50)).toBe(shortText);

    const excerpt = formatArabicExcerpt(MOCK_FAWAID[0]!.content, 40);
    expect(excerpt.endsWith('…')).toBe(true);
    expect(excerpt.length).toBeLessThan(MOCK_FAWAID[0]!.content.length);
  });
});

describe('fawaid domain helpers', () => {
  it('selects daily faida deterministically by UTC date', () => {
    const fixedDate = new Date(Date.UTC(2026, 11, 31));
    const first = getDailyFaida(MOCK_FAWAID, fixedDate);
    const second = getDailyFaida(MOCK_FAWAID, fixedDate);

    expect(first).toBeDefined();
    expect(first?.id).toBe(second?.id);
  });

  it('groups mock fawaid by book and puts multi-note books first', () => {
    const groups = groupFawaidByBook(MOCK_FAWAID);
    expect(groups).toHaveLength(5);
    expect(groups[0]?.book).toBe('جامع العلوم والحكم');
    expect(groups[0]?.fawaid).toHaveLength(2);
    expect(groups[0]?.categories).toEqual(['حديث', 'متفرقات']);
  });

  it('filters fawaid by simple substring across title, content, book, and tags', () => {
    expect(filterFawaidBySubstring(MOCK_FAWAID, 'الثعالبي')).toHaveLength(1);
    expect(filterFawaidBySubstring(MOCK_FAWAID, 'جامع العلوم والحكم')).toHaveLength(2);
    expect(filterFawaidBySubstring(MOCK_FAWAID, 'غير موجود إطلاقاً')).toHaveLength(0);
  });
});
