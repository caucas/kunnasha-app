import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

export function PwaUpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  const [isUpdating, setIsUpdating] = useState(false);

  if (!needRefresh) {
    return null;
  }

  const handleUpdate = async () => {
    if (isUpdating) {
      return;
    }
    setIsUpdating(true);
    try {
      await updateServiceWorker(true);
    } catch {
      setIsUpdating(false);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto max-w-lg px-4 pt-3 print:hidden"
    >
      <div className="sheet-surface animate-fade-in flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/35 px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-ink">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isUpdating ? 'animate-spin' : ''}`}
            />
          </span>
          <span>يتوفر تحديث جديد للتطبيق</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isUpdating}
            onClick={() => setNeedRefresh(false)}
            className="rounded-xl border border-line bg-subtle/70 px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:bg-subtle hover:text-ink disabled:opacity-50"
          >
            لاحقاً
          </button>
          <button
            type="button"
            disabled={isUpdating}
            onClick={() => void handleUpdate()}
            className="rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-60"
          >
            {isUpdating ? 'جارٍ التحديث...' : 'تحديث الآن'}
          </button>
        </div>
      </div>
    </div>
  );
}
