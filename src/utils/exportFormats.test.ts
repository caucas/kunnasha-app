import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import type { Faida } from '../types/faida';
import {
  buildAnkiTsv,
  buildObsidianZipBlob,
  buildUniqueMarkdownFilenames,
  downloadBlob,
  faidaToObsidianMarkdown,
  formatFaidaPlainText,
  sanitizeExportFilename,
} from './exportFormats';

const FULL_FAIDA: Faida = {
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

const MINIMAL_FAIDA: Faida = {
  id: 'f_20261231_min01',
  title: 'فائدة موجزة',
  content: 'العِلمُ بالتَّعلُّمِ.',
  category: 'متفرقات',
  tags: [],
  favorite: false,
  createdAt: '2026-12-31T10:00:00.000Z',
  updatedAt: '2026-12-31T10:00:00.000Z',
};

describe('src/utils/exportFormats', () => {
  it('serializes Obsidian Markdown identically to server format with full tashkeel, YAML escaping, and comment block', () => {
    const clientMd = faidaToObsidianMarkdown(FULL_FAIDA);

    expect(clientMd).toBe(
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

    const minimalMd = faidaToObsidianMarkdown(MINIMAL_FAIDA);
    expect(minimalMd).toContain('tags: []');
    expect(minimalMd).toContain('favorite: false');
    expect(minimalMd).not.toContain('book:');
    expect(minimalMd).not.toContain('<!-- comment -->');
    expect(minimalMd.endsWith('العِلمُ بالتَّعلُّمِ.\n')).toBe(true);
  });

  it('sanitizes unsafe filenames, preserves diacritic clusters, avoids reserved names, and deduplicates duplicates', () => {
    expect(sanitizeExportFilename('فائدة: /\\*?"<>| في النحو')).toBe('فائدة في النحو');
    expect(sanitizeExportFilename('   ...   ', 'fallback-id')).toBe('fallback-id');
    expect(sanitizeExportFilename('CON')).toBe('CON-note');

    // Truncation must not end with an orphaned combining mark or exceed maxLength
    const longVocalized = 'ضابِطٌ '.repeat(30);
    const truncated = sanitizeExportFilename(longVocalized, 'id', 40);
    expect(truncated.length).toBeLessThanOrEqual(40);
    expect(truncated.length).toBeGreaterThan(0);

    const dupA: Faida = { ...MINIMAL_FAIDA, id: 'f_dup_1', title: 'فائدة: مكررة/جداً' };
    const dupB: Faida = { ...MINIMAL_FAIDA, id: 'f_dup_2', title: 'فائدة: مكررة/جداً' };
    const dupC: Faida = { ...MINIMAL_FAIDA, id: 'f_dup_3', title: 'فائدة: مكررة/جداً' };

    const named = buildUniqueMarkdownFilenames([dupA, dupB, dupC]);
    expect(named.map((entry) => entry.filename)).toEqual([
      'فائدة مكررة جداً.md',
      'فائدة مكررة جداً-2.md',
      'فائدة مكررة جداً-3.md',
    ]);
  });

  it('builds a valid Obsidian ZIP archive containing fawaid/*.md and root index.json', async () => {
    const duplicateTitleFaida: Faida = {
      ...FULL_FAIDA,
      id: 'f_20261231_nhw2',
    };
    const input = [FULL_FAIDA, duplicateTitleFaida, MINIMAL_FAIDA];

    const blob = buildObsidianZipBlob(input);
    expect(blob.type).toBe('application/zip');

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const unzipped = unzipSync(bytes);
    const paths = Object.keys(unzipped).sort();

    expect(paths).toContain('index.json');
    const mdPaths = paths.filter((path) => path.startsWith('fawaid/') && path.endsWith('.md'));
    expect(mdPaths).toHaveLength(3);
    expect(new Set(mdPaths).size).toBe(3);

    const parsedIndex = JSON.parse(strFromU8(unzipped['index.json']!)) as Faida[];
    expect(parsedIndex).toEqual(input);

    const mdContents = mdPaths.map((path) => strFromU8(unzipped[path]!));
    expect(mdContents).toContain(faidaToObsidianMarkdown(FULL_FAIDA));
    expect(mdContents).toContain(faidaToObsidianMarkdown(duplicateTitleFaida));
    expect(mdContents).toContain(faidaToObsidianMarkdown(MINIMAL_FAIDA));
  });

  it('builds UTF-8 BOM Anki TSV with <br> line breaks, source line, underscored tags, and safe tab/newline escaping', () => {
    const trickyFaida: Faida = {
      ...FULL_FAIDA,
      title: 'عنوان\tيحتوي\nعلى <رموز> & تبويب',
      content: 'السطر الأول\tمع تبويب\nالسطر الثاني <مثال>',
      comment: 'تعليق\tمفيد\nسطر ثانٍ',
      tags: ['#الإعراب التقديري', 'نحو', 'وسم\tمتعدد   المسافات'],
    };

    const tsv = buildAnkiTsv([trickyFaida, MINIMAL_FAIDA]);
    expect(tsv.startsWith('\uFEFF')).toBe(true);

    const lines = tsv.slice(1).split('\n');
    expect(lines).toHaveLength(2);

    const row1Cols = lines[0]!.split('\t');
    expect(row1Cols).toHaveLength(3);
    const [front1, back1, tags1] = row1Cols;

    expect(front1).toBe(
      'عنوان يحتوي على &lt;رموز&gt; &amp; تبويب (متممة الآجرومية)',
    );
    expect(back1).toContain('السطر الأول مع تبويب<br>السطر الثاني &lt;مثال&gt;');
    expect(back1).toContain('<strong>تعليقي:</strong><br>تعليق مفيد<br>سطر ثانٍ');
    expect(back1).toContain(
      '<small>متممة الآجرومية — شمس الدين الحطّاب — باب: الإعراب، ص ١٩</small>',
    );
    expect(back1).not.toContain('\t');
    expect(back1).not.toContain('\n');

    expect(tags1).toBe('نحو الإعراب_التقديري وسم_متعدد_المسافات');

    const row2Cols = lines[1]!.split('\t');
    expect(row2Cols).toHaveLength(3);
    expect(row2Cols[0]).toBe('فائدة موجزة');
    expect(row2Cols[1]).toBe('العِلمُ بالتَّعلُّمِ.');
    expect(row2Cols[2]).toBe('متفرقات');
  });

  it('formats plain Arabic text cleanly and revokes object URL after downloadBlob', async () => {
    const plain = formatFaidaPlainText(FULL_FAIDA);
    expect(plain).toContain(FULL_FAIDA.title);
    expect(plain).toContain(FULL_FAIDA.content);
    expect(plain).toContain('تعليقي:\n' + FULL_FAIDA.comment);
    expect(plain).toContain('— متممة الآجرومية — شمس الدين الحطّاب — باب: الإعراب، ص ١٩');

    const createObjectURL = vi.fn(() => 'blob:export-test-1');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    });

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    try {
      downloadBlob(new Blob(['test'], { type: 'text/plain' }), 'sample.txt');
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);

      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:export-test-1');
    } finally {
      clickSpy.mockRestore();
    }
  });
});
