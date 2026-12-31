import { useCallback, useState } from 'react';
import { MOCK_FAWAID } from './data/mockFawaid';
import type { Faida } from './types/faida';
import { useTheme } from './hooks/useTheme';
import { Header } from './components/Header';
import { BottomNav, type NavTab } from './components/BottomNav';
import { FaidaDetailSheet } from './components/FaidaDetailSheet';
import { AddFaidaSheet } from './components/AddFaidaSheet';
import { HomeScreen } from './screens/HomeScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { BooksScreen } from './screens/BooksScreen';

export function App() {
  const { isDark, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [selectedFaida, setSelectedFaida] = useState<Faida | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);

  const handleSelectTab = useCallback((tab: NavTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0 });
    }
  }, []);

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <Header isDark={isDark} onToggleTheme={toggleTheme} />

      <main className="mx-auto max-w-lg px-4 pt-5 pb-safe-nav">
        {activeTab === 'home' && (
          <HomeScreen
            fawaid={MOCK_FAWAID}
            onSelectFaida={setSelectedFaida}
            onGoToLibrary={() => handleSelectTab('library')}
          />
        )}

        {activeTab === 'library' && (
          <LibraryScreen
            fawaid={MOCK_FAWAID}
            onSelectFaida={setSelectedFaida}
          />
        )}

        {activeTab === 'books' && (
          <BooksScreen
            fawaid={MOCK_FAWAID}
            onSelectFaida={setSelectedFaida}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onOpenAdd={() => setIsAddOpen(true)}
      />

      <FaidaDetailSheet
        faida={selectedFaida}
        onClose={() => setSelectedFaida(null)}
      />

      <AddFaidaSheet
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
      />
    </div>
  );
}

export default App;
