import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { liveQuery } from 'dexie';
import {
  clearOutbox,
  clearSyncMeta,
  db,
  enqueueOutboxOperation,
  getOutboxItems,
  getSyncMeta,
  reconcileCloudFawaid,
  removeOutboxItem,
  setSyncMeta,
  SYNC_META_ETAG,
  SYNC_META_LAST_SYNCED_AT,
  type KunnashaDB,
  type OutboxOp,
} from '../db/database';
import type { Faida } from '../types/faida';
import {
  ApiError,
  checkSession,
  fetchCloudSync,
  loginWithPasscode,
  logoutSession,
  pushCreateFaida,
  pushDeleteFaida,
  pushUpdateFaida,
  type LoginResult,
} from '../utils/apiClient';

export type SyncMode = 'checking' | 'local' | 'unauthenticated' | 'authenticated';

export type SyncVisualState =
  | 'local'
  | 'unauthenticated'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'error';

export function useSync(database: KunnashaDB = db) {
  const [mode, setMode] = useState<SyncMode>('checking');
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [customLocalNotes, setCustomLocalNotes] = useState<Faida[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  const modeRef = useRef<SyncMode>(mode);
  const syncInFlightRef = useRef(false);
  const resyncRequestedRef = useRef(false);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // Reactively watch outbox pending count
  useEffect(() => {
    let cancelled = false;
    const subscription = liveQuery(() => database.outbox.count()).subscribe({
      next: (count) => {
        if (!cancelled) {
          setPendingCount(count);
        }
      },
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [database]);

  // Load saved lastSyncedAt on mount
  useEffect(() => {
    let cancelled = false;
    void getSyncMeta(SYNC_META_LAST_SYNCED_AT, database).then((value) => {
      if (!cancelled) {
        setLastSyncedAt(value);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [database]);

  const flushOutboxInternal = useCallback(async (): Promise<boolean> => {
    const items = await getOutboxItems(database);
    if (items.length === 0) {
      return true;
    }

    for (const item of items) {
      if (typeof item.seq !== 'number') {
        continue;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncError('لا يوجد اتصال بالإنترنت — ستُرفع التغييرات تلقائياً عند عودة الشبكة');
        return false;
      }

      try {
        let nextEtag: string | null = null;

        if (item.op === 'create' && item.payload) {
          const res = await pushCreateFaida(item.payload);
          nextEtag = res.etag;
        } else if (item.op === 'update' && item.payload) {
          const res = await pushUpdateFaida(item.payload);
          nextEtag = res.etag;
        } else if (item.op === 'delete') {
          const res = await pushDeleteFaida(item.faidaId);
          nextEtag = res.etag;
        }

        await removeOutboxItem(item.seq, database);
        const nowIso = new Date().toISOString();
        if (nextEtag) {
          await setSyncMeta(SYNC_META_ETAG, nextEtag, database);
        }
        await setSyncMeta(SYNC_META_LAST_SYNCED_AT, nowIso, database);
        setLastSyncedAt(nowIso);
        setSyncError(null);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          modeRef.current = 'unauthenticated';
          setMode('unauthenticated');
          setSyncError(err.message);
          return false;
        }

        setSyncError(
          err instanceof Error
            ? err.message
            : 'تعذّر رفع التغييرات — ستُعاد المحاولة عند توفر الاتصال',
        );
        return false;
      }
    }

    return true;
  }, [database]);

  const syncNow = useCallback(
    async (options?: { ignoreEtag?: boolean; skipPull?: boolean }): Promise<void> => {
      if (modeRef.current !== 'authenticated') {
        return;
      }

      if (syncInFlightRef.current) {
        resyncRequestedRef.current = true;
        return;
      }

      syncInFlightRef.current = true;
      setIsSyncing(true);
      setSyncError(null);

      let nextIgnoreEtag = Boolean(options?.ignoreEtag);
      let nextSkipPull = Boolean(options?.skipPull);

      try {
        while (modeRef.current === 'authenticated') {
          resyncRequestedRef.current = false;

          const flushed = await flushOutboxInternal();
          if (!flushed || modeRef.current !== 'authenticated') {
            break;
          }

          if (!nextSkipPull && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
            const savedEtag = nextIgnoreEtag
              ? null
              : await getSyncMeta(SYNC_META_ETAG, database);

            const cloudResult = await fetchCloudSync(savedEtag);
            const nowIso = new Date().toISOString();

            if (!cloudResult.notModified) {
              const { customLocalNotes: remainingCustom } = await reconcileCloudFawaid(
                cloudResult.fawaid,
                database,
              );
              setCustomLocalNotes(remainingCustom);
            } else {
              setCustomLocalNotes([]);
            }

            if (cloudResult.etag) {
              await setSyncMeta(SYNC_META_ETAG, cloudResult.etag, database);
            }
            const syncedTimestamp = cloudResult.notModified ? nowIso : cloudResult.syncedAt;
            await setSyncMeta(SYNC_META_LAST_SYNCED_AT, syncedTimestamp, database);
            setLastSyncedAt(syncedTimestamp);
            setSyncError(null);
          }

          if (!resyncRequestedRef.current) {
            break;
          }

          nextIgnoreEtag = false;
          nextSkipPull = true;
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          modeRef.current = 'unauthenticated';
          setMode('unauthenticated');
          setSyncError(err.message);
          return;
        }

        setSyncError(
          err instanceof Error ? err.message : 'تعذّرت المزامنة مع السحابة حالياً',
        );
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    [database, flushOutboxInternal],
  );

  // Initial session probe on app startup
  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      const session = await checkSession();
      if (cancelled) {
        return;
      }

      if (session.status === 'unavailable') {
        modeRef.current = 'local';
        setMode('local');
        return;
      }

      if (session.status === 'unauthenticated') {
        modeRef.current = 'unauthenticated';
        setMode('unauthenticated');
        return;
      }

      modeRef.current = 'authenticated';
      setMode('authenticated');
      await syncNow();
    };

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [syncNow]);

  // Listen for network online/offline transitions
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const handleOnline = () => {
      setIsOnline(true);
      if (modeRef.current === 'authenticated') {
        void syncNow();
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncNow]);

  const login = useCallback(
    async (passcode: string): Promise<LoginResult> => {
      if (modeRef.current === 'local') {
        return {
          ok: false,
          code: 'unavailable',
          message: 'المزامنة غير متاحة حالياً — يعمل التطبيق محلياً',
        };
      }

      const result = await loginWithPasscode(passcode);
      if (!result.ok) {
        if (result.code === 'unavailable') {
          modeRef.current = 'local';
          setMode('local');
        }
        return result;
      }

      modeRef.current = 'authenticated';
      setMode('authenticated');
      setSyncError(null);
      await setSyncMeta(SYNC_META_ETAG, null, database);
      await syncNow({ ignoreEtag: true });
      return result;
    },
    [database, syncNow],
  );

  const logout = useCallback(async (): Promise<void> => {
    await logoutSession();
    await clearOutbox(database);
    await clearSyncMeta(database);
    modeRef.current = 'unauthenticated';
    setMode('unauthenticated');
    setLastSyncedAt(null);
    setSyncError(null);
    setCustomLocalNotes([]);
  }, [database]);

  const queueOperation = useCallback(
    async (op: OutboxOp, faidaId: string, payload?: Faida): Promise<void> => {
      if (modeRef.current !== 'authenticated') {
        return;
      }

      await enqueueOutboxOperation(op, faidaId, payload, database);

      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        void syncNow({ skipPull: true });
      }
    },
    [database, syncNow],
  );

  const uploadLocalNotes = useCallback(async (): Promise<void> => {
    if (modeRef.current !== 'authenticated' || customLocalNotes.length === 0) {
      return;
    }

    for (const note of customLocalNotes) {
      await enqueueOutboxOperation('create', note.id, note, database);
    }
    setCustomLocalNotes([]);
    await syncNow({ skipPull: true });
  }, [customLocalNotes, database, syncNow]);

  const visualState: SyncVisualState = useMemo(() => {
    if (isSyncing) {
      return 'syncing';
    }
    if (mode === 'local' || mode === 'checking') {
      return 'local';
    }
    if (mode === 'unauthenticated') {
      return syncError ? 'error' : 'unauthenticated';
    }
    if (pendingCount > 0) {
      return 'pending';
    }
    if (syncError) {
      return 'error';
    }
    return 'synced';
  }, [isSyncing, mode, pendingCount, syncError]);

  return {
    mode,
    visualState,
    isSyncing,
    isOnline,
    pendingCount,
    lastSyncedAt,
    syncError,
    customLocalNotes,
    login,
    logout,
    syncNow,
    queueOperation,
    uploadLocalNotes,
  };
}
