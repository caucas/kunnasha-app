import { BookOpen, Home, Library, Plus } from 'lucide-react';

export type NavTab = 'home' | 'library' | 'books';

interface BottomNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenAdd: () => void;
}

const NAV_ITEMS: ReadonlyArray<{
  id: NavTab;
  label: string;
  icon: typeof Home;
}> = [
  { id: 'home', label: 'الرئيسية', icon: Home },
  { id: 'library', label: 'المكتبة', icon: Library },
  { id: 'books', label: 'الكتب', icon: BookOpen },
];

export function BottomNav({ activeTab, onSelectTab, onOpenAdd }: BottomNavProps) {
  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 z-30 fab-offset">
        <div className="mx-auto flex max-w-lg justify-end px-4">
          <button
            type="button"
            onClick={onOpenAdd}
            aria-label="إضافة فائدة جديدة"
            title="إضافة فائدة جديدة"
            className="pointer-events-auto fab-shadow flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-accent-ink transition-transform hover:bg-accent-hover active:scale-95"
          >
            <Plus className="h-6 w-6" strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>
      </div>

      <nav
        aria-label="التنقل الرئيسي"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/95 backdrop-blur-md pb-safe"
      >
        <div className="mx-auto grid max-w-lg grid-cols-3 gap-1 px-3 py-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-1 rounded-2xl py-2 text-xs transition-colors ${
                  isActive
                    ? 'bg-accent-soft font-semibold text-accent'
                    : 'font-medium text-muted hover:bg-subtle hover:text-ink'
                }`}
              >
                <Icon
                  className="h-5 w-5"
                  strokeWidth={isActive ? 2.2 : 1.8}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
