import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudOff,
  CloudUpload,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  RefreshCw,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { useScrollLock } from '../hooks/useScrollLock';
import type { SyncMode } from '../hooks/useSync';
import type { Faida } from '../types/faida';
import type { LoginResult } from '../utils/apiClient';
import {
  formatArabicDateTime,
  formatFaidaCount,
  formatPendingChangesCount,
} from '../utils/formatters';

interface SyncSheetProps {
  isOpen: boolean;
  mode: SyncMode;
  isSyncing: boolean;
  isOnline: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  syncError: string | null;
  customLocalNotes: readonly Faida[];
  onLogin: (passcode: string) => Promise<LoginResult>;
  onLogout: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onRefreshSession: () => Promise<void>;
  onUploadLocalNotes: () => Promise<void>;
  onClose: () => void;
}

type SyncDialogProps = Omit<SyncSheetProps, 'isOpen'>;

function SyncDialog({
  mode,
  isSyncing,
  isOnline,
  pendingCount,
  lastSyncedAt,
  syncError,
  customLocalNotes,
  onLogin,
  onLogout,
  onSyncNow,
  onRefreshSession,
  onUploadLocalNotes,
  onClose,
}: SyncDialogProps) {
  useScrollLock(true);

  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Re-probe session when opening the sheet if not authenticated and online
  // (e.g., recovering after starting the app offline on production)
  useEffect(() => {
    if (mode !== 'authenticated' && isOnline) {
      void onRefreshSession();
    }
    // Intentionally triggered once on sheet open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isLoggingOut) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLoggingOut, onClose]);

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!passcode) {
      setLoginError('يرجى إدخال رمز الدخول');
      return;
    }

    setIsSubmitting(true);
    setLoginError(null);
    try {
      const result = await onLogin(passcode);
      if (result.ok) {
        setPasscode('');
      } else {
        setLoginError(result.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogoutClick = async () => {
    setIsLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setIsLoggingOut(false);
    }
  };

  const formattedLastSync = lastSyncedAt ? formatArabicDateTime(lastSyncedAt) : null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-sheet-title"
    >
      <div
        className="backdrop-surface animate-fade-in fixed inset-0"
        onClick={() => {
          if (!isLoggingOut) {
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
              <Cloud className="h-4 w-4" strokeWidth={2} />
            </span>
            <h2 id="sync-sheet-title" className="text-lg font-bold text-ink">
              المزامنة والحساب
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isLoggingOut}
            aria-label="إغلاق"
            title="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-subtle/60 text-muted transition-colors hover:bg-subtle hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 pt-5 pb-safe">
          {mode === 'authenticated' ? (
            <div className="space-y-4 pb-3">
              <div className="rounded-2xl border border-line bg-subtle/60 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                    {isOnline ? (
                      <CheckCircle2
                        className="h-4 w-4 text-accent"
                        aria-hidden="true"
                      />
                    ) : (
                      <WifiOff className="h-4 w-4 text-bronze" aria-hidden="true" />
                    )}
                    <span>
                      {isOnline
                        ? 'متصل بمزامنة GitHub'
                        : 'وضع عدم الاتصال — تُحفظ التغييرات محلياً'}
                    </span>
                  </div>
                </div>

                <dl className="space-y-1.5 text-xs text-muted">
                  <div className="flex items-center justify-between gap-2">
                    <dt>آخر مزامنة:</dt>
                    <dd className="font-medium text-ink">
                      {formattedLastSync || 'لم تتم المزامنة بعد'}
                    </dd>
                  </div>

                  {pendingCount > 0 && (
                    <div className="flex items-center justify-between gap-2 text-bronze">
                      <dt className="inline-flex items-center gap-1">
                        <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>تغييرات في قائمة الانتظار:</span>
                      </dt>
                      <dd className="font-semibold">
                        {formatPendingChangesCount(pendingCount)}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              {syncError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-2xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{syncError}</span>
                </div>
              )}

              {customLocalNotes.length > 0 && (
                <div className="rounded-2xl border border-bronze/35 bg-bronze-soft/70 p-4 space-y-2.5">
                  <p className="text-xs leading-relaxed text-ink">
                    لديك{' '}
                    <span className="font-semibold">
                      {formatFaidaCount(customLocalNotes.length)}
                    </span>{' '}
                    محلية لم تُرفع إلى السحابة بعد. يمكنك رفعها الآن إلى GitHub.
                  </p>
                  <button
                    type="button"
                    onClick={() => void onUploadLocalNotes()}
                    disabled={isSyncing}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-bronze px-3.5 py-2 text-xs font-semibold text-bronze-ink transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    <span>رفع الملاحظات المحلية</span>
                  </button>
                </div>
              )}

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void onSyncNow()}
                  disabled={isSyncing || !isOnline}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{isSyncing ? 'جارٍ المزامنة...' : 'مزامنة الآن'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleLogoutClick()}
                  disabled={isLoggingOut || isSyncing}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-line bg-subtle/70 px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-subtle disabled:opacity-60"
                >
                  <LogOut
                    className="h-4 w-4 scale-x-[-1] text-muted"
                    aria-hidden="true"
                  />
                  <span>{isLoggingOut ? 'جارٍ تسجيل الخروج...' : 'تسجيل الخروج'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4 pb-3">
              {mode === 'local' && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-subtle/70 p-3.5 text-xs leading-relaxed text-muted">
                  <CloudOff
                    className="mt-0.5 h-4 w-4 shrink-0 text-faint"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-ink">
                      المزامنة غير متاحة حالياً — يعمل التطبيق محلياً
                    </p>
                    <p className="mt-1">
                      تُحفظ جميع فوائدك بأمان في المتصفح، وتتفعّل المزامنة السحابية عند النشر على الخادم.
                    </p>
                  </div>
                </div>
              )}

              {mode === 'offline' && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-bronze/35 bg-bronze-soft/70 p-3.5 text-xs leading-relaxed text-muted">
                  <WifiOff
                    className="mt-0.5 h-4 w-4 shrink-0 text-bronze"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-ink">
                      تعذّر الاتصال بالخادم حالياً
                    </p>
                    <p className="mt-1">
                      تحقّق من اتصال الإنترنت ثم جرّب تسجيل الدخول مجدداً — فوائدك محفوظة محلياً بأمان.
                    </p>
                  </div>
                </div>
              )}

              <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
                <div className="space-y-2">
                  <label
                    htmlFor="sync-passcode-input"
                    className="flex items-center gap-1.5 text-sm font-semibold text-ink"
                  >
                    <Lock className="h-4 w-4 text-muted" aria-hidden="true" />
                    <span>رمز الدخول</span>
                  </label>
                  <p className="text-xs leading-relaxed text-muted">
                    أدخل رمز الدخول للمزامنة مع GitHub
                  </p>

                  <div className="relative">
                    <input
                      id="sync-passcode-input"
                      type={showPasscode ? 'text' : 'password'}
                      value={passcode}
                      onChange={(event) => {
                        setPasscode(event.target.value);
                        if (loginError) {
                          setLoginError(null);
                        }
                      }}
                      autoComplete="current-password"
                      placeholder="أدخل رمز الدخول..."
                      className="w-full rounded-2xl border border-line bg-paper py-2.5 ps-3.5 pe-11 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPasscode((prev) => !prev)}
                      aria-label={
                        showPasscode ? 'إخفاء رمز الدخول' : 'إظهار رمز الدخول'
                      }
                      className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-muted transition-colors hover:bg-subtle hover:text-ink"
                    >
                      {showPasscode ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {(loginError || syncError) && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-2xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{loginError ?? syncError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-60"
                >
                  {isSubmitting ? 'جارٍ التحقق...' : 'تسجيل الدخول والمزامنة'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SyncSheet({ isOpen, ...props }: SyncSheetProps) {
  if (!isOpen) {
    return null;
  }

  return <SyncDialog {...props} />;
}
