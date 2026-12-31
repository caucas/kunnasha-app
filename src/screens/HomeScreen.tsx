import { useMemo, useState } from 'react';
import { BookOpen, ChevronLeft, Plus, Search, Sparkles, X } from 'lucide-react';
import type { Faida } from '../types/faida';
import { CategoryChip } from '../components/CategoryChip';
import { FaidaCard } from '../components/FaidaCard';
import { searchFawaid } from '../utils/arabicSearch';
import { getDailyFaida, sortFawaidNewestFirst } from '../utils/fawaid';
import { formatArabicExcerpt, formatFaidaCount } from '../utils/formatters';

interface HomeScreenProps {
  fawaid: readonly Faida[];
  referenceDate?: Date;
  onSelectFaida: (faida: Faida, searchQuery?: string) => void;
  onGoToLibrary: () => void;
  onOpenAdd: () => void;
}

export function HomeScreen({
  fawaid,
  referenceDate,
  onSelectFaida,
  onGoToLibrary,
  onOpenAdd,
}: HomeScreenProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const trimmedQuery = searchQuery.trim();
  const dailyFaida = useMemo(
    () => getDailyFaida(fawaid, referenceDate),
    [fawaid, referenceDate],
  );
  const recentFawaid = useMemo(() => sortFawaidNewestFirst(fawaid), [fawaid]);
  const searchResults = useMemo(
    () => (trimmedQuery ? searchFawaid(fawaid, trimmedQuery) : []),
    [fawaid, trimmedQuery],
  );

  return (
    <div className="space-y-6">
      <section aria-label="البحث السريع">
        <div className="relative">
          <label htmlFor="home-search-input" className="sr-only">
            ابحث في الفوائد والكتب والوسوم
          </label>
          <Search
            className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint"
            aria-hidden="true"
          />
          <input
            id="home-search-input"
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="ابحث في الفوائد والكتب والوسوم..."
            className="w-full rounded-2xl border border-line bg-card py-3 ps-10 pe-10 text-base text-ink placeholder:text-faint transition-colors focus:border-accent focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="مسح البحث"
              className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-muted transition-colors hover:bg-subtle hover:text-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {trimmedQuery ? (
        <section aria-label="نتائج البحث" className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink">نتائج البحث</h2>
            <span className="text-xs font-medium text-muted">
              {formatFaidaCount(searchResults.length)}
            </span>
          </div>

          {searchResults.length > 0 ? (
            <div className="space-y-3">
              {searchResults.map((faida) => (
                <FaidaCard
                  key={faida.id}
                  faida={faida}
                  highlightQuery={trimmedQuery}
                  onSelect={(item) => onSelectFaida(item, trimmedQuery)}
                />
              ))}
            </div>
          ) : (
            <div className="card-surface rounded-2xl p-8 text-center">
              <p className="mb-1.5 text-base font-semibold text-ink">
                لا توجد نتائج مطابقة للبحث
              </p>
              <p className="mb-4 text-sm text-muted">
                جرّب كلمة أخرى من عنوان الفائدة أو النص أو الكتاب أو الوسوم.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="rounded-xl bg-accent-soft px-4 py-2 text-sm font-medium text-accent transition-colors hover:bg-accent hover:text-accent-ink"
              >
                مسح البحث
              </button>
            </div>
          )}
        </section>
      ) : fawaid.length === 0 ? (
        <section className="card-surface rounded-3xl p-8 text-center">
          <p className="mb-1.5 text-base font-bold text-ink">
            كُنّاشتك فارغة حالياً
          </p>
          <p className="mb-5 text-sm leading-relaxed text-muted">
            ابدأ بتدوين أول فائدة علمية من قراءاتك أو دروسك لتجدها هنا دائماً.
          </p>
          <button
            type="button"
            onClick={onOpenAdd}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>إضافة أول فائدة</span>
          </button>
        </section>
      ) : (
        <>
          {dailyFaida && (
            <section aria-labelledby="daily-faida-heading">
              <div className="featured-surface rounded-3xl p-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-bronze">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <h2 id="daily-faida-heading">فائدة اليوم</h2>
                  </div>
                  <CategoryChip category={dailyFaida.category} />
                </div>

                <h3 className="mb-2.5 text-lg font-bold leading-relaxed text-ink">
                  {dailyFaida.title}
                </h3>

                <p className="font-faida text-[1.125rem] text-ink">
                  {formatArabicExcerpt(dailyFaida.content, 175)}
                </p>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-line/80 pt-3.5">
                  <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
                    <BookOpen className="h-4 w-4 shrink-0 text-bronze" aria-hidden="true" />
                    <span className="truncate font-medium">
                      {dailyFaida.book ?? 'فائدة مختارة'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectFaida(dailyFaida)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:scale-95"
                  >
                    <span>عرض كاملة</span>
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </section>
          )}

          <section aria-labelledby="recent-fawaid-heading" className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 id="recent-fawaid-heading" className="text-base font-bold text-ink">
                أُضيف حديثاً
              </h2>
              <button
                type="button"
                onClick={onGoToLibrary}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent transition-colors hover:text-accent-hover"
              >
                <span>عرض المكتبة</span>
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3">
              {recentFawaid.map((faida) => (
                <FaidaCard
                  key={faida.id}
                  faida={faida}
                  onSelect={(item) => onSelectFaida(item)}
                />
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
