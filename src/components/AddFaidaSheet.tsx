import { useEffect, useState, type FormEvent } from 'react';
import { Camera, PenLine, Sparkles, X } from 'lucide-react';
import { CATEGORIES } from '../types/faida';
import { useScrollLock } from '../hooks/useScrollLock';

type AddMode = 'ai' | 'manual';

interface AddFaidaSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

interface AddFaidaDialogProps {
  onClose: () => void;
}

function AddFaidaDialog({ onClose }: AddFaidaDialogProps) {
  useScrollLock(true);

  const [mode, setMode] = useState<AddMode>('ai');
  const [stubNotice, setStubNotice] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleClose = () => {
    onClose();
  };

  const handleSwitchMode = (nextMode: AddMode) => {
    setMode(nextMode);
    setStubNotice(null);
  };

  const handleStubSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStubNotice(
      mode === 'ai'
        ? 'قريباً — الاستخراج بالذكاء الاصطناعي سيتوفر في المرحلة الرابعة.'
        : 'قريباً — حفظ الفوائد محلياً سيتوفر في المرحلة الثانية.',
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-faida-sheet-title"
    >
      <div
        className="backdrop-surface animate-fade-in fixed inset-0"
        onClick={handleClose}
        aria-hidden="true"
      />

      <div className="sheet-surface animate-sheet-up relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-line sm:rounded-3xl">
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-line-strong" />
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 id="add-faida-sheet-title" className="text-lg font-bold text-ink">
            إضافة فائدة جديدة
          </h2>

          <button
            type="button"
            onClick={handleClose}
            aria-label="إغلاق"
            title="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-subtle/60 text-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="border-b border-line px-5 py-3">
          <div
            role="tablist"
            aria-label="طريقة إضافة الفائدة"
            className="grid grid-cols-2 gap-1.5 rounded-2xl bg-subtle p-1"
          >
            <button
              id="add-tab-ai"
              type="button"
              role="tab"
              aria-selected={mode === 'ai'}
              aria-controls="add-panel-ai"
              onClick={() => handleSwitchMode('ai')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${
                mode === 'ai'
                  ? 'bg-card text-accent shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>بالذكاء الاصطناعي</span>
            </button>

            <button
              id="add-tab-manual"
              type="button"
              role="tab"
              aria-selected={mode === 'manual'}
              aria-controls="add-panel-manual"
              onClick={() => handleSwitchMode('manual')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${
                mode === 'manual'
                  ? 'bg-card text-accent shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <PenLine className="h-4 w-4" aria-hidden="true" />
              <span>يدوياً</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={handleStubSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto px-5 py-5">
            {mode === 'ai' ? (
              <div
                id="add-panel-ai"
                role="tabpanel"
                aria-labelledby="add-tab-ai"
                className="space-y-4"
              >
                <div className="rounded-2xl border border-dashed border-line-strong bg-subtle/60 p-6 text-center">
                  <span
                    aria-hidden="true"
                    className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent"
                  >
                    <Camera className="h-6 w-6" strokeWidth={1.8} />
                  </span>
                  <p className="text-sm font-semibold text-ink">
                    التقاط أو اختيار صورة صفحة من كتاب
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    تُستخدم الصورة للاستخراج النصي الفوري فقط ولا تُحفظ في التخزين.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="ai-source-text"
                    className="block text-sm font-medium text-ink"
                  >
                    أو الصق نصاً لاستخراج الفائدة
                  </label>
                  <textarea
                    id="ai-source-text"
                    rows={4}
                    placeholder="الصق فقرة من كتاب أو مقالة لاستخراج العنوان والنص والوسوم تلقائياً..."
                    className="w-full rounded-2xl border border-line bg-paper px-3.5 py-3 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div
                id="add-panel-manual"
                role="tabpanel"
                aria-labelledby="add-tab-manual"
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-title"
                    className="block text-sm font-medium text-ink"
                  >
                    العنوان
                  </label>
                  <input
                    id="manual-title"
                    type="text"
                    placeholder="مثال: ضابط الإعراب التقديري..."
                    className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-content"
                    className="block text-sm font-medium text-ink"
                  >
                    نص الفائدة
                  </label>
                  <textarea
                    id="manual-content"
                    rows={4}
                    placeholder="اكتب نص الفائدة هنا مع التشكيل عند الحاجة..."
                    className="font-faida w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-category"
                    className="block text-sm font-medium text-ink"
                  >
                    القسم
                  </label>
                  <select
                    id="manual-category"
                    defaultValue={CATEGORIES[0]}
                    className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink focus:border-accent focus:outline-none"
                  >
                    {CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="manual-book"
                      className="block text-sm font-medium text-ink"
                    >
                      الكتاب أو المصدر
                    </label>
                    <input
                      id="manual-book"
                      type="text"
                      placeholder="مثال: متممة الآجرومية"
                      className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="manual-author"
                      className="block text-sm font-medium text-ink"
                    >
                      المؤلف
                    </label>
                    <input
                      id="manual-author"
                      type="text"
                      placeholder="مثال: شمس الدين الحطّاب"
                      className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-source-ref"
                    className="block text-sm font-medium text-ink"
                  >
                    المرجع أو الصفحة
                  </label>
                  <input
                    id="manual-source-ref"
                    type="text"
                    placeholder="مثال: ج ١ ص ٤٥"
                    className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-comment"
                    className="block text-sm font-medium text-ink"
                  >
                    تعليقي (اختياري)
                  </label>
                  <textarea
                    id="manual-comment"
                    rows={2}
                    placeholder="أضف تعليقك أو ربطك الشخصي..."
                    className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-tags"
                    className="block text-sm font-medium text-ink"
                  >
                    الوسوم
                  </label>
                  <input
                    id="manual-tags"
                    type="text"
                    placeholder="مثال: الإعراب، الفقه، طلب العلم"
                    className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-line bg-card px-5 pt-3 pb-safe">
            {stubNotice && (
              <div
                role="status"
                aria-live="polite"
                className="mb-3 rounded-xl bg-bronze-soft px-3.5 py-2 text-center text-xs font-medium text-bronze"
              >
                {stubNotice}
              </div>
            )}

            <div className="pb-3.5">
              <button
                type="submit"
                className="w-full rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:scale-[0.99]"
              >
                {mode === 'ai' ? 'استخراج بالذكاء الاصطناعي' : 'حفظ الفائدة'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AddFaidaSheet({ isOpen, onClose }: AddFaidaSheetProps) {
  if (!isOpen) {
    return null;
  }

  return <AddFaidaDialog onClose={onClose} />;
}
