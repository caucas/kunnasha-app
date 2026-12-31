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
  User,
  X,
} from 'lucide-react';
import type { Faida } from '../types/faida';
import { useScrollLock } from '../hooks/useScrollLock';
import { formatArabicDate } from '../utils/formatters';
import { CategoryChip } from './CategoryChip';

interface FaidaDetailSheetProps {
  faida: Faida | null;
  onClose: () => void;
}

interface FaidaDetailDialogProps {
  faida: Faida;
  onClose: () => void;
}

function FaidaDetailDialog({ faida, onClose }: FaidaDetailDialogProps) {
  useScrollLock(true);

  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const formattedDate = formatArabicDate(faida.createdAt);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="faida-detail-title"
    >
      <div
        className="backdrop-surface animate-fade-in fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="sheet-surface animate-sheet-up relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-line sm:rounded-3xl">
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-line-strong" />
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <CategoryChip category={faida.category} size="md" />
            {faida.favorite && (
              <span className="inline-flex items-center gap-1 rounded-full bg-bronze-soft px-2.5 py-1 text-xs font-medium text-bronze">
                <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>المفضلة</span>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            title="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-subtle/60 text-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <h2
            id="faida-detail-title"
            className="text-xl font-bold leading-relaxed text-ink"
          >
            {faida.title}
          </h2>

          <div className="font-faida whitespace-pre-line text-[1.22rem] leading-[2.15] text-ink">
            {faida.content}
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
              <p className="text-sm leading-relaxed text-ink/90">{faida.comment}</p>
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
                  <dd className="font-medium text-ink">{faida.book}</dd>
                </div>
              )}

              {faida.author && (
                <div className="flex items-start gap-2.5">
                  <dt className="flex shrink-0 items-center gap-1.5 text-muted">
                    <User className="h-4 w-4 text-faint" aria-hidden="true" />
                    <span>المؤلف:</span>
                  </dt>
                  <dd className="font-medium text-ink">{faida.author}</dd>
                </div>
              )}

              {faida.sourceRef && (
                <div className="flex items-start gap-2.5">
                  <dt className="flex shrink-0 items-center gap-1.5 text-muted">
                    <FileText className="h-4 w-4 text-faint" aria-hidden="true" />
                    <span>المرجع:</span>
                  </dt>
                  <dd className="font-medium text-ink">{faida.sourceRef}</dd>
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
                    <span
                      key={tag}
                      className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs text-muted"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="border-t border-line bg-card px-5 pt-3 pb-safe">
          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="mb-3 rounded-xl bg-bronze-soft px-3.5 py-2 text-center text-xs font-medium text-bronze"
            >
              {notice}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 pb-3.5">
            <button
              type="button"
              onClick={() =>
                setNotice('قريباً — سيتوفر تعديل الفوائد في المرحلة القادمة.')
              }
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-subtle/70 px-3.5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-subtle"
            >
              <Pencil className="h-4 w-4 text-muted" aria-hidden="true" />
              <span>تعديل</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setNotice('قريباً — ستتوفر المشاركة والتصدير في المراحل القادمة.')
              }
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-subtle/70 px-3.5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-subtle"
            >
              <Share2 className="h-4 w-4 text-muted" aria-hidden="true" />
              <span>مشاركة / تصدير</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function FaidaDetailSheet({ faida, onClose }: FaidaDetailSheetProps) {
  if (!faida) {
    return null;
  }

  return <FaidaDetailDialog key={faida.id} faida={faida} onClose={onClose} />;
}
