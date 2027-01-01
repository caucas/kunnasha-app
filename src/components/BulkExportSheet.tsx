import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  FileArchive,
  Layers,
  Printer,
  X,
} from 'lucide-react';
import type { Faida } from '../types/faida';
import { useScrollLock } from '../hooks/useScrollLock';
import {
  buildAnkiTsvBlob,
  buildObsidianZipBlob,
  downloadBlob,
  sanitizeExportFilename,
} from '../utils/exportFormats';
import { formatFaidaCount } from '../utils/formatters';

export interface BulkExportTarget {
  scopeLabel: string;
  subtitle?: string;
  filenameBase: string;
  fawaid: readonly Faida[];
}

interface BulkExportSheetProps {
  target: BulkExportTarget | null;
  suspendEscape?: boolean;
  onPrint: (fawaid: readonly Faida[], title: string, subtitle?: string) => void;
  onClose: () => void;
}

interface BulkExportDialogProps {
  target: BulkExportTarget;
  suspendEscape?: boolean;
  onPrint: (fawaid: readonly Faida[], title: string, subtitle?: string) => void;
  onClose: () => void;
}

function BulkExportDialog({
  target,
  suspendEscape = false,
  onPrint,
  onClose,
}: BulkExportDialogProps) {
  useScrollLock(true);

  const [isExportingZip, setIsExportingZip] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const count = target.fawaid.length;
  const isEmpty = count === 0;
  const safeBase = sanitizeExportFilename(target.filenameBase, 'kunnasha-fawaid');

  useEffect(() => {
    if (suspendEscape) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isExportingZip) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExportingZip, onClose, suspendEscape]);

  const handleExportZip = () => {
    if (isEmpty || isExportingZip) {
      return;
    }
    setIsExportingZip(true);
    setError(null);
    setNotice(null);
    try {
      const zipBlob = buildObsidianZipBlob(target.fawaid);
      downloadBlob(zipBlob, `${safeBase}.zip`);
      setNotice('تم تنزيل أرشيف Obsidian (ZIP) بنجاح.');
    } catch {
      setError('تعذّر إنشاء أرشيف ZIP — يرجى المحاولة مجدداً.');
    } finally {
      setIsExportingZip(false);
    }
  };

  const handleExportAnki = () => {
    if (isEmpty) {
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const tsvBlob = buildAnkiTsvBlob(target.fawaid);
      downloadBlob(tsvBlob, `${safeBase}.tsv`);
      setNotice('تم تنزيل رزمة بطاقات Anki (.tsv) بنجاح.');
    } catch {
      setError('تعذّر إنشاء ملف Anki — يرجى المحاولة مجدداً.');
    }
  };

  const handlePrintPdf = () => {
    if (isEmpty) {
      return;
    }
    setError(null);
    onPrint(target.fawaid, target.scopeLabel, target.subtitle);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-export-title"
    >
      <div
        className="backdrop-surface animate-fade-in fixed inset-0"
        onClick={() => {
          if (!isExportingZip) {
            onClose();
          }
        }}
        aria-hidden="true"
      />

      <div className="sheet-surface animate-sheet-up relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-line sm:rounded-3xl">
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-line-strong" />
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent"
            >
              <Download className="h-4 w-4" strokeWidth={2} />
            </span>
            <h2 id="bulk-export-title" className="text-lg font-bold text-ink">
              تصدير الفوائد
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isExportingZip}
            aria-label="إغلاق"
            title="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-subtle/60 text-muted transition-colors hover:bg-subtle hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 pt-4 pb-safe">
          <div className="rounded-2xl border border-line bg-subtle/60 px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-ink">{target.scopeLabel}</span>
              <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
                {formatFaidaCount(count)}
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              {isEmpty
                ? 'لا توجد فوائد مطابقة للتصدير حالياً — عدّل التصفية أو أضف فوائد جديدة.'
                : 'سيتم تصدير الفوائد المعروضة حالياً بصيغة محلية جاهزة للنسخ الاحتياطي أو المراجعة.'}
            </p>
          </div>

          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-2xl border border-accent/25 bg-accent-soft px-3.5 py-2.5 text-xs font-semibold text-accent"
            >
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-2xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-2.5 pb-4">
            <button
              type="button"
              onClick={handleExportZip}
              disabled={isEmpty || isExportingZip}
              className="flex w-full items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3.5 text-start transition-colors hover:bg-subtle/60 disabled:opacity-50"
            >
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"
              >
                <FileArchive className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-ink">
                  {isExportingZip ? 'جارٍ تجهيز الأرشيف...' : 'أرشيف Obsidian (ZIP)'}
                </div>
                <div className="text-xs text-muted">
                  ملفات Markdown داخل مجلد fawaid مع فهرس index.json للنسخ الاحتياطي
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={handleExportAnki}
              disabled={isEmpty || isExportingZip}
              className="flex w-full items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3.5 text-start transition-colors hover:bg-subtle/60 disabled:opacity-50"
            >
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-bronze-soft text-bronze"
              >
                <Layers className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-ink">رزمة بطاقات Anki (.tsv)</div>
                <div className="text-xs text-muted">
                  ملف جدولي بترميز UTF-8 جاهز للاستيراد المباشر في Anki
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={isEmpty || isExportingZip}
              className="flex w-full items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3.5 text-start transition-colors hover:bg-subtle/60 disabled:opacity-50"
            >
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-subtle text-ink"
              >
                <Printer className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-ink">طباعة / حفظ PDF</div>
                <div className="text-xs text-muted">
                  نسخة طباعة عربية منسّقة بخط Amiri لجميع الفوائد المحددة
                </div>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BulkExportSheet({
  target,
  suspendEscape,
  onPrint,
  onClose,
}: BulkExportSheetProps) {
  if (!target) {
    return null;
  }

  return (
    <BulkExportDialog
      key={`${target.scopeLabel}-${target.fawaid.length}`}
      target={target}
      suspendEscape={suspendEscape}
      onPrint={onPrint}
      onClose={onClose}
    />
  );
}
