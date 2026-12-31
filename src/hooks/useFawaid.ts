import { useCallback, useEffect, useMemo, useState } from 'react';
import { liveQuery } from 'dexie';
import {
  createFaida,
  db,
  deleteFaida,
  ensureSeeded,
  toggleFavorite,
  updateFaida,
  type CreateFaidaInput,
  type KunnashaDB,
  type UpdateFaidaInput,
} from '../db/database';
import type { Faida } from '../types/faida';

export interface FawaidSuggestions {
  books: string[];
  bookAuthors: Record<string, string>;
  authors: string[];
  tags: string[];
}

export function deriveSuggestions(fawaid: readonly Faida[]): FawaidSuggestions {
  const bookSet = new Set<string>();
  const bookAuthors: Record<string, string> = {};
  const authorSet = new Set<string>();
  const tagCounts = new Map<string, number>();

  // Process newest first so book -> author picks the most recent author entered for a book
  const byRecent = [...fawaid].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  for (const item of byRecent) {
    const book = item.book?.trim();
    const author = item.author?.trim();

    if (book) {
      bookSet.add(book);
      if (author && !bookAuthors[book]) {
        bookAuthors[book] = author;
      }
    }

    if (author) {
      authorSet.add(author);
    }

    for (const tag of item.tags) {
      const cleaned = tag.trim();
      if (cleaned) {
        tagCounts.set(cleaned, (tagCounts.get(cleaned) ?? 0) + 1);
      }
    }
  }

  const books = Array.from(bookSet).sort((a, b) => a.localeCompare(b, 'ar'));
  const authors = Array.from(authorSet).sort((a, b) => a.localeCompare(b, 'ar'));
  const tags = Array.from(tagCounts.entries())
    .sort((a, b) => {
      if (b[1] !== a[1]) {
        return b[1] - a[1];
      }
      return a[0].localeCompare(b[0], 'ar');
    })
    .map(([tag]) => tag);

  return {
    books,
    bookAuthors,
    authors,
    tags,
  };
}

export function useFawaid(database: KunnashaDB = db) {
  const [fawaid, setFawaid] = useState<Faida[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;
    let subscription: { unsubscribe: () => void } | null = null;

    const init = async () => {
      try {
        await ensureSeeded(database);
        if (isCancelled) {
          return;
        }

        const observable = liveQuery(() => database.fawaid.toArray());
        subscription = observable.subscribe({
          next: (items) => {
            if (isCancelled) {
              return;
            }
            const sorted = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            setFawaid(sorted);
            setIsLoading(false);
            setError(null);
          },
          error: () => {
            if (isCancelled) {
              return;
            }
            setError('تعذّر تحميل الفوائد من التخزين المحلي');
            setIsLoading(false);
          },
        });
      } catch {
        if (!isCancelled) {
          setError('تعذّر تهيئة قاعدة البيانات المحلية');
          setIsLoading(false);
        }
      }
    };

    void init();

    return () => {
      isCancelled = true;
      subscription?.unsubscribe();
    };
  }, [database]);

  const suggestions = useMemo(() => deriveSuggestions(fawaid), [fawaid]);

  const addFaida = useCallback(
    (input: CreateFaidaInput) => createFaida(input, database),
    [database],
  );

  const editFaida = useCallback(
    (id: string, patch: UpdateFaidaInput) => updateFaida(id, patch, database),
    [database],
  );

  const removeFaida = useCallback(
    (id: string) => deleteFaida(id, database),
    [database],
  );

  const toggleFaidaFavorite = useCallback(
    (id: string) => toggleFavorite(id, database),
    [database],
  );

  return {
    fawaid,
    isLoading,
    error,
    suggestions,
    addFaida,
    editFaida,
    removeFaida,
    toggleFaidaFavorite,
  };
}
