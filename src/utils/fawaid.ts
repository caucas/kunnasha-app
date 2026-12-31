import type { Category, Faida } from '../types/faida';

export interface BookGroup {
  book: string;
  author?: string;
  fawaid: Faida[];
  categories: Category[];
  latestUpdatedAt: string;
}

export function getDailyFaida(
  fawaid: readonly Faida[],
  referenceDate: Date = new Date(),
): Faida | undefined {
  if (fawaid.length === 0) {
    return undefined;
  }

  const dateKey = [
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth() + 1,
    referenceDate.getUTCDate(),
  ].join('-');

  let hash = 0;
  for (let i = 0; i < dateKey.length; i += 1) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }

  return fawaid[hash % fawaid.length];
}

export function sortFawaidNewestFirst(fawaid: readonly Faida[]): Faida[] {
  return [...fawaid].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function filterFawaidBySubstring(
  fawaid: readonly Faida[],
  rawQuery: string,
): Faida[] {
  const query = rawQuery.trim();
  if (!query) {
    return [...fawaid];
  }

  return fawaid.filter((item) => {
    const searchable = [
      item.title,
      item.content,
      item.comment ?? '',
      item.category,
      item.book ?? '',
      item.author ?? '',
      item.sourceRef ?? '',
      ...item.tags,
    ];

    return searchable.some((field) => field.includes(query));
  });
}

export function groupFawaidByBook(fawaid: readonly Faida[]): BookGroup[] {
  const map = new Map<string, BookGroup>();

  for (const item of sortFawaidNewestFirst(fawaid)) {
    const bookTitle = item.book?.trim() || 'فوائد بلا كتاب';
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
        author: item.author,
        fawaid: [item],
        categories: [item.category],
        latestUpdatedAt: item.updatedAt,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.fawaid.length !== a.fawaid.length) {
      return b.fawaid.length - a.fawaid.length;
    }
    return a.book.localeCompare(b.book, 'ar');
  });
}
