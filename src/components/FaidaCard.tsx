import { BookOpen, ChevronLeft, Star } from 'lucide-react';
import type { Faida } from '../types/faida';
import { formatArabicExcerpt } from '../utils/formatters';
import { CategoryChip } from './CategoryChip';

interface FaidaCardProps {
  faida: Faida;
  onSelect: (faida: Faida) => void;
  hideBook?: boolean;
}

export function FaidaCard({ faida, onSelect, hideBook = false }: FaidaCardProps) {
  const excerpt = formatArabicExcerpt(faida.content, 118);

  return (
    <article className="card-surface overflow-hidden rounded-2xl transition-colors hover:border-line-strong">
      <button
        type="button"
        onClick={() => onSelect(faida)}
        className="block w-full p-4 text-start transition-colors hover:bg-subtle/40 active:bg-subtle/70"
      >
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <CategoryChip category={faida.category} />

          <div className="flex items-center gap-2">
            {faida.favorite && (
              <span
                className="inline-flex items-center text-bronze"
                aria-label="في المفضلة"
                title="في المفضلة"
              >
                <Star className="h-4 w-4 fill-current" aria-hidden="true" />
              </span>
            )}
            <ChevronLeft className="h-4 w-4 text-faint" aria-hidden="true" />
          </div>
        </div>

        <h3 className="mb-2 text-[0.98rem] font-semibold leading-relaxed text-ink">
          {faida.title}
        </h3>

        <p className="font-faida text-[1.0625rem] text-ink/90">{excerpt}</p>

        {!hideBook && faida.book && (
          <div className="mt-3 flex items-center gap-1.5 border-t border-line/70 pt-2.5 text-xs leading-relaxed text-muted">
            <BookOpen className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden="true" />
            <span className="min-w-0 truncate py-0.5 font-medium">{faida.book}</span>
            {faida.sourceRef && (
              <>
                <span className="text-faint" aria-hidden="true">
                  ·
                </span>
                <span className="truncate py-0.5 text-faint">{faida.sourceRef}</span>
              </>
            )}
          </div>
        )}

        {hideBook && faida.sourceRef && (
          <div className="mt-3 border-t border-line/70 pt-2.5 text-xs leading-relaxed text-faint">
            {faida.sourceRef}
          </div>
        )}
      </button>
    </article>
  );
}
