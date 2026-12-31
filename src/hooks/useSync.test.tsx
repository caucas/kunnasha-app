import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOCK_FAWAID } from '../data/mockFawaid';
import {
  createFaida,
  deleteFaida,
  enqueueOutboxOperation,
  getAllFawaid,
  getOutboxItems,
  KunnashaDB,
  SEED_STORAGE_KEY,
  updateFaida,
} from '../db/database';
import type { Faida } from '../types/faida';
import { useSync } from './useSync';

let dbSeq = 0;
const testDbs: KunnashaDB[] = [];

function createTestDb(): KunnashaDB {
  dbSeq += 1;
  const instance = new KunnashaDB(`UseSyncTestDB_${dbSeq}`);
  testDbs.push(instance);
  return instance;
}

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    get: () => online,
  });
}

function jsonRes(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

const CLOUD_NOTE: Faida = {
  id: 'f_20261231_cld01',
  title: 'فائدة سحابية',
  content: 'نص الفائدة السحابية.',
  category: 'حديث',
  tags: ['حديث'],
  favorite: false,
  createdAt: '2026-12-31T08:00:00.000Z',
  updatedAt: '2026-12-31T08:00:00.000Z',
};

afterEach(async () => {
  vi.restoreAllMocks();
  setOnline(true);
  while (testDbs.length > 0) {
    const instance = testDbs.pop();
    if (instance) {
      await instance.delete();
    }
  }
});

describe('useSync regressions (B1–B4 & Important #2–#5)', () => {
  it('B1: allows login and re-probes session cleanly after starting offline on production', async () => {
    const testDb = createTestDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');
    setOnline(false);

    let sessionAuthed = false;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/auth/session' && method === 'GET') {
        return jsonRes({ authenticated: sessionAuthed });
      }
      if (url === '/api/auth/login' && method === 'POST') {
        sessionAuthed = true;
        return jsonRes({ authenticated: true });
      }
      if (url === '/api/sync' && method === 'GET') {
        return jsonRes(
          { fawaid: [CLOUD_NOTE], syncedAt: '2026-12-31T12:00:00.000Z' },
          200,
          { ETag: '"etag-b1"' },
        );
      }
      return jsonRes({ error: 'Not Found' }, 404);
    });

    const { result } = renderHook(() => useSync(testDb));

    await waitFor(() => {
      expect(result.current.mode).toBe('offline');
    });

    // Come back online -> automatically re-probes /api/auth/session
    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => {
      expect(result.current.mode).toBe('unauthenticated');
    });

    // Even if mode were temporarily 'local', login() must NEVER short-circuit
    const loginRes = await act(async () => result.current.login('valid-pass'));
    expect(loginRes).toEqual({ ok: true });
    expect(result.current.mode).toBe('authenticated');
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('Important #3: stale startup session probe never overwrites a newer successful login()', async () => {
    const testDb = createTestDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');

    let resolveSessionProbe!: (res: Response) => void;
    const sessionPromise = new Promise<Response>((resolve) => {
      resolveSessionProbe = resolve;
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/auth/session' && method === 'GET') {
        return sessionPromise;
      }
      if (url === '/api/auth/login' && method === 'POST') {
        return jsonRes({ authenticated: true });
      }
      if (url === '/api/sync' && method === 'GET') {
        return jsonRes(
          { fawaid: [CLOUD_NOTE], syncedAt: '2026-12-31T12:00:00.000Z' },
          200,
          { ETag: '"etag-epoch"' },
        );
      }
      return jsonRes({}, 404);
    });

    const { result } = renderHook(() => useSync(testDb));
    expect(result.current.mode).toBe('checking');

    // User logs in while initial session probe is still in-flight
    await act(async () => {
      await result.current.login('secret');
    });
    expect(result.current.mode).toBe('authenticated');

    // Stale probe resolves late as unauthenticated -> must NOT clobber authenticated mode
    await act(async () => {
      resolveSessionProbe(jsonRes({ authenticated: false }));
      await Promise.resolve();
    });
    expect(result.current.mode).toBe('authenticated');
  });

  it('B2: in-flight flush of update v1 never deletes newer update v2 queued while request is in flight', async () => {
    const testDb = createTestDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');

    const pushedTitles: string[] = [];
    let releaseFirstPatch!: () => void;
    const firstPatchGate = new Promise<void>((resolve) => {
      releaseFirstPatch = resolve;
    });
    let patchCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/auth/session' && method === 'GET') {
        return jsonRes({ authenticated: true });
      }
      if (url === '/api/sync' && method === 'GET') {
        return jsonRes(
          { fawaid: [CLOUD_NOTE], syncedAt: '2026-12-31T12:00:00.000Z' },
          200,
          { ETag: '"etag-v0"' },
        );
      }
      if (url === '/api/fawaid' && method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as Faida;
        patchCount += 1;
        pushedTitles.push(body.title);
        if (patchCount === 1) {
          await firstPatchGate;
        }
        return jsonRes({ faida: body, etag: `"etag-v${patchCount}"` });
      }
      return jsonRes({}, 404);
    });

    const { result } = renderHook(() => useSync(testDb));
    await waitFor(() => {
      expect(result.current.mode).toBe('authenticated');
      expect(result.current.isSyncing).toBe(false);
    });

    // Trigger v1 update (pauses in-flight on firstPatchGate)
    const v1 = await updateFaida(CLOUD_NOTE.id, { title: 'نسخة أولى' }, testDb);
    await act(async () => {
      await result.current.queueOperation('update', v1.id, v1);
    });

    await waitFor(() => {
      expect(pushedTitles).toEqual(['نسخة أولى']);
    });

    // While v1 PATCH is still in-flight, user edits again to v2
    const v2 = await updateFaida(CLOUD_NOTE.id, { title: 'نسخة ثانية محدثة' }, testDb);
    await act(async () => {
      await result.current.queueOperation('update', v2.id, v2);
    });

    // Release v1 -> must NOT wipe v2; loop must flush v2 immediately after
    releaseFirstPatch();

    await waitFor(() => {
      expect(pushedTitles).toEqual(['نسخة أولى', 'نسخة ثانية محدثة']);
    });
    expect(await getOutboxItems(testDb)).toEqual([]);
  });

  it('B3 + Important #5: isolates permanent 400 error so subsequent items flush, and surfaces error state on transient failure', async () => {
    const testDb = createTestDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');

    const badNote = await createFaida(
      { title: 'عنصر تالف', content: 'نص', category: 'نحو' },
      testDb,
    );
    const goodNote = await createFaida(
      { title: 'عنصر سليم', content: 'نص سليم', category: 'فقه' },
      testDb,
    );
    await enqueueOutboxOperation('create', badNote.id, badNote, testDb);
    await enqueueOutboxOperation('create', goodNote.id, goodNote, testDb);

    const createdIds: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/auth/session' && method === 'GET') {
        return jsonRes({ authenticated: true });
      }
      if (url === '/api/fawaid' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Faida;
        if (body.id === badNote.id) {
          return jsonRes({ error: 'بيانات الفائدة غير صالحة' }, 400);
        }
        createdIds.push(body.id);
        return jsonRes({ faida: body, etag: '"etag-good"' });
      }
      if (url === '/api/sync' && method === 'GET') {
        return jsonRes(
          { fawaid: [goodNote], syncedAt: '2026-12-31T12:00:00.000Z' },
          200,
          { ETag: '"etag-good"' },
        );
      }
      return jsonRes({}, 404);
    });

    const { result } = renderHook(() => useSync(testDb));

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(createdIds).toEqual([goodNote.id]);
    });

    expect(await getOutboxItems(testDb)).toEqual([]);
    expect(result.current.syncError).toBe('بيانات الفائدة غير صالحة');
    expect(result.current.visualState).toBe('error');
  });

  it('Important #2 + #4 + B4: merges pull flag in syncNow, keeps customLocalNotes on 304, re-reads fresh Dexie state on uploadLocalNotes, and blocks MOCK_FAWAID', async () => {
    const testDb = createTestDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');

    // Two user-created local notes before login
    const localKeep = await createFaida(
      { title: 'محلية قبل التعديل', content: 'نص محلي', category: 'لغة' },
      testDb,
    );
    const localToDelete = await createFaida(
      { title: 'محلية ستُحذف', content: 'نص سيُحذف', category: 'لغة' },
      testDb,
    );

    const uploadedPayloads: Faida[] = [];
    let syncCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/auth/session' && method === 'GET') {
        return jsonRes({ authenticated: true });
      }
      if (url === '/api/sync' && method === 'GET') {
        syncCalls += 1;
        if (syncCalls === 1) {
          return jsonRes(
            { fawaid: [CLOUD_NOTE], syncedAt: '2026-12-31T12:00:00.000Z' },
            200,
            { ETag: '"etag-1"' },
          );
        }
        return new Response(null, { status: 304, headers: { ETag: '"etag-1"' } });
      }
      if (url === '/api/fawaid' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Faida;
        uploadedPayloads.push(body);
        return jsonRes({ faida: body, etag: '"etag-2"' });
      }
      return jsonRes({}, 404);
    });

    const { result } = renderHook(() => useSync(testDb));

    // Even with non-empty cloud, both custom local notes are preserved & offered for upload
    await waitFor(() => {
      expect(result.current.mode).toBe('authenticated');
      expect(result.current.customLocalNotes).toHaveLength(2);
    });

    // B4: Attempting to queue a starter MOCK_FAWAID ID is completely ignored
    const demoMock = MOCK_FAWAID[0]!;
    await act(async () => {
      await result.current.queueOperation('update', demoMock.id, demoMock);
    });
    expect(await getOutboxItems(testDb)).toEqual([]);

    // 304 Not Modified must NOT wipe customLocalNotes banner
    await act(async () => {
      await result.current.syncNow();
    });
    expect(syncCalls).toBe(2);
    expect(result.current.customLocalNotes).toHaveLength(2);

    // Edit one local note and delete the other before clicking uploadLocalNotes
    await updateFaida(localKeep.id, { title: 'محلية بعد التعديل' }, testDb);
    await deleteFaida(localToDelete.id, testDb);

    await act(async () => {
      await result.current.uploadLocalNotes();
    });

    expect(uploadedPayloads).toHaveLength(1);
    expect(uploadedPayloads[0]?.id).toBe(localKeep.id);
    expect(uploadedPayloads[0]?.title).toBe('محلية بعد التعديل');
    expect((await getAllFawaid(testDb)).map((n) => n.id)).toContain(CLOUD_NOTE.id);
  });

  it('transitions to unauthenticated on 401 and clears outbox & metadata on logout()', async () => {
    const testDb = createTestDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');
    let logoutCalled = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/auth/session' && method === 'GET') {
        return jsonRes({ authenticated: true });
      }
      if (url === '/api/auth/session' && method === 'DELETE') {
        logoutCalled = true;
        return jsonRes({ authenticated: false });
      }
      if (url === '/api/sync' && method === 'GET') {
        return jsonRes({ error: 'انتهت الجلسة' }, 401);
      }
      return jsonRes({}, 404);
    });

    const { result } = renderHook(() => useSync(testDb));

    await waitFor(() => {
      expect(result.current.mode).toBe('unauthenticated');
      expect(result.current.visualState).toBe('error');
    });

    await act(async () => {
      await result.current.logout();
    });

    expect(logoutCalled).toBe(true);
    expect(result.current.mode).toBe('unauthenticated');
    expect(result.current.syncError).toBeNull();
    expect(result.current.lastSyncedAt).toBeNull();
  });

  it('Important #2 + B2: merges full pull when syncNow() is called during in-flight push, and preserves DELETE on in-flight create', async () => {
    const testDb = createTestDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');

    let releaseCreate!: () => void;
    const createGate = new Promise<void>((resolve) => {
      releaseCreate = resolve;
    });
    const apiCalls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      apiCalls.push(`${method} ${url}`);

      if (url === '/api/auth/session' && method === 'GET') {
        return jsonRes({ authenticated: true });
      }
      if (url === '/api/sync' && method === 'GET') {
        return jsonRes(
          { fawaid: [CLOUD_NOTE], syncedAt: '2026-12-31T12:00:00.000Z' },
          200,
          { ETag: '"etag-m1"' },
        );
      }
      if (url === '/api/fawaid' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Faida;
        await createGate;
        return jsonRes({ faida: body, etag: '"etag-m2"' });
      }
      if (url.startsWith('/api/fawaid?id=') && method === 'DELETE') {
        return jsonRes({ deletedId: 'deleted', etag: '"etag-m3"' });
      }
      return jsonRes({}, 404);
    });

    const { result } = renderHook(() => useSync(testDb));
    await waitFor(() => {
      expect(result.current.mode).toBe('authenticated');
      expect(result.current.isSyncing).toBe(false);
    });

    const tempNote = await createFaida(
      { title: 'مؤقتة ستحذف أثناء الرفع', content: 'نص', category: 'متفرقات' },
      testDb,
    );

    // Start create push (paused in-flight)
    await act(async () => {
      await result.current.queueOperation('create', tempNote.id, tempNote);
    });
    await waitFor(() => {
      expect(apiCalls).toContain('POST /api/fawaid');
    });

    // While create is in-flight: delete the note AND request a full syncNow() pull
    await deleteFaida(tempNote.id, testDb);
    let pendingPull!: Promise<void>;
    await act(async () => {
      await result.current.queueOperation('delete', tempNote.id);
      pendingPull = result.current.syncNow({ ignoreEtag: true });
    });

    releaseCreate();
    await act(async () => {
      await pendingPull;
    });

    // DELETE must have been sent (not cancelled!) AND a second GET /api/sync pull must have executed
    expect(apiCalls.some((c) => c.startsWith(`DELETE /api/fawaid?id=${tempNote.id}`))).toBe(
      true,
    );
    expect(apiCalls.filter((c) => c === 'GET /api/sync')).toHaveLength(2);
  });

  it('queues batch mutations atomically via queueManyOperations and preserves outbox on markSessionExpired', async () => {
    const testDb = createTestDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');

    const pushedIds: string[] = [];
    let shouldFailWith401 = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/auth/session' && method === 'GET') {
        return jsonRes({ authenticated: true });
      }
      if (url === '/api/sync' && method === 'GET') {
        return jsonRes(
          { fawaid: [CLOUD_NOTE], syncedAt: '2026-12-31T12:00:00.000Z' },
          200,
          { ETag: '"etag-batch-1"' },
        );
      }
      if (url === '/api/fawaid' && method === 'POST') {
        if (shouldFailWith401) {
          return jsonRes({ error: 'انتهت الجلسة' }, 401);
        }
        const body = JSON.parse(String(init?.body)) as Faida;
        pushedIds.push(body.id);
        return jsonRes({ faida: body, etag: `"etag-${body.id}"` });
      }
      return jsonRes({}, 404);
    });

    const { result } = renderHook(() => useSync(testDb));
    await waitFor(() => {
      expect(result.current.mode).toBe('authenticated');
      expect(result.current.isSyncing).toBe(false);
    });

    const noteA = await createFaida(
      { title: 'دفعة أولى', content: 'نص أول', category: 'نحو' },
      testDb,
    );
    const noteB = await createFaida(
      { title: 'دفعة ثانية', content: 'نص ثانٍ', category: 'فقه' },
      testDb,
    );

    // Trigger 401 on the first push: BOTH items must stay queued in outbox (none silently dropped!)
    shouldFailWith401 = true;
    await act(async () => {
      await result.current.queueManyOperations([
        { op: 'create', faidaId: noteA.id, payload: noteA },
        { op: 'create', faidaId: noteB.id, payload: noteB },
      ]);
    });

    await waitFor(() => {
      expect(result.current.mode).toBe('unauthenticated');
    });

    const outboxAfter401 = await testDb.outbox.toArray();
    expect(outboxAfter401.map((item) => item.faidaId)).toEqual([noteA.id, noteB.id]);

    // Explicitly calling markSessionExpired must also keep outbox intact and set syncError
    act(() => {
      result.current.markSessionExpired('انتهت الجلسة أثناء الاستخراج');
    });
    expect(result.current.mode).toBe('unauthenticated');
    expect(result.current.syncError).toBe('انتهت الجلسة أثناء الاستخراج');
    expect(await testDb.outbox.count()).toBe(2);
    expect(pushedIds).toEqual([]);
  });
});
