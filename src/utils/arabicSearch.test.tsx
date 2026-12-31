import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HighlightedText } from '../components/HighlightedText';
import { MOCK_FAWAID } from '../data/mockFawaid';
import type { Faida } from '../types/faida';
import {
  getHighlightSegments,
  getSearchExcerpt,
  normalizeArabic,
  normalizeArabicWithMap,
  searchFawaid,
  tokenizeArabicQuery,
} from './arabicSearch';
import { formatArabicExcerpt } from './formatters';

const COMBINING_ARABIC_MARK_RE = /^[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/;

describe('arabicSearch — normalization & index map', () => {
  it('strips all Arabic diacritics and tatweel and normalizes hamza/taa marbuta/alif maqsura', () => {
    expect(normalizeArabic('أَإِآٱ')).toBe('اااا');
    expect(normalizeArabic('صَلاةٌ وَمُؤْمِنٌ وَقَارِئٌ عَلَى')).toBe(
      'صلاه ومومن وقاري علي',
    );
    expect(normalizeArabic('الـإعــرابُ التَّقديريُّ')).toBe('الاعراب التقديري');
  });

  it('maps each normalized character to its complete original span including trailing diacritics and tatweel', () => {
    const source = 'الـإعــرابُ';
    const { normalized, map } = normalizeArabicWithMap(source);

    expect(normalized).toBe('الاعراب');
    expect(map).toHaveLength(normalized.length);

    // "لـ" -> indices 1..3
    expect(source.slice(map[1]!.start, map[1]!.end)).toBe('لـ');
    // "عــ" -> indices 4..7
    expect(source.slice(map[3]!.start, map[3]!.end)).toBe('عــ');
    // "بُ" -> indices 9..11
    expect(source.slice(map[6]!.start, map[6]!.end)).toBe('بُ');
  });
});

describe('arabicSearch — searchFawaid', () => {
  it('finds fully vocalized text using unvocalized queries with folded Arabic characters', () => {
    const salatResults = searchFawaid(MOCK_FAWAID, 'الصلاه');
    expect(salatResults.some((item) => item.id === 'f_20261230_fqh2')).toBe(true);

    const niyyaResults = searchFawaid(MOCK_FAWAID, 'النيه');
    expect(niyyaResults.some((item) => item.id === 'f_20261227_hdt5')).toBe(true);

    const irabResults = searchFawaid(MOCK_FAWAID, 'الاعراب التقديري');
    expect(irabResults[0]?.id).toBe('f_20261231_nhw1');
  });

  it('supports multi-token AND search across multiple fields', () => {
    // "الثعالبي" is in author/tags and "النوم" is in title/content
    const matches = searchFawaid(MOCK_FAWAID, 'الثعالبي النوم');
    expect(matches).toHaveLength(1);
    expect(matches[0]?.id).toBe('f_20261228_lgh4');

    // Non-matching second token eliminates the candidate
    expect(searchFawaid(MOCK_FAWAID, 'الثعالبي الصلاة')).toHaveLength(0);
  });

  it('ranks title and book matches higher than content and comment matches', () => {
    const sample: Faida[] = [
      {
        id: 'f_comment_only',
        title: 'فائدة عامة في الآداب',
        content: 'نص عام حول المذاكرة والمراجعة.',
        comment: 'هذه الملاحظة تتعلق بمبحث البلاغة.',
        category: 'متفرقات',
        tags: [],
        favorite: false,
        createdAt: '2026-12-31T10:00:00.000Z',
        updatedAt: '2026-12-31T10:00:00.000Z',
      },
      {
        id: 'f_content_only',
        title: 'فائدة في البيان',
        content: 'علم البلاغة يعين على تدبر معاني الكلام.',
        category: 'لغة',
        tags: [],
        favorite: false,
        createdAt: '2026-12-30T10:00:00.000Z',
        updatedAt: '2026-12-30T10:00:00.000Z',
      },
      {
        id: 'f_book_match',
        title: 'تأملات في المجاز',
        content: 'شرح لطيف حول الاستعارة.',
        book: 'أسرار البلاغة',
        category: 'لغة',
        tags: [],
        favorite: false,
        createdAt: '2026-12-29T10:00:00.000Z',
        updatedAt: '2026-12-29T10:00:00.000Z',
      },
      {
        id: 'f_title_match',
        title: 'أصول البلاغة العربية',
        content: 'مقدمة مختصرة في علم المعاني.',
        category: 'لغة',
        tags: [],
        favorite: false,
        createdAt: '2026-12-28T10:00:00.000Z',
        updatedAt: '2026-12-28T10:00:00.000Z',
      },
    ];

    const ranked = searchFawaid(sample, 'البلاغه');
    expect(ranked.map((item) => item.id)).toEqual([
      'f_title_match',
      'f_book_match',
      'f_content_only',
      'f_comment_only',
    ]);
  });

  it('safely handles empty queries, diacritics-only queries, and regex special characters', () => {
    expect(searchFawaid(MOCK_FAWAID, '')).toEqual([]);
    expect(searchFawaid(MOCK_FAWAID, '   ')).toEqual([]);
    expect(searchFawaid(MOCK_FAWAID, 'َُِّْـ')).toEqual([]);
    expect(tokenizeArabicQuery('َُِـ')).toEqual([]);

    expect(() => searchFawaid(MOCK_FAWAID, '(الصلاة) [?*+\\')).not.toThrow();
    expect(searchFawaid(MOCK_FAWAID, '([?*+')).toEqual([]);
  });
});

describe('arabicSearch — safe highlighting & excerpts', () => {
  it('keeps full diacritics intact inside highlighted segments without detaching any tashkeel', () => {
    const vocalized = 'أوَّلُ النَّومِ النُّعاسُ، والـإعــرابُ واضحٌ.';
    const segments = getHighlightSegments(vocalized, 'نوم اعراب');

    expect(segments.map((s) => s.text).join('')).toBe(vocalized);

    const highlighted = segments.filter((s) => s.highlight).map((s) => s.text);
    expect(highlighted).toEqual(['نَّومِ', 'إعــرابُ']);

    // Verify no non-highlighted segment starts with an orphaned diacritic or tatweel
    for (let i = 1; i < segments.length; i += 1) {
      expect(COMBINING_ARABIC_MARK_RE.test(segments[i]!.text)).toBe(false);
    }
  });

  it('merges overlapping and adjacent match ranges cleanly', () => {
    const text = 'الإعرابُ التَّقديريُّ';
    const segments = getHighlightSegments(text, 'اعراب عراب');

    expect(segments.map((s) => s.text).join('')).toBe(text);
    const marks = segments.filter((s) => s.highlight);
    expect(marks).toHaveLength(1);
    expect(marks[0]?.text).toBe('إعرابُ');
  });

  it('renders HighlightedText safely on both full content and truncated Arabic excerpts', () => {
    const fullText = MOCK_FAWAID[0]!.content;
    const excerpt = formatArabicExcerpt(fullText, 118);

    const fullView = render(<HighlightedText text={fullText} query="القاضي" />);
    const fullMarks = fullView.container.querySelectorAll('mark');
    expect(fullMarks.length).toBeGreaterThan(0);
    expect(fullMarks[0]?.textContent).toBe('القاضِي');
    fullView.unmount();

    const excerptView = render(<HighlightedText text={excerpt} query="القاضي" />);
    const excerptMarks = excerptView.container.querySelectorAll('mark');
    expect(excerptMarks.length).toBeGreaterThan(0);
    expect(excerptMarks[0]?.textContent).toBe('القاضِي');
    excerptView.unmount();

    // Match occurring later in the text gets windowed into the search excerpt
    const lateExcerpt = getSearchExcerpt(fullText, 90, 'المعتل');
    expect(getHighlightSegments(lateExcerpt, 'المعتل').some((s) => s.highlight)).toBe(true);
  });

  it('handles special characters and empty queries safely in getHighlightSegments', () => {
    const text = 'فائدة (مهمة) [اختبار]?*';
    expect(getHighlightSegments(text, '')).toEqual([{ text, highlight: false }]);
    expect(getHighlightSegments(text, 'َُِ')).toEqual([{ text, highlight: false }]);

    const specialSegments = getHighlightSegments(text, '(مهمه)');
    expect(specialSegments.filter((s) => s.highlight).map((s) => s.text)).toEqual([
      '(مهمة)',
    ]);
  });
});
