import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { liveQuery } from 'dexie';
import {
  clearOutbox,
  clearSyncMeta,
  db,
  enqueueOutboxOperation,
  getOutboxItems,
  getSyncMeta,
  getUnuploadedLocalNotes,
  isMockFaidaId,
  markFaidaSynced,
  reconcileCloudFawaid,
  removeOutboxItem,
  setSyncMeta,
  SYNC_META_ETAG,
  SYNC_META_LAST_SYNCED_AT,
  unmarkFaidaSynced,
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

export type SyncMode =
  | 'checking'
  | 'local'
  | 'offline'
  | 'unauthenticated'
  | 'authenticated';

export type SyncVisualState =
  | 'local'
  | 'offline'
  | 'unauthenticated'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'error';

interface SyncPassOptions {
  ignoreEtag: boolean;
  skipPull: boolean;
}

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
  const authEpochRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const syncPromiseRef = useRef<Promise<void> | null>(null);
  const resyncOptionsRef = useRef<SyncPassOptions | null>(null);
  const inFlightOutboxRef = useRef<{
    seq: number;
    faidaId: string;
    op: OutboxOp;
  } | null>(null);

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

  const flushOutboxInternal = useCallback(
    async (
      expectedEpoch: number,
    ): Promise<{ ok: boolean; hadQuarantinedError: boolean }> => {
      const items = await getOutboxItems(database);
      if (items.length === 0) {
        return { ok: true, hadQuarantinedError: false };
      }

      let hadQuarantinedError = false;

      for (const item of items) {
        if (typeof item.seq !== 'number') {
          continue;
        }

        if (authEpochRef.current !== expectedEpoch || modeRef.current !== 'authenticated') {
          return { ok: false, hadQuarantinedError };
        }

        // Defense in depth: starter mocks must never be uploaded to GitHub
        if (isMockFaidaId(item.faidaId)) {
          await removeOutboxItem(item.seq, database);
          continue;
        }

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setSyncError(
            'لا يوجد اتصال بالإنترنت — ستُرفع التغييرات تلقائياً عند عودة الشبكة',
          );
          return { ok: false, hadQuarantinedError };
        }

        inFlightOutboxRef.current = {
          seq: item.seq,
          faidaId: item.faidaId,
          op: item.op,
        };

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

          if (authEpochRef.current !== expectedEpoch) {
            return { ok: false, hadQuarantinedError };
          }

          // Safe against in-flight edits: coalesced updates get a fresh seq, so
          // deleting item.seq never deletes a newer queued mutation.
          await removeOutboxItem(item.seq, database);

          if (item.op === 'delete') {
            await unmarkFaidaSynced(item.faidaId, database);
          } else {
            await markFaidaSynced(item.faidaId, database);
          }

          setCustomLocalNotes((prev) =>
            prev.some((note) => note.id === item.faidaId)
              ? prev.filter((note) => note.id !== item.faidaId)
              : prev,
          );

          const nowIso = new Date().toISOString();
          if (nextEtag) {
            await setSyncMeta(SYNC_META_ETAG, nextEtag, database);
          }
          await setSyncMeta(SYNC_META_LAST_SYNCED_AT, nowIso, database);
          setLastSyncedAt(nowIso);
          if (!hadQuarantinedError) {
            setSyncError(null);
          }
        } catch (err) {
          if (authEpochRef.current !== expectedEpoch) {
            return { ok: false, hadQuarantinedError };
          }

          if (err instanceof ApiError && err.status === 401) {
            authEpochRef.current += 1;
            modeRef.current = 'unauthenticated';
            setMode('unauthenticated');
            setSyncError(err.message);
            return { ok: false, hadQuarantinedError };
          }

          // Permanent client validation errors (400 / 413) must not poison-pill
          // and permanently deadlock subsequent valid changes in the outbox.
          if (err instanceof ApiError && (err.status === 400 || err.status === 413)) {
            await removeOutboxItem(item.seq, database);
            hadQuarantinedError = true;
            setSyncError(
              err.message ||
                'تعذّر رفع أحد التغييرات لعدم صلاحية بياناته وتم تخطّيه حتى لا تتوقف المزامنة',
            );
            continue;
          }

          setSyncError(
            err instanceof Error
              ? err.message
              : 'تعذّر رفع التغييرات — ستُعاد المحاولة عند توفر الاتصال',
          );
          return { ok: false, hadQuarantinedError };
        } finally {
          inFlightOutboxRef.current = null;
        }
      }

      return { ok: true, hadQuarantinedError };
    },
    [database],
  );

  const syncNow = useCallback(
    async (options?: { ignoreEtag?: boolean; skipPull?: boolean }): Promise<void> => {
      if (modeRef.current !== 'authenticated') {
        return;
      }

      const requestedIgnoreEtag = Boolean(options?.ignoreEtag);
      const requestedSkipPull = Boolean(options?.skipPull);

      if (syncInFlightRef.current) {
        if (resyncOptionsRef.current) {
          resyncOptionsRef.current = {
            ignoreEtag: resyncOptionsRef.current.ignoreEtag || requestedIgnoreEtag,
            skipPull: resyncOptionsRef.current.skipPull && requestedSkipPull,
          };
        } else {
          resyncOptionsRef.current = {
            ignoreEtag: requestedIgnoreEtag,
            skipPull: requestedSkipPull,
          };
        }
        return syncPromiseRef.current ?? Promise.resolve();
      }

      syncInFlightRef.current = true;
      setIsSyncing(true);
      setSyncError(null);

      const startEpoch = authEpochRef.current;

      const run = (async () => {
        let nextIgnoreEtag = requestedIgnoreEtag;
        let nextSkipPull = requestedSkipPull;
        let preservedError = false;

        try {
          while (
            modeRef.current === 'authenticated' &&
            authEpochRef.current === startEpoch
          ) {
            const flushResult = await flushOutboxInternal(startEpoch);
            if (flushResult.hadQuarantinedError) {
              preservedError = true;
            }
            if (
              !flushResult.ok ||
              modeRef.current !== 'authenticated' ||
              authEpochRef.current !== startEpoch
            ) {
              break;
            }

            if (
              !nextSkipPull &&
              (typeof navigator === 'undefined' || navigator.onLine !== false)
            ) {
              const savedEtag = nextIgnoreEtag
                ? null
                : await getSyncMeta(SYNC_META_ETAG, database);

              const cloudResult = await fetchCloudSync(savedEtag);
              if (authEpochRef.current !== startEpoch) {
                break;
              }

              const nowIso = new Date().toISOString();

              if (!cloudResult.notModified) {
                const { customLocalNotes: remainingCustom } =
                  await reconcileCloudFawaid(cloudResult.fawaid, database);
                setCustomLocalNotes(remainingCustom);
              } else {
                const remainingCustom = await getUnuploadedLocalNotes(database);
                setCustomLocalNotes(remainingCustom);
              }

              if (cloudResult.etag) {
                await setSyncMeta(SYNC_META_ETAG, cloudResult.etag, database);
              }
              const syncedTimestamp = cloudResult.notModified
                ? nowIso
                : cloudResult.syncedAt;
              await setSyncMeta(SYNC_META_LAST_SYNCED_AT, syncedTimestamp, database);
              setLastSyncedAt(syncedTimestamp);
              if (!preservedError) {
                setSyncError(null);
              }
            }

            const queued = resyncOptionsRef.current;
            if (!queued) {
              break;
            }

            resyncOptionsRef.current = null;
            nextIgnoreEtag = queued.ignoreEtag;
            nextSkipPull = queued.skipPull;
          }
        } catch (err) {
          if (authEpochRef.current !== startEpoch) {
            return;
          }

          if (err instanceof ApiError && err.status === 401) {
            authEpochRef.current += 1;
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
          syncPromiseRef.current = null;
          resyncOptionsRef.current = null;
          setIsSyncing(false);
        }
      })();

      syncPromiseRef.current = run;
      return run;
    },
    [database, flushOutboxInternal],
  );

  const probeSession = useCallback(
    async (isCancelled?: () => boolean): Promise<void> => {
      const epoch = authEpochRef.current;
      const session = await checkSession();

      // Never allow a stale session probe to overwrite a newer login/logout transition
      if (isCancelled?.() || epoch !== authEpochRef.current) {
        return;
      }

      if (session.status === 'unavailable') {
        modeRef.current = 'local';
        setMode('local');
        return;
      }

      if (session.status === 'offline') {
        modeRef.current = 'offline';
        setMode('offline');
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
    },
    [syncNow],
  );

  const refreshSession = useCallback(async (): Promise<void> => {
    if (modeRef.current === 'authenticated') {
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
    await probeSession();
  }, [probeSession]);

  // Initial session probe on app startup
  useEffect(() => {
    let cancelled = false;
    const bootstrap = async () => {
      await probeSession(() => cancelled);
    };
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [probeSession]);

  // Listen for network online/offline transitions
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const handleOnline = () => {
      setIsOnline(true);
      if (modeRef.current === 'authenticated') {
        void syncNow();
      } else {
        void probeSession();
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
  }, [probeSession, syncNow]);

  const login = useCallback(
    async (passcode: string): Promise<LoginResult> => {
      // Never short-circuit on mode === 'local' or 'offline': production may
      // have started offline or behind a transient proxy error and recovered.
      const result = await loginWithPasscode(passcode);
      if (!result.ok) {
        if (result.code === 'unavailable') {
          modeRef.current = 'local';
          setMode('local');
        } else if (result.code === 'network_error') {
          modeRef.current = 'offline';
          setMode('offline');
        }
        return result;
      }

      authEpochRef.current += 1;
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
    authEpochRef.current += 1;
    await logoutSession();
    await clearOutbox(database);
    await clearSyncMeta(database);
    modeRef.current = 'unauthenticated';
    setMode('unauthenticated');
    setLastSyncedAt(null);
    setSyncError(null);
    setCustomLocalNotes([]);
  }, [database]);

  const markSessionExpired = useCallback((message?: string): void => {
    authEpochRef.current += 1;
    modeRef.current = 'unauthenticated';
    setMode('unauthenticated');
    setSyncError(message ?? 'انتهت الجلسة — يرجى إعادة تسجيل الدخول');
  }, []);

  const queueOperation = useCallback(
    async (op: OutboxOp, faidaId: string, payload?: Faida): Promise<void> => {
      if (modeRef.current !== 'authenticated' || isMockFaidaId(faidaId)) {
        return;
      }

      const preserveDelete =
        op === 'delete' &&
        inFlightOutboxRef.current?.faidaId === faidaId &&
        inFlightOutboxRef.current?.op === 'create';

      await enqueueOutboxOperation(op, faidaId, payload, database, new Date(), {
        preserveDelete,
      });

      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        void syncNow({ skipPull: true });
      }
    },
    [database, syncNow],
  );

  const queueManyOperations = useCallback(
    async (
      operations: ReadonlyArray<{ op: OutboxOp; faidaId: string; payload?: Faida }>,
    ): Promise<void> => {
      if (modeRef.current !== 'authenticated' || operations.length === 0) {
        return;
      }

      let enqueuedAny = false;
      for (const item of operations) {
        if (isMockFaidaId(item.faidaId)) {
          continue;
        }

        const preserveDelete =
          item.op === 'delete' &&
          inFlightOutboxRef.current?.faidaId === item.faidaId &&
          inFlightOutboxRef.current?.op === 'create';

        await enqueueOutboxOperation(
          item.op,
          item.faidaId,
          item.payload,
          database,
          new Date(),
          { preserveDelete },
        );
        enqueuedAny = true;
      }

      if (
        enqueuedAny &&
        modeRef.current === 'authenticated' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        void syncNow({ skipPull: true });
      }
    },
    [database, syncNow],
  );

  const uploadLocalNotes = useCallback(async (): Promise<void> => {
    if (modeRef.current !== 'authenticated') {
      return;
    }

    // Re-read current Dexie state so edits/deletes made before clicking upload are honored
    const freshLocalNotes = await getUnuploadedLocalNotes(database);
    if (freshLocalNotes.length === 0) {
      setCustomLocalNotes([]);
      return;
    }

    for (const note of freshLocalNotes) {
      await enqueueOutboxOperation('create', note.id, note, database);
    }
    setCustomLocalNotes([]);
    await syncNow({ skipPull: true });
  }, [database, syncNow]);

  const visualState: SyncVisualState = useMemo(() => {
    if (isSyncing) {
      return 'syncing';
    }
    if (mode === 'local' || mode === 'checking') {
      return 'local';
    }
    if (mode === 'offline') {
      return 'offline';
    }
    if (mode === 'unauthenticated') {
      return syncError ? 'error' : 'unauthenticated';
    }
    if (syncError && isOnline) {
      return 'error';
    }
    if (pendingCount > 0) {
      return 'pending';
    }
    if (syncError) {
      return 'error';
    }
    return 'synced';
  }, [isOnline, isSyncing, mode, pendingCount, syncError]);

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
    refreshSession,
    markSessionExpired,
    queueOperation,
    queueManyOperations,
    uploadLocalNotes,
  };
}
