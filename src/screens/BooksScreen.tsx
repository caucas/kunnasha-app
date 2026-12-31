import { useMemo, useState } from 'react';
import { ArrowRight, BookText, ChevronLeft } from 'lucide-react';
import type { Faida } from '../types/faida';
import { CategoryChip } from '../components/CategoryChip';
import { FaidaCard } from '../components/FaidaCard';
import { groupFawaidByBook } from '../utils/fawaid';
import { formatBookCount, formatFaidaCount } from '../utils/formatters';

interface BooksScreenProps {
  fawaid: readonly Faida[];
  onSelectFaida: (faida: Faida) => void;
}

export function BooksScreen({ fawaid, onSelectFaida }: BooksScreenProps) {
  const [selectedBookName, setSelectedBookName] = useState<string | null>(null);

  const bookGroups = useMemo(() => groupFawaidByBook(fawaid), [fawaid]);

  const activeBook = useMemo(
    () => bookGroups.find((group) => group.book === selectedBookName) ?? null,
    [bookGroups, selectedBookName],
  );

  if (activeBook) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setSelectedBookName(null)}
          className="inline-flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-sm font-semibold text-accent transition-colors hover:bg-accent-soft"
        >
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
          <span>العودة إلى الكتب</span>
        </button>

        <section className="featured-surface rounded-3xl p-5">
          <div className="flex items-start gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-12 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"
            >
              <BookText className="h-5 w-5" strokeWidth={1.8} />
            </span>

            <div className="min-w-0 flex-1">
              <h2 className="font-amiri text-2xl font-bold leading-snug text-ink">
                {activeBook.book}
              </h2>
              {activeBook.author && (
                <p className="mt-1 text-sm text-muted">{activeBook.author}</p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-subtle px-2.5 py-0.5 text-xs font-medium text-ink">
                  {formatFaidaCount(activeBook.fawaid.length)}
                </span>
                {activeBook.categories.map((category) => (
                  <CategoryChip key={category} category={category} />
                ))}
              </div>
            </div>
          </div>
        </section>

        <div className="space-y-3">
          {activeBook.fawaid.map((item) => (
            <FaidaCard
              key={item.id}
              faida={item}
              onSelect={onSelectFaida}
              hideBook
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold text-ink">الكتب</h2>
        <span className="text-xs font-medium text-muted">
          {formatBookCount(bookGroups.length)}
        </span>
      </div>

      <div className="space-y-3">
        {bookGroups.map((group) => (
          <article
            key={group.book}
            className="card-surface overflow-hidden rounded-2xl transition-colors hover:border-line-strong"
          >
            <button
              type="button"
              onClick={() => setSelectedBookName(group.book)}
              className="flex w-full items-center gap-3.5 p-4 text-start transition-colors hover:bg-subtle/40 active:bg-subtle/70"
            >
              <span
                aria-hidden="true"
                className="flex h-14 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"
              >
                <BookText className="h-5 w-5" strokeWidth={1.8} />
              </span>

              <div className="min-w-0 flex-1">
                <h3 className="font-amiri text-xl font-bold leading-relaxed text-ink">
                  {group.book}
                </h3>
                {group.author && (
                  <p className="mt-0.5 truncate text-xs text-muted">{group.author}</p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-subtle px-2.5 py-0.5 text-xs font-medium text-ink">
                    {formatFaidaCount(group.fawaid.length)}
                  </span>
                  {group.categories.map((category) => (
                    <CategoryChip key={category} category={category} />
                  ))}
                </div>
              </div>

              <ChevronLeft className="h-4 w-4 shrink-0 text-faint" aria-hidden="true" />
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}
