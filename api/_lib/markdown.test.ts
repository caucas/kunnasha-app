// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { Faida } from './faida.js';
import { escapeYamlString, serializeFaidaToMarkdown } from './markdown.js';

describe('api/_lib/markdown', () => {
  it('escapes quotes, colons, backslashes, and newlines safely for YAML frontmatter', () => {
    expect(escapeYamlString('بابُ الإعراب: "القاضِي" \\ مثال\nسطر ثانٍ')).toBe(
      '"بابُ الإعراب: \\"القاضِي\\" \\\\ مثال\\nسطر ثانٍ"',
    );
  });

  it('serializes a full vocalized Arabic Faida to Obsidian Markdown with YAML frontmatter and comment block', () => {
    const faida: Faida = {
      id: 'f_20261231_nhw1',
      title: 'ضابِطُ الإعرابِ: "التقديريُّ" في الأسماءِ',
      content:
        'تُقدَّرُ الحركاتُ الثلاثُ جميعُها على الاسمِ المقصورِ مثلَ «الفَتَى» للتعذُّرِ.\nوتَظهرُ الفتحةُ على المنقوصِ.',
      comment: 'ملاحظةٌ شخصيةٌ: يُراجع مع بابِ المعتلِّ.',
      category: 'نحو',
      book: 'متممة الآجرومية',
      author: 'شمس الدين الحطّاب',
      sourceRef: 'باب: الإعراب، ص ١٩',
      tags: ['الإعراب التقديري', 'المقصور: قاعدة'],
      favorite: true,
      createdAt: '2026-12-31T08:15:00.000Z',
      updatedAt: '2026-12-31T09:00:00.000Z',
    };

    const md = serializeFaidaToMarkdown(faida);

    expect(md).toBe(
      [
        '---',
        'id: "f_20261231_nhw1"',
        'title: "ضابِطُ الإعرابِ: \\"التقديريُّ\\" في الأسماءِ"',
        'category: "نحو"',
        'book: "متممة الآجرومية"',
        'author: "شمس الدين الحطّاب"',
        'sourceRef: "باب: الإعراب، ص ١٩"',
        'tags:',
        '  - "الإعراب التقديري"',
        '  - "المقصور: قاعدة"',
        'favorite: true',
        'createdAt: "2026-12-31T08:15:00.000Z"',
        'updatedAt: "2026-12-31T09:00:00.000Z"',
        '---',
        '',
        'تُقدَّرُ الحركاتُ الثلاثُ جميعُها على الاسمِ المقصورِ مثلَ «الفَتَى» للتعذُّرِ.',
        'وتَظهرُ الفتحةُ على المنقوصِ.',
        '',
        '<!-- comment -->',
        'ملاحظةٌ شخصيةٌ: يُراجع مع بابِ المعتلِّ.',
        '',
      ].join('\n'),
    );
  });

  it('omits optional metadata and comment block when absent and serializes empty tags as []', () => {
    const minimal: Faida = {
      id: 'f_20261231_min01',
      title: 'فائدة موجزة',
      content: 'العِلمُ بالتَّعلُّمِ.',
      category: 'متفرقات',
      tags: [],
      favorite: false,
      createdAt: '2026-12-31T10:00:00.000Z',
      updatedAt: '2026-12-31T10:00:00.000Z',
    };

    const md = serializeFaidaToMarkdown(minimal);

    expect(md).toContain('tags: []');
    expect(md).toContain('favorite: false');
    expect(md).not.toContain('book:');
    expect(md).not.toContain('author:');
    expect(md).not.toContain('sourceRef:');
    expect(md).not.toContain('<!-- comment -->');
    expect(md.endsWith('العِلمُ بالتَّعلُّمِ.\n')).toBe(true);
  });
});
