import { useMemo, useState } from 'react';
import { ArrowDownUp, Download, Star, Tag, X } from 'lucide-react';
import { CATEGORIES, type Category, type Faida } from '../types/faida';
import type { BulkExportTarget } from '../components/BulkExportSheet';
import { FaidaCard } from '../components/FaidaCard';
import { sortFawaidByDate, type SortOrder } from '../utils/fawaid';
import { formatFaidaCount, toArabicDigits } from '../utils/formatters';

interface LibraryScreenProps {
  fawaid: readonly Faida[];
  allTags: readonly string[];
  selectedTag: string | null;
  onSelectTag: (tag: string | null) => void;
  onSelectFaida: (faida: Faida) => void;
  onOpenBulkExport: (target: BulkExportTarget) => void;
}

type CategoryFilter = 'all' | Category;

export function LibraryScreen({
  fawaid,
  allTags,
  selectedTag,
  onSelectTag,
  onSelectFaida,
  onOpenBulkExport,
}: LibraryScreenProps) {
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');

  const favoriteCount = useMemo(
    () => fawaid.filter((item) => item.favorite).length,
    [fawaid],
  );

  const filteredFawaid = useMemo(() => {
    const matched = fawaid.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) {
        return false;
      }
      if (favoritesOnly && !item.favorite) {
        return false;
      }
      if (selectedTag && !item.tags.includes(selectedTag)) {
        return false;
      }
      return true;
    });

    return sortFawaidByDate(matched, sortOrder);
  }, [fawaid, selectedCategory, favoritesOnly, selectedTag, sortOrder]);

  const hasActiveFilter =
    selectedCategory !== 'all' || favoritesOnly || selectedTag !== null;

  const handleResetFilters = () => {
    setSelectedCategory('all');
    setFavoritesOnly(false);
    onSelectTag(null);
  };

  const handleOpenExport = () => {
    const parts: string[] = [];
    if (selectedCategory !== 'all') {
      parts.push(`قسم ${selectedCategory}`);
    }
    if (favoritesOnly) {
      parts.push('المفضلة');
    }
    if (selectedTag) {
      parts.push(`#${selectedTag}`);
    }

    const scopeLabel =
      parts.length > 0 ? `المكتبة · ${parts.join(' · ')}` : 'جميع فوائد المكتبة';
    const filenameBase =
      parts.length > 0 ? `كناشة-${parts.join('-')}` : 'كناشة-الفوائد';

    onOpenBulkExport({
      scopeLabel,
      filenameBase,
      fawaid: filteredFawaid,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-xl font-bold text-ink">المكتبة</h2>
          <span className="text-xs font-medium text-muted">
            {formatFaidaCount(filteredFawaid.length)}
          </span>
        </div>

        <button
          type="button"
          onClick={handleOpenExport}
          disabled={filteredFawaid.length === 0}
          aria-label="تصدير الفوائد المعروضة"
          title={
            filteredFawaid.length === 0
              ? 'لا توجد فوائد للتصدير'
              : 'تصدير الفوائد المعروضة'
          }
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>تصدير</span>
        </button>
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

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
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
              className="rounded-xl px-2 py-1.5 text-xs font-medium text-accent transition-colors hover:bg-accent-soft"
            >
              عرض الكل
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="ترتيب الفوائد"
          className="inline-flex items-center rounded-xl border border-line bg-card p-0.5 text-xs"
        >
          <span className="px-1.5 text-faint" aria-hidden="true">
            <ArrowDownUp className="h-3.5 w-3.5" />
          </span>
          <button
            type="button"
            onClick={() => setSortOrder('newest')}
            aria-pressed={sortOrder === 'newest'}
            className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
              sortOrder === 'newest'
                ? 'bg-accent-soft text-accent'
                : 'text-muted hover:text-ink'
            }`}
          >
            الأحدث
          </button>
          <button
            type="button"
            onClick={() => setSortOrder('oldest')}
            aria-pressed={sortOrder === 'oldest'}
            className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
              sortOrder === 'oldest'
                ? 'bg-accent-soft text-accent'
                : 'text-muted hover:text-ink'
            }`}
          >
            الأقدم
          </button>
        </div>
      </div>

      {allTags.length > 0 && (
        <div className="space-y-2">
          {selectedTag && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-accent/30 bg-accent-soft/70 px-3.5 py-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-accent">
                <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>الوسم المفعّل: #{selectedTag}</span>
              </div>
              <button
                type="button"
                onClick={() => onSelectTag(null)}
                aria-label={`إلغاء تصفية وسم ${selectedTag}`}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-medium text-accent transition-colors hover:bg-accent hover:text-accent-ink"
              >
                <span>إلغاء</span>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <div
            role="group"
            aria-label="تصفية حسب الوسم"
            className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto py-0.5"
          >
            {allTags.map((tag) => {
              const isSelected = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSelectTag(isSelected ? null : tag)}
                  aria-pressed={isSelected}
                  className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    isSelected
                      ? 'border-accent bg-accent text-accent-ink'
                      : 'border-line bg-card text-muted hover:border-line-strong hover:text-ink'
                  }`}
                >
                  #{tag}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {filteredFawaid.length > 0 ? (
        <div className="space-y-3">
          {filteredFawaid.map((faida) => (
            <FaidaCard key={faida.id} faida={faida} onSelect={onSelectFaida} />
          ))}
        </div>
      ) : (
        <div className="card-surface rounded-2xl p-8 text-center">
          <p className="mb-1.5 text-base font-semibold text-ink">
            {selectedTag
              ? `لا توجد فوائد مطابقة للوسم #${selectedTag}`
              : favoritesOnly
                ? 'لا توجد فوائد مفضلة مطابقة'
                : 'لا توجد فوائد في هذا القسم بعد'}
          </p>
          <p className="mb-4 text-sm text-muted">
            يمكنك اختيار تصفية أخرى أو العودة لعرض جميع الفوائد المحفوظة.
          </p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="rounded-xl bg-accent-soft px-4 py-2 text-sm font-medium text-accent transition-colors hover:bg-accent hover:text-accent-ink"
            >
              عرض جميع الفوائد
            </button>
          )}
        </div>
      )}
    </div>
  );
}
