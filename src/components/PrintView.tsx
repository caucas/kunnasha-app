import { useEffect, useRef } from 'react';
import type { Faida } from '../types/faida';
import { buildFaidaSourceLine } from '../utils/exportFormats';
import { formatArabicDate, formatFaidaCount } from '../utils/formatters';

export interface PrintJob {
  id: number;
  title: string;
  subtitle?: string;
  fawaid: readonly Faida[];
}

interface PrintViewProps {
  job: PrintJob | null;
  onComplete: () => void;
}

const MOBILE_PRINT_CLEANUP_FALLBACK_MS = 3_000;

export function PrintView({ job, onComplete }: PrintViewProps) {
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    if (!job || job.fawaid.length === 0) {
      return;
    }

    let finished = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    let printFrameId: number | undefined;
    let printDelayTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = () => {
      if (finished) {
        return;
      }
      finished = true;
      window.removeEventListener('afterprint', finish);
      if (fallbackTimer !== undefined) {
        clearTimeout(fallbackTimer);
      }
      onCompleteRef.current();
    };

    window.addEventListener('afterprint', finish);

    const triggerPrint = () => {
      if (finished) {
        return;
      }
      fallbackTimer = setTimeout(finish, MOBILE_PRINT_CLEANUP_FALLBACK_MS);
      try {
        if (typeof window.print === 'function') {
          window.print();
        } else {
          finish();
        }
      } catch {
        finish();
      }
    };

    if (typeof window.requestAnimationFrame === 'function') {
      printFrameId = window.requestAnimationFrame(() => {
        printDelayTimer = setTimeout(triggerPrint, 20);
      });
    } else {
      printDelayTimer = setTimeout(triggerPrint, 20);
    }

    return () => {
      finished = true;
      window.removeEventListener('afterprint', finish);
      if (printFrameId !== undefined && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(printFrameId);
      }
      if (printDelayTimer !== undefined) {
        clearTimeout(printDelayTimer);
      }
      if (fallbackTimer !== undefined) {
        clearTimeout(fallbackTimer);
      }
    };
  }, [job]);

  if (!job || job.fawaid.length === 0) {
    return null;
  }

  return (
    <section
      dir="rtl"
      aria-label="نسخة الطباعة"
      className="print-view hidden print:block"
    >
      <header className="print-doc-header">
        <div className="print-doc-brand">كُنّاشة الفوائد</div>
        <h1 className="print-doc-title">{job.title}</h1>
        <p className="print-doc-meta">
          {job.subtitle ? `${job.subtitle} · ` : ''}
          {formatFaidaCount(job.fawaid.length)}
        </p>
      </header>

      <div className="print-faida-list">
        {job.fawaid.map((faida) => {
          const sourceLine = buildFaidaSourceLine(faida);
          const dateLabel = formatArabicDate(faida.createdAt);

          return (
            <article key={faida.id} className="print-faida-card">
              <div className="print-faida-top">
                <span className="print-faida-category">{faida.category}</span>
                {dateLabel && <span className="print-faida-date">{dateLabel}</span>}
              </div>

              <h2 className="print-faida-title">{faida.title}</h2>

              <div className="print-faida-content font-faida whitespace-pre-line">
                {faida.content}
              </div>

              {faida.comment?.trim() && (
                <div className="print-faida-comment">
                  <div className="print-faida-comment-label">تعليقي</div>
                  <p className="print-faida-comment-text whitespace-pre-line">
                    {faida.comment}
                  </p>
                </div>
              )}

              {(sourceLine || faida.tags.length > 0) && (
                <footer className="print-faida-footer">
                  {sourceLine && <div className="print-faida-source">{sourceLine}</div>}
                  {faida.tags.length > 0 && (
                    <div className="print-faida-tags">
                      {faida.tags.map((tag) => (
                        <span key={tag} className="print-faida-tag">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </footer>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
