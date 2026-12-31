import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { ExtractedFaidaDraft } from '../utils/apiClient';
import { formatArabicExcerpt, formatFaidaCount } from '../utils/formatters';
import { CategoryChip } from './CategoryChip';

export interface SelectableDraft {
  localId: string;
  selected: boolean;
  draft: ExtractedFaidaDraft;
}

interface AiDraftsReviewProps {
  items: readonly SelectableDraft[];
  warning?: string | null;
  isSaving?: boolean;
  onToggleSelect: (localId: string) => void;
  onEditDraft: (localId: string) => void;
  onRemoveDraft: (localId: string) => void;
  onBackToInput: () => void;
}

export function AiDraftsReview({
  items,
  warning,
  isSaving = false,
  onToggleSelect,
  onEditDraft,
  onRemoveDraft,
  onBackToInput,
}: AiDraftsReviewProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-accent/25 bg-accent-soft/60 px-3.5 py-2.5">
        <p className="text-xs font-semibold text-accent">
          تم استخراج {formatFaidaCount(items.length)} — اختر ما تريد حفظه
        </p>
        <button
          type="button"
          onClick={onBackToInput}
          disabled={isSaving}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl px-2 py-1 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-accent-ink disabled:opacity-50"
        >
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span>رجوع</span>
        </button>
      </div>

      {warning && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-2xl border border-bronze/35 bg-bronze-soft/80 px-3.5 py-2.5 text-xs leading-relaxed text-bronze"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{warning}</span>
        </div>
      )}

      <div className="space-y-3">
        {items.map((item) => {
          const { draft, selected, localId } = item;
          const excerpt = formatArabicExcerpt(draft.content, 170);

          return (
            <article
              key={localId}
              className={`rounded-2xl border p-4 transition-colors ${
                selected
                  ? 'border-accent/45 bg-card'
                  : 'border-line bg-subtle/40 opacity-75'
              }`}
            >
              <div className="mb-2.5 flex items-start justify-between gap-2">
                <label
                  className={`inline-flex items-center gap-2.5 ${
                    isSaving ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selected}
                    disabled={isSaving}
                    onChange={() => onToggleSelect(localId)}
                    aria-label={`تحديد الفائدة: ${draft.title}`}
                    className="sr-only text-base"
                  />
                  <span
                    aria-hidden="true"
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                      selected
                        ? 'border-accent bg-accent text-accent-ink'
                        : 'border-line-strong bg-paper text-transparent'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
                  </span>
                  <CategoryChip category={draft.category} />
                </label>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => onEditDraft(localId)}
                    aria-label={`تعديل المسودة: ${draft.title}`}
                    className="inline-flex items-center gap-1 rounded-xl border border-line bg-subtle/70 px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:bg-subtle disabled:opacity-50"
                  >
                    <Pencil className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                    <span>تعديل</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => onRemoveDraft(localId)}
                    aria-label={`حذف المسودة: ${draft.title}`}
                    className="inline-flex items-center gap-1 rounded-xl border border-danger/25 bg-danger-soft/70 px-2.5 py-1 text-xs font-medium text-danger transition-colors hover:bg-danger-soft disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>حذف</span>
                  </button>
                </div>
              </div>

              <h3 className="mb-1.5 text-sm font-bold leading-relaxed text-ink">
                {draft.title}
              </h3>

              <p className="font-faida text-[1.05rem] text-ink/90">{excerpt}</p>

              {(draft.book || draft.author || draft.sourceRef) && (
                <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line/70 pt-2 text-xs text-muted">
                  {draft.book && (
                    <span className="inline-flex items-center gap-1 font-medium">
                      <BookOpen className="h-3.5 w-3.5 text-faint" aria-hidden="true" />
                      <span>{draft.book}</span>
                    </span>
                  )}
                  {draft.author && <span className="text-faint">· {draft.author}</span>}
                  {draft.sourceRef && (
                    <span className="text-faint">· {draft.sourceRef}</span>
                  )}
                </div>
              )}

              {draft.tags.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {draft.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-line bg-subtle/60 px-2 py-0.5 text-[0.7rem] text-muted"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
