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

const FONTS_READY_TIMEOUT_MS = 1_500;
const POST_FOCUS_CLEANUP_DELAY_MS = 400;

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
    let printTriggered = false;
    let printFrameId: number | undefined;
    let printDelayTimer: ReturnType<typeof setTimeout> | undefined;
    let postFocusTimer: ReturnType<typeof setTimeout> | undefined;
    let fontsTimeoutTimer: ReturnType<typeof setTimeout> | undefined;

    const printMediaQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;

    const clearPostFocusTimer = () => {
      if (postFocusTimer !== undefined) {
        clearTimeout(postFocusTimer);
        postFocusTimer = undefined;
      }
    };

    const detachListeners = () => {
      window.removeEventListener('afterprint', finish);
      window.removeEventListener('focus', schedulePostFocusCleanup);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (printMediaQuery) {
        if (typeof printMediaQuery.removeEventListener === 'function') {
          printMediaQuery.removeEventListener('change', handlePrintMediaChange);
        } else if (typeof printMediaQuery.removeListener === 'function') {
          printMediaQuery.removeListener(handlePrintMediaChange);
        }
      }
    };

    function finish() {
      if (finished) {
        return;
      }
      finished = true;
      clearPostFocusTimer();
      detachListeners();
      onCompleteRef.current();
    }

    function handlePrintMediaChange(event: MediaQueryListEvent) {
      if (printTriggered && !event.matches) {
        finish();
      }
    }

    function schedulePostFocusCleanup() {
      if (finished || !printTriggered) {
        return;
      }
      clearPostFocusTimer();
      postFocusTimer = setTimeout(finish, POST_FOCUS_CLEANUP_DELAY_MS);
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        schedulePostFocusCleanup();
      } else {
        clearPostFocusTimer();
      }
    }

    const triggerPrint = () => {
      if (finished) {
        return;
      }
      printTriggered = true;
      window.addEventListener('afterprint', finish);
      window.addEventListener('focus', schedulePostFocusCleanup);
      document.addEventListener('visibilitychange', handleVisibilityChange);
      if (printMediaQuery) {
        if (typeof printMediaQuery.addEventListener === 'function') {
          printMediaQuery.addEventListener('change', handlePrintMediaChange);
        } else if (typeof printMediaQuery.addListener === 'function') {
          printMediaQuery.addListener(handlePrintMediaChange);
        }
      }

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

    const schedulePrintAfterPaint = () => {
      if (finished) {
        return;
      }
      if (typeof window.requestAnimationFrame === 'function') {
        printFrameId = window.requestAnimationFrame(() => {
          printDelayTimer = setTimeout(triggerPrint, 20);
        });
      } else {
        printDelayTimer = setTimeout(triggerPrint, 20);
      }
    };

    const waitForFonts = (): Promise<void> => {
      if (
        typeof document === 'undefined' ||
        !('fonts' in document) ||
        !document.fonts?.ready
      ) {
        return Promise.resolve();
      }

      return new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) {
            return;
          }
          settled = true;
          if (fontsTimeoutTimer !== undefined) {
            clearTimeout(fontsTimeoutTimer);
            fontsTimeoutTimer = undefined;
          }
          resolve();
        };

        fontsTimeoutTimer = setTimeout(done, FONTS_READY_TIMEOUT_MS);
        document.fonts.ready.then(done, done);
      });
    };

    void waitForFonts().then(() => {
      schedulePrintAfterPaint();
    });

    return () => {
      finished = true;
      detachListeners();
      clearPostFocusTimer();
      if (printFrameId !== undefined && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(printFrameId);
      }
      if (printDelayTimer !== undefined) {
        clearTimeout(printDelayTimer);
      }
      if (fontsTimeoutTimer !== undefined) {
        clearTimeout(fontsTimeoutTimer);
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
