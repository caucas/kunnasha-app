import type { Faida } from '../types/faida';
import { formatArabicExcerpt } from './formatters';

export interface CharSpan {
  start: number;
  end: number; // exclusive index in original string
}

export interface NormalizedArabicResult {
  normalized: string;
  map: CharSpan[];
}

export interface HighlightSegment {
  text: string;
  highlight: boolean;
}

const ARABIC_STRIP_CHAR_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/;

const ARABIC_CHAR_MAP: Record<string, string> = {
  '\u0623': '\u0627', // أ -> ا
  '\u0625': '\u0627', // إ -> ا
  '\u0622': '\u0627', // آ -> ا
  '\u0671': '\u0627', // ٱ -> ا
  '\u0629': '\u0647', // ة -> ه
  '\u0649': '\u064A', // ى -> ي
  '\u0624': '\u0648', // ؤ -> و
  '\u0626': '\u064A', // ئ -> ي
};

function isStrippedArabicMark(ch: string): boolean {
  return ARABIC_STRIP_CHAR_RE.test(ch);
}

function foldArabicChar(ch: string): string {
  return ARABIC_CHAR_MAP[ch] ?? ch.toLowerCase();
}

export function normalizeArabicWithMap(input: string): NormalizedArabicResult {
  const chars: string[] = [];
  const map: CharSpan[] = [];

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i] ?? '';

    if (isStrippedArabicMark(ch)) {
      const last = map[map.length - 1];
      if (last) {
        last.end = i + 1;
      }
      continue;
    }

    chars.push(foldArabicChar(ch));
    map.push({ start: i, end: i + 1 });
  }

  return {
    normalized: chars.join(''),
    map,
  };
}

export function normalizeArabic(input: string): string {
  return normalizeArabicWithMap(input).normalized;
}

export function tokenizeArabicQuery(query: string): string[] {
  const rawTokens = query.trim().split(/\s+/);
  const seen = new Set<string>();
  const tokens: string[] = [];

  for (const raw of rawTokens) {
    if (!raw) {
      continue;
    }
    const normalized = normalizeArabic(raw);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      tokens.push(normalized);
    }
  }

  return tokens;
}

export function searchFawaid(fawaid: readonly Faida[], query: string): Faida[] {
  const tokens = tokenizeArabicQuery(query);
  if (tokens.length === 0) {
    return [];
  }

  const normalizedPhrase = tokens.join(' ');
  const scored: Array<{ faida: Faida; score: number }> = [];

  for (const faida of fawaid) {
    const fields: Array<{ value: string; weight: number }> = [
      { value: normalizeArabic(faida.title), weight: 10 },
      { value: normalizeArabic(faida.book ?? ''), weight: 8 },
      { value: normalizeArabic(faida.tags.join(' ')), weight: 6 },
      { value: normalizeArabic(faida.author ?? ''), weight: 5 },
      { value: normalizeArabic(faida.category), weight: 4 },
      { value: normalizeArabic(faida.sourceRef ?? ''), weight: 3 },
      { value: normalizeArabic(faida.content), weight: 3 },
      { value: normalizeArabic(faida.comment ?? ''), weight: 2 },
    ];

    let allMatched = true;
    let score = 0;

    for (const token of tokens) {
      let tokenMatched = false;
      for (const field of fields) {
        if (field.value && field.value.includes(token)) {
          tokenMatched = true;
          score += field.weight;
        }
      }
      if (!tokenMatched) {
        allMatched = false;
        break;
      }
    }

    if (!allMatched) {
      continue;
    }

    if (tokens.length > 1) {
      if (fields[0]?.value.includes(normalizedPhrase)) {
        score += 6;
      }
      if (fields[1]?.value.includes(normalizedPhrase)) {
        score += 4;
      }
      if (fields[6]?.value.includes(normalizedPhrase)) {
        score += 2;
      }
    }

    scored.push({ faida, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return b.faida.createdAt.localeCompare(a.faida.createdAt);
  });

  return scored.map((entry) => entry.faida);
}

export function getHighlightSegments(text: string, query: string): HighlightSegment[] {
  if (!text) {
    return [];
  }

  const tokens = tokenizeArabicQuery(query);
  if (tokens.length === 0) {
    return [{ text, highlight: false }];
  }

  const { normalized, map } = normalizeArabicWithMap(text);
  if (!normalized || map.length === 0) {
    return [{ text, highlight: false }];
  }

  const ranges: CharSpan[] = [];

  for (const token of tokens) {
    let searchFrom = 0;
    while (searchFrom < normalized.length) {
      const matchIndex = normalized.indexOf(token, searchFrom);
      if (matchIndex === -1) {
        break;
      }

      const startSpan = map[matchIndex];
      const endSpan = map[matchIndex + token.length - 1];
      if (startSpan && endSpan) {
        ranges.push({
          start: startSpan.start,
          end: endSpan.end,
        });
      }

      searchFrom = matchIndex + 1;
    }
  }

  if (ranges.length === 0) {
    return [{ text, highlight: false }];
  }

  ranges.sort((a, b) => {
    if (a.start !== b.start) {
      return a.start - b.start;
    }
    return a.end - b.end;
  });

  const merged: CharSpan[] = [];
  for (const range of ranges) {
    const prev = merged[merged.length - 1];
    if (prev && range.start <= prev.end) {
      prev.end = Math.max(prev.end, range.end);
    } else {
      merged.push({ start: range.start, end: range.end });
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;

  for (const range of merged) {
    if (range.start > cursor) {
      segments.push({
        text: text.slice(cursor, range.start),
        highlight: false,
      });
    }

    if (range.end > range.start) {
      segments.push({
        text: text.slice(range.start, range.end),
        highlight: true,
      });
    }

    cursor = range.end;
  }

  if (cursor < text.length) {
    segments.push({
      text: text.slice(cursor),
      highlight: false,
    });
  }

  return segments;
}

export function getSearchExcerpt(
  text: string,
  maxBaseChars: number,
  query?: string,
): string {
  const defaultExcerpt = formatArabicExcerpt(text, maxBaseChars);
  if (!query) {
    return defaultExcerpt;
  }

  const tokens = tokenizeArabicQuery(query);
  if (tokens.length === 0) {
    return defaultExcerpt;
  }

  // If the standard opening excerpt already contains a match, keep it clean from the start
  if (getHighlightSegments(defaultExcerpt, query).some((segment) => segment.highlight)) {
    return defaultExcerpt;
  }

  const flat = text.replace(/\s+/g, ' ').trim();
  const { normalized, map } = normalizeArabicWithMap(flat);

  let earliestNormIndex = -1;
  for (const token of tokens) {
    const idx = normalized.indexOf(token);
    if (idx !== -1 && (earliestNormIndex === -1 || idx < earliestNormIndex)) {
      earliestNormIndex = idx;
    }
  }

  if (earliestNormIndex === -1) {
    return defaultExcerpt;
  }

  const contextBefore = Math.min(28, Math.floor(maxBaseChars / 4));
  const windowNormStart = Math.max(0, earliestNormIndex - contextBefore);
  let sliceStart = map[windowNormStart]?.start ?? 0;

  // Snap forward to a word boundary when slicing inside the string so we never cut a word
  if (sliceStart > 0) {
    const prevChar = flat[sliceStart - 1];
    if (prevChar && prevChar !== ' ') {
      const nextSpace = flat.indexOf(' ', sliceStart);
      const matchOrigStart = map[earliestNormIndex]?.start ?? sliceStart;
      if (nextSpace !== -1 && nextSpace < matchOrigStart) {
        sliceStart = nextSpace + 1;
      }
    }
  }

  const windowed = formatArabicExcerpt(flat.slice(sliceStart), maxBaseChars);
  return sliceStart > 0 ? `…${windowed}` : windowed;
}
