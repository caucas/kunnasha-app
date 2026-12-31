import { useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import { CATEGORIES, type Category, type Faida } from '../types/faida';
import { FaidaCard } from '../components/FaidaCard';
import { sortFawaidNewestFirst } from '../utils/fawaid';
import { formatFaidaCount, toArabicDigits } from '../utils/formatters';

interface LibraryScreenProps {
  fawaid: readonly Faida[];
  onSelectFaida: (faida: Faida) => void;
}

type CategoryFilter = 'all' | Category;

export function LibraryScreen({ fawaid, onSelectFaida }: LibraryScreenProps) {
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  const sortedFawaid = useMemo(() => sortFawaidNewestFirst(fawaid), [fawaid]);

  const favoriteCount = useMemo(
    () => sortedFawaid.filter((item) => item.favorite).length,
    [sortedFawaid],
  );

  const filteredFawaid = useMemo(() => {
    return sortedFawaid.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) {
        return false;
      }
      if (favoritesOnly && !item.favorite) {
        return false;
      }
      return true;
    });
  }, [sortedFawaid, selectedCategory, favoritesOnly]);

  const hasActiveFilter = selectedCategory !== 'all' || favoritesOnly;

  const handleResetFilters = () => {
    setSelectedCategory('all');
    setFavoritesOnly(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold text-ink">المكتبة</h2>
        <span className="text-xs font-medium text-muted">
          {formatFaidaCount(filteredFawaid.length)}
        </span>
      </div>

      <div
        role="group"
        aria-label="تصفية حسب القسم"
        className="no-scrollbar flex max-w-full items-center gap-2 overflow-x-auto py-1"
      >
        <button
          type="button"
          onClick={() => setSelectedCategory('all')}
          aria-pressed={selectedCategory === 'all'}
          className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
            selectedCategory === 'all'
              ? 'border-accent bg-accent text-accent-ink'
              : 'border-line bg-card text-muted hover:border-line-strong hover:text-ink'
          }`}
        >
          الكل
        </button>

        {CATEGORIES.map((category) => {
          const isSelected = selectedCategory === category;

          return (
            <button
              key={category}
              type="button"
              onClick={() => setSelectedCategory(category)}
              aria-pressed={isSelected}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
                isSelected
                  ? 'border-accent bg-accent text-accent-ink'
                  : 'border-line bg-card text-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              {category}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setFavoritesOnly((prev) => !prev)}
          aria-pressed={favoritesOnly}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
            favoritesOnly
              ? 'border-bronze bg-bronze-soft text-bronze'
              : 'border-line bg-card text-muted hover:border-line-strong hover:text-ink'
          }`}
        >
          <Star
            className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-current' : ''}`}
            aria-hidden="true"
          />
          <span>المفضلة</span>
          <span className="opacity-80">({toArabicDigits(favoriteCount)})</span>
        </button>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={handleResetFilters}
            className="text-xs font-medium text-accent transition-colors hover:text-accent-hover"
          >
            عرض الكل
          </button>
        )}
      </div>

      {filteredFawaid.length > 0 ? (
        <div className="space-y-3">
          {filteredFawaid.map((faida) => (
            <FaidaCard key={faida.id} faida={faida} onSelect={onSelectFaida} />
          ))}
        </div>
      ) : (
        <div className="card-surface rounded-2xl p-8 text-center">
          <p className="mb-1.5 text-base font-semibold text-ink">
            {favoritesOnly
              ? 'لا توجد فوائد مفضلة مطابقة'
              : 'لا توجد فوائد في هذا القسم بعد'}
          </p>
          <p className="mb-4 text-sm text-muted">
            يمكنك اختيار قسم آخر أو العودة لعرض جميع الفوائد المحفوظة.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="rounded-xl bg-accent-soft px-4 py-2 text-sm font-medium text-accent transition-colors hover:bg-accent hover:text-accent-ink"
          >
            عرض جميع الفوائد
          </button>
        </div>
      )}
    </div>
  );
}
