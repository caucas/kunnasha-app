import { strToU8, zipSync } from 'fflate';
import type { Faida } from '../types/faida';
import { splitArabicClusters } from './exportPng';

const FORBIDDEN_FILENAME_CHARS_RE = /[/\\:*?"<>|]/g;
const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const UTF8_BOM = '\uFEFF';

function stripControlChars(value: string): string {
  let output = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    output += code <= 0x1f || code === 0x7f ? ' ' : value[i]!;
  }
  return output;
}

export function escapeYamlString(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');

  return `"${escaped}"`;
}

export function faidaToObsidianMarkdown(faida: Faida): string {
  const frontmatter: string[] = [
    '---',
    `id: ${escapeYamlString(faida.id)}`,
    `title: ${escapeYamlString(faida.title)}`,
    `category: ${escapeYamlString(faida.category)}`,
  ];

  if (faida.book?.trim()) {
    frontmatter.push(`book: ${escapeYamlString(faida.book.trim())}`);
  }

  if (faida.author?.trim()) {
    frontmatter.push(`author: ${escapeYamlString(faida.author.trim())}`);
  }

  if (faida.sourceRef?.trim()) {
    frontmatter.push(`sourceRef: ${escapeYamlString(faida.sourceRef.trim())}`);
  }

  if (faida.tags.length > 0) {
    frontmatter.push('tags:');
    for (const tag of faida.tags) {
      frontmatter.push(`  - ${escapeYamlString(tag)}`);
    }
  } else {
    frontmatter.push('tags: []');
  }

  frontmatter.push(`favorite: ${faida.favorite ? 'true' : 'false'}`);
  frontmatter.push(`createdAt: ${escapeYamlString(faida.createdAt)}`);
  frontmatter.push(`updatedAt: ${escapeYamlString(faida.updatedAt)}`);
  frontmatter.push('---');

  const sections: string[] = [frontmatter.join('\n'), faida.content.trim()];

  const comment = faida.comment?.trim();
  if (comment) {
    sections.push(`<!-- comment -->\n${comment}`);
  }

  return `${sections.join('\n\n')}\n`;
}

function truncateBySafeClusters(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  const clusters = splitArabicClusters(value);
  let output = '';

  for (const cluster of clusters) {
    if (output.length + cluster.length > maxLength) {
      break;
    }
    output += cluster;
  }

  return output.trim();
}

export function sanitizeExportFilename(
  rawName: string,
  fallback = 'faida',
  maxLength = 72,
): string {
  const cleaned = stripControlChars(rawName)
    .replace(FORBIDDEN_FILENAME_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s-]+|[.\s-]+$/g, '');

  let bounded = truncateBySafeClusters(cleaned, maxLength).replace(
    /^[.\s-]+|[.\s-]+$/g,
    '',
  );

  if (!bounded) {
    bounded = fallback;
  }

  if (WINDOWS_RESERVED_NAME_RE.test(bounded)) {
    bounded = `${bounded}-note`;
  }

  return bounded;
}

export interface NamedFaidaFile {
  faida: Faida;
  filename: string;
}

export function buildUniqueMarkdownFilenames(
  fawaid: readonly Faida[],
): NamedFaidaFile[] {
  const used = new Set<string>();

  return fawaid.map((faida) => {
    const base = sanitizeExportFilename(faida.title, faida.id, 68);
    let candidate = base;
    let suffix = 2;

    while (used.has(candidate.toLowerCase())) {
      const tag = `-${suffix}`;
      const prefix = truncateBySafeClusters(base, 68 - tag.length).replace(
        /[.\s-]+$/g,
        '',
      );
      candidate = `${prefix || faida.id}${tag}`;
      suffix += 1;
    }

    used.add(candidate.toLowerCase());

    return {
      faida,
      filename: `${candidate}.md`,
    };
  });
}

export function buildObsidianMarkdownBlob(faida: Faida): Blob {
  return new Blob([faidaToObsidianMarkdown(faida)], {
    type: 'text/markdown;charset=utf-8',
  });
}

export function buildObsidianZipBlob(fawaid: readonly Faida[]): Blob {
  const namedFiles = buildUniqueMarkdownFilenames(fawaid);
  const archiveEntries: Record<string, Uint8Array> = {
    'index.json': strToU8(`${JSON.stringify(fawaid, null, 2)}\n`),
  };

  for (const { faida, filename } of namedFiles) {
    archiveEntries[`fawaid/${filename}`] = strToU8(faidaToObsidianMarkdown(faida));
  }

  const zipped = zipSync(archiveEntries, { level: 6 });
  return new Blob([new Uint8Array(zipped)], { type: 'application/zip' });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeTsvSingleLine(value: string): string {
  return value
    .replace(/\t+/g, ' ')
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeTsvMultilineHtml(value: string): string {
  const normalized = value.replace(/\t+/g, ' ').replace(/\r\n|\r/g, '\n').trim();
  return escapeHtml(normalized).replace(/\n/g, '<br>');
}

function formatAnkiTagToken(rawTag: string): string {
  return rawTag
    .replace(/^#+/, '')
    .replace(/[\t\r\n]+/g, ' ')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function buildFaidaSourceLine(faida: Faida): string {
  return [faida.book?.trim(), faida.author?.trim(), faida.sourceRef?.trim()]
    .filter((segment): segment is string => Boolean(segment))
    .join(' — ');
}

const ANKI_TSV_HEADERS = [
  '#separator:tab',
  '#html:true',
  '#tags column:3',
] as const;

export const DOWNLOAD_REVOKE_DELAY_MS = 30_000;

export function buildAnkiTsv(fawaid: readonly Faida[]): string {
  const rows: string[] = [];

  for (const faida of fawaid) {
    const cleanTitle = escapeHtml(sanitizeTsvSingleLine(faida.title));
    const cleanBook = faida.book?.trim()
      ? escapeHtml(sanitizeTsvSingleLine(faida.book))
      : '';
    const front = cleanBook ? `${cleanTitle} (${cleanBook})` : cleanTitle;

    const backParts: string[] = [sanitizeTsvMultilineHtml(faida.content)];

    if (faida.comment?.trim()) {
      backParts.push(
        `<strong>تعليقي:</strong><br>${sanitizeTsvMultilineHtml(faida.comment)}`,
      );
    }

    const sourceLine = buildFaidaSourceLine(faida);
    if (sourceLine) {
      backParts.push(`<small>${escapeHtml(sanitizeTsvSingleLine(sourceLine))}</small>`);
    }

    const back = backParts.join('<br><br>');

    const seenTags = new Set<string>();
    const normalizedTags: string[] = [];
    for (const rawTag of [faida.category, ...faida.tags]) {
      const token = formatAnkiTagToken(rawTag);
      if (token && !seenTags.has(token)) {
        seenTags.add(token);
        normalizedTags.push(token);
      }
    }

    rows.push(`${front}\t${back}\t${normalizedTags.join(' ')}`);
  }

  return `${UTF8_BOM}${[...ANKI_TSV_HEADERS, ...rows].join('\n')}`;
}

export function buildAnkiTsvBlob(fawaid: readonly Faida[]): Blob {
  return new Blob([buildAnkiTsv(fawaid)], {
    type: 'text/tab-separated-values;charset=utf-8',
  });
}

export function formatFaidaPlainText(faida: Faida): string {
  const parts: string[] = [faida.title.trim(), faida.content.trim()];

  if (faida.comment?.trim()) {
    parts.push(`تعليقي:\n${faida.comment.trim()}`);
  }

  const sourceLine = buildFaidaSourceLine(faida);
  if (sourceLine) {
    parts.push(`— ${sourceLine}`);
  }

  return parts.join('\n\n');
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';

  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, DOWNLOAD_REVOKE_DELAY_MS);
  }
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to legacy textarea fallback
    }
  }

  if (typeof document === 'undefined') {
    throw new Error('تعذّر نسخ النص إلى الحافظة');
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);

  try {
    textarea.select();
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    if (!ok) {
      throw new Error('تعذّر نسخ النص إلى الحافظة');
    }
  } finally {
    textarea.remove();
  }
}
