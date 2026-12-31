import {
  AlertCircle,
  BookMarked,
  Cloud,
  CloudOff,
  CloudUpload,
  Moon,
  RefreshCw,
  Sun,
  WifiOff,
} from 'lucide-react';
import type { SyncVisualState } from '../hooks/useSync';
import { formatPendingChangesCount, toArabicDigits } from '../utils/formatters';

interface HeaderProps {
  isDark: boolean;
  onToggleTheme: () => void;
  syncVisualState: SyncVisualState;
  pendingCount: number;
  onOpenSync: () => void;
}

function getSyncAriaLabel(state: SyncVisualState, pendingCount: number): string {
  switch (state) {
    case 'syncing':
      return 'المزامنة والحساب — جارٍ المزامنة';
    case 'synced':
      return 'المزامنة والحساب — متزامن مع السحابة';
    case 'pending':
      return `المزامنة والحساب — ${formatPendingChangesCount(pendingCount)} بانتظار الرفع`;
    case 'error':
      return 'المزامنة والحساب — تعذّرت المزامنة';
    case 'offline':
      return 'المزامنة والحساب — تعذّر الاتصال بالخادم';
    case 'unauthenticated':
      return 'المزامنة والحساب — غير مسجّل الدخول';
    case 'local':
    default:
      return 'المزامنة والحساب — الوضع المحلي';
  }
}

export function Header({
  isDark,
  onToggleTheme,
  syncVisualState,
  pendingCount,
  onOpenSync,
}: HeaderProps) {
  const toggleLabel = isDark ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن';
  const syncLabel = getSyncAriaLabel(syncVisualState, pendingCount);

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-paper/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-lg items-center justify-between gap-2 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"
          >
            <BookMarked className="h-5 w-5" strokeWidth={1.9} />
          </span>
          <h1 className="py-0.5 font-amiri text-[1.4rem] font-bold leading-normal text-ink">
            كُنّاشة الفوائد
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenSync}
            aria-label={syncLabel}
            title={syncLabel}
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border bg-card transition-colors hover:bg-subtle active:scale-95 ${
              syncVisualState === 'error'
                ? 'border-danger/40 text-danger'
                : syncVisualState === 'pending' || syncVisualState === 'offline'
                  ? 'border-bronze/50 text-bronze'
                  : syncVisualState === 'synced' || syncVisualState === 'syncing'
                    ? 'border-accent/40 text-accent'
                    : 'border-line text-muted'
            }`}
          >
            {syncVisualState === 'syncing' && (
              <RefreshCw
                className="h-[1.15rem] w-[1.15rem] animate-spin"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            )}
            {syncVisualState === 'synced' && (
              <Cloud className="h-[1.15rem] w-[1.15rem]" strokeWidth={1.9} aria-hidden="true" />
            )}
            {syncVisualState === 'pending' && (
              <CloudUpload
                className="h-[1.15rem] w-[1.15rem]"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            )}
            {syncVisualState === 'error' && (
              <AlertCircle
                className="h-[1.15rem] w-[1.15rem]"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            )}
            {syncVisualState === 'offline' && (
              <WifiOff
                className="h-[1.15rem] w-[1.15rem]"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            )}
            {(syncVisualState === 'local' || syncVisualState === 'unauthenticated') && (
              <CloudOff
                className="h-[1.15rem] w-[1.15rem]"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            )}

            {pendingCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute -top-1.5 -end-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-bronze px-1 text-[0.65rem] font-bold text-bronze-ink"
              >
                {toArabicDigits(pendingCount)}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={toggleLabel}
            title={toggleLabel}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-card text-ink transition-colors hover:bg-subtle active:scale-95"
          >
            {isDark ? (
              <Sun className="h-5 w-5 text-bronze" strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <Moon className="h-5 w-5 text-muted" strokeWidth={1.9} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
