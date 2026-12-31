import { useCallback, useMemo, useState } from 'react';
import type { CreateFaidaInput } from './db/database';
import type { Faida } from './types/faida';
import { useFawaid } from './hooks/useFawaid';
import { useSync } from './hooks/useSync';
import { useTheme } from './hooks/useTheme';
import { Header } from './components/Header';
import { BottomNav, type NavTab } from './components/BottomNav';
import { FaidaDetailSheet } from './components/FaidaDetailSheet';
import { AddFaidaSheet } from './components/AddFaidaSheet';
import { SyncSheet } from './components/SyncSheet';
import { HomeScreen } from './screens/HomeScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { BooksScreen } from './screens/BooksScreen';

interface AppProps {
  referenceDate?: Date;
}

interface SelectedFaidaState {
  id: string;
  highlightQuery?: string;
}

export function App({ referenceDate }: AppProps) {
  const { isDark, toggleTheme } = useTheme();
  const {
    fawaid,
    isLoading,
    error,
    suggestions,
    addFaida,
    editFaida,
    removeFaida,
    toggleFaidaFavorite,
  } = useFawaid();
  const sync = useSync();
  const { queueOperation, queueManyOperations, markSessionExpired } = sync;

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [selectedFaidaState, setSelectedFaidaState] =
    useState<SelectedFaidaState | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingFaida, setEditingFaida] = useState<Faida | null>(null);
  const [isSyncOpen, setIsSyncOpen] = useState(false);
  const [selectedLibraryTag, setSelectedLibraryTag] = useState<string | null>(null);

  const selectedFaida = useMemo(() => {
    if (!selectedFaidaState) {
      return null;
    }
    return fawaid.find((item) => item.id === selectedFaidaState.id) ?? null;
  }, [fawaid, selectedFaidaState]);

  const handleSelectTab = useCallback((tab: NavTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0 });
    }
  }, []);

  const handleSelectFaida = useCallback((faida: Faida, searchQuery?: string) => {
    setSelectedFaidaState({
      id: faida.id,
      highlightQuery: searchQuery,
    });
  }, []);

  const handleOpenCreate = useCallback(() => {
    setEditingFaida(null);
    setIsAddOpen(true);
  }, []);

  const handleOpenEdit = useCallback((faida: Faida) => {
    setEditingFaida(faida);
    setIsAddOpen(true);
  }, []);

  const handleCloseAddSheet = useCallback(() => {
    setIsAddOpen(false);
    setEditingFaida(null);
  }, []);

  const handleSaveFaida = useCallback(
    async (input: CreateFaidaInput, editingId?: string) => {
      if (editingId) {
        const updated = await editFaida(editingId, input);
        await queueOperation('update', updated.id, updated);
      } else {
        const created = await addFaida(input);
        await queueOperation('create', created.id, created);
      }
    },
    [addFaida, editFaida, queueOperation],
  );

  const handleSaveManyFawaid = useCallback(
    async (
      inputs: CreateFaidaInput[],
      onItemSaved?: (index: number) => void,
    ) => {
      const createdBatch: Faida[] = [];
      let primaryError: unknown = null;

      try {
        for (let index = 0; index < inputs.length; index += 1) {
          const input = inputs[index];
          if (!input) {
            continue;
          }
          const created = await addFaida(input);
          createdBatch.push(created);
          onItemSaved?.(index);
        }
      } catch (err) {
        primaryError = err;
      }

      if (createdBatch.length > 0) {
        try {
          await queueManyOperations(
            createdBatch.map((created) => ({
              op: 'create' as const,
              faidaId: created.id,
              payload: created,
            })),
          );
        } catch (queueErr) {
          if (!primaryError) {
            throw queueErr;
          }
        }
      }

      if (primaryError) {
        throw primaryError;
      }
    },
    [addFaida, queueManyOperations],
  );

  const handleToggleFavorite = useCallback(
    async (id: string) => {
      const updated = await toggleFaidaFavorite(id);
      await queueOperation('update', updated.id, updated);
    },
    [queueOperation, toggleFaidaFavorite],
  );

  const handleDeleteFaida = useCallback(
    async (id: string) => {
      await removeFaida(id);
      setSelectedFaidaState(null);
      await queueOperation('delete', id);
    },
    [queueOperation, removeFaida],
  );

  const handleSelectTagFromDetail = useCallback(
    (tag: string) => {
      setSelectedFaidaState(null);
      setSelectedLibraryTag(tag);
      handleSelectTab('library');
    },
    [handleSelectTab],
  );

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <Header
        isDark={isDark}
        onToggleTheme={toggleTheme}
        syncVisualState={sync.visualState}
        pendingCount={sync.pendingCount}
        onOpenSync={() => setIsSyncOpen(true)}
      />

      <main className="mx-auto max-w-lg px-4 pt-5 pb-safe-nav">
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger"
          >
            {error}
          </div>
        )}

        {isLoading ? (
          <div className="space-y-4" role="status" aria-live="polite">
            <div className="h-12 animate-pulse rounded-2xl bg-subtle" />
            <div className="h-44 animate-pulse rounded-3xl bg-subtle" />
            <div className="h-32 animate-pulse rounded-2xl bg-subtle" />
            <p className="text-center text-xs text-muted">جارٍ تحميل الفوائد...</p>
          </div>
        ) : (
          <>
            {activeTab === 'home' && (
              <HomeScreen
                fawaid={fawaid}
                referenceDate={referenceDate}
                onSelectFaida={handleSelectFaida}
                onGoToLibrary={() => handleSelectTab('library')}
                onOpenAdd={handleOpenCreate}
              />
            )}

            {activeTab === 'library' && (
              <LibraryScreen
                fawaid={fawaid}
                allTags={suggestions.tags}
                selectedTag={selectedLibraryTag}
                onSelectTag={setSelectedLibraryTag}
                onSelectFaida={(item) => handleSelectFaida(item)}
              />
            )}

            {activeTab === 'books' && (
              <BooksScreen
                fawaid={fawaid}
                onSelectFaida={(item) => handleSelectFaida(item)}
              />
            )}
          </>
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onOpenAdd={handleOpenCreate}
      />

      <FaidaDetailSheet
        faida={selectedFaida}
        highlightQuery={selectedFaidaState?.highlightQuery}
        suspendEscape={isAddOpen || isSyncOpen}
        onClose={() => setSelectedFaidaState(null)}
        onEdit={handleOpenEdit}
        onToggleFavorite={handleToggleFavorite}
        onDelete={handleDeleteFaida}
        onSelectTag={handleSelectTagFromDetail}
      />

      <AddFaidaSheet
        isOpen={isAddOpen}
        editingFaida={editingFaida}
        suggestions={suggestions}
        syncMode={sync.mode}
        suspendEscape={isSyncOpen}
        onOpenSync={() => setIsSyncOpen(true)}
        onSessionExpired={markSessionExpired}
        onSave={handleSaveFaida}
        onSaveMany={handleSaveManyFawaid}
        onClose={handleCloseAddSheet}
      />

      <SyncSheet
        isOpen={isSyncOpen}
        mode={sync.mode}
        isSyncing={sync.isSyncing}
        isOnline={sync.isOnline}
        pendingCount={sync.pendingCount}
        lastSyncedAt={sync.lastSyncedAt}
        syncError={sync.syncError}
        customLocalNotes={sync.customLocalNotes}
        onLogin={sync.login}
        onLogout={sync.logout}
        onSyncNow={sync.syncNow}
        onRefreshSession={sync.refreshSession}
        onUploadLocalNotes={sync.uploadLocalNotes}
        onClose={() => setIsSyncOpen(false)}
      />
    </div>
  );
}

export default App;
