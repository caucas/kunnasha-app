import { describe, expect, it } from 'vitest';
import { MOCK_FAWAID } from '../data/mockFawaid';
import type { Faida } from '../types/faida';
import {
  UNTITLED_BOOK_LABEL,
  getDailyFaida,
  getLocalDateKey,
  groupFawaidByBook,
  sortFawaidByDate,
} from './fawaid';
import {
  formatArabicDate,
  formatArabicExcerpt,
  formatBookCount,
  formatFaidaCount,
  formatPendingChangesCount,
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

    expect(formatPendingChangesCount(0)).toBe('لا توجد تغييرات');
    expect(formatPendingChangesCount(1)).toBe('تغيير واحد');
    expect(formatPendingChangesCount(2)).toBe('تغييران');
    expect(formatPendingChangesCount(4)).toBe('٤ تغييرات');
    expect(formatPendingChangesCount(12)).toBe('١٢ تغييراً');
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
  it('selects daily faida deterministically by local YYYY-MM-DD and rotates on the next day', () => {
    const morning = new Date(2026, 11, 31, 8, 0, 0);
    const evening = new Date(2026, 11, 31, 22, 30, 0);
    const nextDay = new Date(2027, 0, 1, 8, 0, 0);

    expect(getLocalDateKey(morning)).toBe('2026-12-31');
    expect(getDailyFaida(MOCK_FAWAID, morning)?.id).toBe(
      getDailyFaida(MOCK_FAWAID, evening)?.id,
    );
    expect(getDailyFaida(MOCK_FAWAID, morning)?.id).not.toBe(
      getDailyFaida(MOCK_FAWAID, nextDay)?.id,
    );
  });

  it('sorts fawaid by newest and oldest createdAt', () => {
    const newest = sortFawaidByDate(MOCK_FAWAID, 'newest');
    const oldest = sortFawaidByDate(MOCK_FAWAID, 'oldest');

    expect(newest[0]?.id).toBe('f_20261231_nhw1');
    expect(oldest[0]?.id).toBe('f_20261226_mtf6');
  });

  it('groups fawaid by book and places untitled notes in فوائد بدون كتاب last', () => {
    const bookless: Faida = {
      id: 'f_20261231_nobk',
      title: 'خاطرة علمية',
      content: 'فائدة بدون كتاب محدد.',
      category: 'متفرقات',
      tags: [],
      favorite: false,
      createdAt: '2026-12-31T12:00:00.000Z',
      updatedAt: '2026-12-31T12:00:00.000Z',
    };

    const groups = groupFawaidByBook([...MOCK_FAWAID, bookless]);
    expect(groups).toHaveLength(6);
    expect(groups[0]?.book).toBe('جامع العلوم والحكم');
    expect(groups[0]?.fawaid).toHaveLength(2);
    expect(groups[groups.length - 1]?.book).toBe(UNTITLED_BOOK_LABEL);
    expect(groups[groups.length - 1]?.isUntitled).toBe(true);
  });
});
