// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  isPayloadWithinSizeLimit,
  MAX_COMMENT_LENGTH,
  MAX_CONTENT_LENGTH,
  MAX_FAIDA_PAYLOAD_BYTES,
  MAX_META_FIELD_LENGTH,
  MAX_TAG_LENGTH,
  MAX_TAGS_COUNT,
  MAX_TITLE_LENGTH,
  validateFaidaPayload,
} from './faida.js';

const VALID_INPUT = {
  id: 'f_20261231_abc12',
  title: '  ضابطُ النِّيَّةِ  ',
  content: '  إنَّما الأعمالُ بالنِّيَّاتِ.  ',
  comment: '  تعليق مختصر  ',
  category: 'حديث',
  book: '  جامع العلوم والحكم  ',
  author: 'ابن رجب الحنبلي',
  sourceRef: 'ج ١ ص ٧١',
  tags: ['#النية', 'النية', '##الإخلاص  والصدق', '  '],
  favorite: true,
  createdAt: '2026-12-31T10:00:00.000Z',
  updatedAt: '2026-12-31T11:00:00.000Z',
};

describe('api/_lib/faida', () => {
  it('validates, trims, and normalizes a valid faida payload', () => {
    const res = validateFaidaPayload(VALID_INPUT);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.faida).toEqual({
      id: 'f_20261231_abc12',
      title: 'ضابطُ النِّيَّةِ',
      content: 'إنَّما الأعمالُ بالنِّيَّاتِ.',
      comment: 'تعليق مختصر',
      category: 'حديث',
      book: 'جامع العلوم والحكم',
      author: 'ابن رجب الحنبلي',
      sourceRef: 'ج ١ ص ٧١',
      tags: ['النية', 'الإخلاص والصدق'],
      favorite: true,
      createdAt: '2026-12-31T10:00:00.000Z',
      updatedAt: '2026-12-31T11:00:00.000Z',
    });
  });

  it('rejects non-object bodies, malformed IDs, missing fields, and invalid categories', () => {
    expect(validateFaidaPayload(null).ok).toBe(false);
    expect(validateFaidaPayload([]).ok).toBe(false);
    expect(validateFaidaPayload({ ...VALID_INPUT, id: '../secret' }).ok).toBe(false);
    expect(validateFaidaPayload({ ...VALID_INPUT, id: 'a/b' }).ok).toBe(false);
    expect(validateFaidaPayload({ ...VALID_INPUT, id: 'abc' }).ok).toBe(false);
    expect(validateFaidaPayload({ ...VALID_INPUT, title: '   ' }).ok).toBe(false);
    expect(validateFaidaPayload({ ...VALID_INPUT, content: '' }).ok).toBe(false);
    expect(validateFaidaPayload({ ...VALID_INPUT, category: 'تاريخ' }).ok).toBe(false);
  });

  it('enforces length bounds on title, content, comment, metadata, tags, and total payload size', () => {
    expect(
      validateFaidaPayload({ ...VALID_INPUT, title: 'أ'.repeat(MAX_TITLE_LENGTH + 1) }).ok,
    ).toBe(false);
    expect(
      validateFaidaPayload({
        ...VALID_INPUT,
        content: 'ب'.repeat(MAX_CONTENT_LENGTH + 1),
      }).ok,
    ).toBe(false);
    expect(
      validateFaidaPayload({
        ...VALID_INPUT,
        comment: 'ج'.repeat(MAX_COMMENT_LENGTH + 1),
      }).ok,
    ).toBe(false);
    expect(
      validateFaidaPayload({
        ...VALID_INPUT,
        book: 'د'.repeat(MAX_META_FIELD_LENGTH + 1),
      }).ok,
    ).toBe(false);
    expect(
      validateFaidaPayload({
        ...VALID_INPUT,
        author: 'ه'.repeat(MAX_META_FIELD_LENGTH + 1),
      }).ok,
    ).toBe(false);
    expect(
      validateFaidaPayload({
        ...VALID_INPUT,
        sourceRef: 'و'.repeat(MAX_META_FIELD_LENGTH + 1),
      }).ok,
    ).toBe(false);
    expect(
      validateFaidaPayload({
        ...VALID_INPUT,
        tags: ['ز'.repeat(MAX_TAG_LENGTH + 1)],
      }).ok,
    ).toBe(false);
    expect(
      validateFaidaPayload({
        ...VALID_INPUT,
        tags: Array.from({ length: MAX_TAGS_COUNT + 1 }, (_, i) => `وسم_${i}`),
      }).ok,
    ).toBe(false);

    expect(isPayloadWithinSizeLimit('x'.repeat(MAX_FAIDA_PAYLOAD_BYTES + 1))).toBe(false);
    expect(isPayloadWithinSizeLimit(VALID_INPUT)).toBe(true);
  });
});
