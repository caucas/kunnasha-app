import { RefreshCw } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

export function PwaUpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-16 z-40 mx-auto max-w-lg px-4 print:hidden"
    >
      <div className="sheet-surface animate-fade-in flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/35 px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-ink">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </span>
          <span>يتوفر تحديث جديد للتطبيق</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            className="rounded-xl border border-line bg-subtle/70 px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            لاحقاً
          </button>
          <button
            type="button"
            onClick={() => void updateServiceWorker(true)}
            className="rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            تحديث الآن
          </button>
        </div>
      </div>
    </div>
  );
}
