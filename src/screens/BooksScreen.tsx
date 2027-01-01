import { useMemo, useState } from 'react';
import { ArrowRight, BookText, ChevronLeft, Download, FileText } from 'lucide-react';
import type { Faida } from '../types/faida';
import type { BulkExportTarget } from '../components/BulkExportSheet';
import { CategoryChip } from '../components/CategoryChip';
import { FaidaCard } from '../components/FaidaCard';
import { groupFawaidByBook } from '../utils/fawaid';
import { formatBookCount, formatFaidaCount } from '../utils/formatters';

interface BooksScreenProps {
  fawaid: readonly Faida[];
  onSelectFaida: (faida: Faida) => void;
  onOpenBulkExport: (target: BulkExportTarget) => void;
}

export function BooksScreen({
  fawaid,
  onSelectFaida,
  onOpenBulkExport,
}: BooksScreenProps) {
  const [selectedBookName, setSelectedBookName] = useState<string | null>(null);

  const bookGroups = useMemo(() => groupFawaidByBook(fawaid), [fawaid]);

  const activeBook = useMemo(
    () => bookGroups.find((group) => group.book === selectedBookName) ?? null,
    [bookGroups, selectedBookName],
  );

  const namedBooksCount = useMemo(
    () => bookGroups.filter((group) => !group.isUntitled).length,
    [bookGroups],
  );

  if (activeBook) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedBookName(null)}
            className="inline-flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-sm font-semibold text-accent transition-colors hover:bg-accent-soft"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            <span>العودة إلى الكتب</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onOpenBulkExport({
                scopeLabel: activeBook.book,
                subtitle: activeBook.author,
                filenameBase: activeBook.book,
                fawaid: activeBook.fawaid,
              })
            }
            disabled={activeBook.fawaid.length === 0}
            aria-label={`تصدير فوائد ${activeBook.book}`}
            title="تصدير فوائد هذا الكتاب"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>تصدير</span>
          </button>
        </div>

        <section className="featured-surface rounded-3xl p-5">
          <div className="flex items-start gap-3.5">
            <span
              aria-hidden="true"
              className="flex h-12 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"
            >
              {activeBook.isUntitled ? (
                <FileText className="h-5 w-5" strokeWidth={1.8} />
              ) : (
                <BookText className="h-5 w-5" strokeWidth={1.8} />
              )}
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
          {formatBookCount(namedBooksCount)}
        </span>
      </div>

      {bookGroups.length === 0 ? (
        <div className="card-surface rounded-2xl p-8 text-center">
          <p className="mb-1.5 text-base font-semibold text-ink">لا توجد كتب بعد</p>
          <p className="text-sm text-muted">
            عند إضافة فوائد مع اسم الكتاب ستظهر هنا مجمّعة تلقائياً.
          </p>
        </div>
      ) : (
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
                  className={`flex h-14 w-11 shrink-0 items-center justify-center rounded-xl ${
                    group.isUntitled
                      ? 'bg-subtle text-muted'
                      : 'bg-accent-soft text-accent'
                  }`}
                >
                  {group.isUntitled ? (
                    <FileText className="h-5 w-5" strokeWidth={1.8} />
                  ) : (
                    <BookText className="h-5 w-5" strokeWidth={1.8} />
                  )}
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
      )}
    </div>
  );
}
