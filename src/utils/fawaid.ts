import type { Category, Faida } from '../types/faida';

export const UNTITLED_BOOK_LABEL = 'فوائد بدون كتاب';

export interface BookGroup {
  book: string;
  isUntitled: boolean;
  author?: string;
  fawaid: Faida[];
  categories: Category[];
  latestUpdatedAt: string;
}

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}

export function getDailyFaida(
  fawaid: readonly Faida[],
  referenceDate: Date = new Date(),
): Faida | undefined {
  if (fawaid.length === 0) {
    return undefined;
  }

  const dateKey = getLocalDateKey(referenceDate);
  let best = fawaid[0]!;
  let bestScore = hashString(`${dateKey}:${best.id}`);

  for (let i = 1; i < fawaid.length; i += 1) {
    const candidate = fawaid[i]!;
    const score = hashString(`${dateKey}:${candidate.id}`);
    if (score > bestScore || (score === bestScore && candidate.id < best.id)) {
      best = candidate;
      bestScore = score;
    }
  }

  return best;
}

export type SortOrder = 'newest' | 'oldest';

export function sortFawaidByDate(
  fawaid: readonly Faida[],
  order: SortOrder = 'newest',
): Faida[] {
  return [...fawaid].sort((a, b) => {
    const cmp = a.createdAt.localeCompare(b.createdAt);
    if (cmp !== 0) {
      return order === 'newest' ? -cmp : cmp;
    }
    return a.id.localeCompare(b.id);
  });
}

export function sortFawaidNewestFirst(fawaid: readonly Faida[]): Faida[] {
  return sortFawaidByDate(fawaid, 'newest');
}

export function groupFawaidByBook(fawaid: readonly Faida[]): BookGroup[] {
  const map = new Map<string, BookGroup>();

  for (const item of sortFawaidNewestFirst(fawaid)) {
    const trimmedBook = item.book?.trim();
    const isUntitled = !trimmedBook;
    const bookTitle = trimmedBook || UNTITLED_BOOK_LABEL;
    const existing = map.get(bookTitle);

    if (existing) {
      existing.fawaid.push(item);
      if (!existing.author && item.author) {
        existing.author = item.author;
      }
      if (!existing.categories.includes(item.category)) {
        existing.categories.push(item.category);
      }
      if (item.updatedAt > existing.latestUpdatedAt) {
        existing.latestUpdatedAt = item.updatedAt;
      }
    } else {
      map.set(bookTitle, {
        book: bookTitle,
        isUntitled,
        author: isUntitled ? undefined : item.author,
        fawaid: [item],
        categories: [item.category],
        latestUpdatedAt: item.updatedAt,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.isUntitled !== b.isUntitled) {
      return a.isUntitled ? 1 : -1;
    }
    if (b.fawaid.length !== a.fawaid.length) {
      return b.fawaid.length - a.fawaid.length;
    }
    return a.book.localeCompare(b.book, 'ar');
  });
}
