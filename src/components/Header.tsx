import { BookMarked, Moon, Sun } from 'lucide-react';

interface HeaderProps {
  isDark: boolean;
  onToggleTheme: () => void;
}

export function Header({ isDark, onToggleTheme }: HeaderProps) {
  const toggleLabel = isDark ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن';

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-paper/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"
          >
            <BookMarked className="h-5 w-5" strokeWidth={1.9} />
          </span>
          <h1 className="py-0.5 font-amiri text-[1.45rem] font-bold leading-normal text-ink">
            كُنّاشة الفوائد
          </h1>
        </div>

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
    </header>
  );
}
