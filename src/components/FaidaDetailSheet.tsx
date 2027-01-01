import { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  FileText,
  Hash,
  MessageSquareText,
  Pencil,
  Share2,
  Star,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { Faida } from '../types/faida';
import { useScrollLock } from '../hooks/useScrollLock';
import { formatArabicDate } from '../utils/formatters';
import { CategoryChip } from './CategoryChip';
import { HighlightedText } from './HighlightedText';

interface FaidaDetailSheetProps {
  faida: Faida | null;
  highlightQuery?: string;
  suspendEscape?: boolean;
  onClose: () => void;
  onEdit: (faida: Faida) => void;
  onExport: (faida: Faida) => void;
  onToggleFavorite: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onSelectTag: (tag: string) => void;
}

interface FaidaDetailDialogProps {
  faida: Faida;
  highlightQuery?: string;
  suspendEscape?: boolean;
  onClose: () => void;
  onEdit: (faida: Faida) => void;
  onExport: (faida: Faida) => void;
  onToggleFavorite: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onSelectTag: (tag: string) => void;
}

function FaidaDetailDialog({
  faida,
  highlightQuery,
  suspendEscape = false,
  onClose,
  onEdit,
  onExport,
  onToggleFavorite,
  onDelete,
  onSelectTag,
}: FaidaDetailDialogProps) {
  useScrollLock(true);

  const [notice, setNotice] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isTogglingFavorite, setIsTogglingFavorite] = useState(false);

  useEffect(() => {
    if (suspendEscape) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isDeleting) {
        if (confirmingDelete) {
          setConfirmingDelete(false);
        } else {
          onClose();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmingDelete, isDeleting, onClose, suspendEscape]);

  const formattedDate = formatArabicDate(faida.createdAt);

  const handleToggleFavorite = async () => {
    if (isTogglingFavorite) {
      return;
    }
    setIsTogglingFavorite(true);
    try {
      await onToggleFavorite(faida.id);
    } finally {
      setIsTogglingFavorite(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (isDeleting) {
      return;
    }
    setIsDeleting(true);
    try {
      await onDelete(faida.id);
      onClose();
    } catch {
      setNotice('تعذّر حذف الفائدة، يرجى المحاولة مجدداً.');
      setConfirmingDelete(false);
      setIsDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="faida-detail-title"
    >
      <div
        className="backdrop-surface animate-fade-in fixed inset-0"
        onClick={() => {
          if (!isDeleting) {
            onClose();
          }
        }}
        aria-hidden="true"
      />

      <div className="sheet-surface animate-sheet-up relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-line sm:rounded-3xl">
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-line-strong" />
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <CategoryChip category={faida.category} size="md" />
            <button
              type="button"
              onClick={handleToggleFavorite}
              disabled={isTogglingFavorite}
              aria-pressed={faida.favorite}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                faida.favorite
                  ? 'border-bronze bg-bronze-soft text-bronze'
                  : 'border-line bg-subtle/70 text-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              <Star
                className={`h-3.5 w-3.5 ${faida.favorite ? 'fill-current' : ''}`}
                aria-hidden="true"
              />
              <span>المفضلة</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            aria-label="إغلاق"
            title="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-subtle/60 text-muted transition-colors hover:bg-subtle hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <h2
            id="faida-detail-title"
            className="text-xl font-bold leading-relaxed text-ink"
          >
            <HighlightedText text={faida.title} query={highlightQuery} />
          </h2>

          <div className="font-faida whitespace-pre-line text-[1.22rem] leading-[2.15] text-ink">
            <HighlightedText text={faida.content} query={highlightQuery} />
          </div>

          {faida.comment && (
            <section
              aria-labelledby="faida-comment-heading"
              className="rounded-2xl border-s-2 border-s-accent bg-subtle/80 p-4"
            >
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-accent">
                <MessageSquareText className="h-4 w-4" aria-hidden="true" />
                <h3 id="faida-comment-heading">تعليقي</h3>
              </div>
              <p className="text-sm leading-relaxed text-ink/90">
                <HighlightedText text={faida.comment} query={highlightQuery} />
              </p>
            </section>
          )}

          <section
            aria-label="بيانات المصدر"
            className="space-y-2.5 rounded-2xl border border-line bg-subtle/50 p-4 text-sm"
          >
            <dl className="space-y-2.5">
              <div className="flex items-start gap-2.5">
                <dt className="flex shrink-0 items-center gap-1.5 text-muted">
                  <Hash className="h-4 w-4 text-faint" aria-hidden="true" />
                  <span>القسم:</span>
                </dt>
                <dd className="font-medium text-ink">{faida.category}</dd>
              </div>

              {faida.book && (
                <div className="flex items-start gap-2.5">
                  <dt className="flex shrink-0 items-center gap-1.5 text-muted">
                    <BookOpen className="h-4 w-4 text-faint" aria-hidden="true" />
                    <span>الكتاب:</span>
                  </dt>
                  <dd className="font-medium text-ink">
                    <HighlightedText text={faida.book} query={highlightQuery} />
                  </dd>
                </div>
              )}

              {faida.author && (
                <div className="flex items-start gap-2.5">
                  <dt className="flex shrink-0 items-center gap-1.5 text-muted">
                    <User className="h-4 w-4 text-faint" aria-hidden="true" />
                    <span>المؤلف:</span>
                  </dt>
                  <dd className="font-medium text-ink">
                    <HighlightedText text={faida.author} query={highlightQuery} />
                  </dd>
                </div>
              )}

              {faida.sourceRef && (
                <div className="flex items-start gap-2.5">
                  <dt className="flex shrink-0 items-center gap-1.5 text-muted">
                    <FileText className="h-4 w-4 text-faint" aria-hidden="true" />
                    <span>المرجع:</span>
                  </dt>
                  <dd className="font-medium text-ink">
                    <HighlightedText text={faida.sourceRef} query={highlightQuery} />
                  </dd>
                </div>
              )}

              {formattedDate && (
                <div className="flex items-start gap-2.5">
                  <dt className="flex shrink-0 items-center gap-1.5 text-muted">
                    <Calendar className="h-4 w-4 text-faint" aria-hidden="true" />
                    <span>التاريخ:</span>
                  </dt>
                  <dd className="font-medium text-ink">{formattedDate}</dd>
                </div>
              )}
            </dl>

            {faida.tags.length > 0 && (
              <div className="border-t border-line pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {faida.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onSelectTag(tag)}
                      aria-label={`تصفية المكتبة حسب وسم ${tag}`}
                      className="rounded-full border border-line bg-card px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent"
                    >
                      #<HighlightedText text={tag} query={highlightQuery} />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="border-t border-line bg-card px-5 pt-3 pb-safe">
          {confirmingDelete ? (
            <div
              role="alertdialog"
              aria-labelledby="delete-confirm-title"
              aria-describedby="delete-confirm-desc"
              className="mb-3.5 rounded-2xl border border-danger/30 bg-danger-soft p-4"
            >
              <h3 id="delete-confirm-title" className="text-sm font-bold text-danger">
                حذف الفائدة؟
              </h3>
              <p
                id="delete-confirm-desc"
                className="mt-1 text-xs leading-relaxed text-ink/85"
              >
                هل أنت متأكد من حذف هذه الفائدة نهائياً؟ لا يمكن التراجع عن هذا الإجراء.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={isDeleting}
                  className="rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-50"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={isDeleting}
                  className="rounded-xl bg-danger px-3 py-2 text-xs font-semibold text-danger-ink transition-colors hover:bg-danger-hover disabled:opacity-60"
                >
                  {isDeleting ? 'جارٍ الحذف...' : 'تأكيد الحذف'}
                </button>
              </div>
            </div>
          ) : (
            <>
              {notice && (
                <div
                  role="status"
                  aria-live="polite"
                  className="mb-3 rounded-xl bg-bronze-soft px-3.5 py-2 text-center text-xs font-medium text-bronze"
                >
                  {notice}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 pb-3.5">
                <button
                  type="button"
                  onClick={() => onEdit(faida)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-subtle/70 px-3 py-2.5 text-xs font-semibold text-ink transition-colors hover:bg-subtle"
                >
                  <Pencil className="h-4 w-4 text-muted" aria-hidden="true" />
                  <span>تعديل</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setNotice(null);
                    onExport(faida);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-subtle/70 px-3 py-2.5 text-xs font-semibold text-ink transition-colors hover:bg-subtle"
                >
                  <Share2 className="h-4 w-4 text-muted" aria-hidden="true" />
                  <span>مشاركة / تصدير</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setNotice(null);
                    setConfirmingDelete(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-danger/25 bg-danger-soft/70 px-3 py-2.5 text-xs font-semibold text-danger transition-colors hover:bg-danger-soft"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>حذف</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function FaidaDetailSheet({
  faida,
  highlightQuery,
  suspendEscape,
  onClose,
  onEdit,
  onExport,
  onToggleFavorite,
  onDelete,
  onSelectTag,
}: FaidaDetailSheetProps) {
  if (!faida) {
    return null;
  }

  return (
    <FaidaDetailDialog
      key={faida.id}
      faida={faida}
      highlightQuery={highlightQuery}
      suspendEscape={suspendEscape}
      onClose={onClose}
      onEdit={onEdit}
      onExport={onExport}
      onToggleFavorite={onToggleFavorite}
      onDelete={onDelete}
      onSelectTag={onSelectTag}
    />
  );
}
