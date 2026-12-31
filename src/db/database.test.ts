import { afterEach, describe, expect, it } from 'vitest';
import { MOCK_FAWAID } from '../data/mockFawaid';
import {
  SEED_STORAGE_KEY,
  KunnashaDB,
  createFaida,
  deleteFaida,
  enqueueOutboxOperation,
  generateFaidaId,
  getAllFawaid,
  getOutboxItems,
  normalizeTags,
  reconcileCloudFawaid,
  toggleFavorite,
  updateFaida,
} from './database';

let testDbCounter = 0;
const createdDatabases: KunnashaDB[] = [];

function createIsolatedDb(): KunnashaDB {
  testDbCounter += 1;
  const instance = new KunnashaDB(`KunnashaTestDB_${testDbCounter}`);
  createdDatabases.push(instance);
  return instance;
}

afterEach(async () => {
  while (createdDatabases.length > 0) {
    const instance = createdDatabases.pop();
    if (instance) {
      await instance.delete();
    }
  }
});

describe('database — KunnashaDB with fake-indexeddb', () => {
  it('generates IDs in the f_YYYYMMDD_<random> format', () => {
    const fixedDate = new Date(Date.UTC(2026, 11, 31));
    const id = generateFaidaId(fixedDate);

    expect(id).toMatch(/^f_20261231_[a-z0-9]{4,6}$/);
  });

  it('normalizes tags by stripping #, collapsing spaces, and deduplicating', () => {
    expect(normalizeTags(['#نحو', '  نحو ', '##فقه  اللغة', '', '  '])).toEqual([
      'نحو',
      'فقه اللغة',
    ]);
  });

  it('seeds mock data once and does NOT re-seed after the user deletes all records', async () => {
    const testDb = createIsolatedDb();

    expect(window.localStorage.getItem(SEED_STORAGE_KEY)).toBeNull();

    const seeded = await getAllFawaid(testDb);
    expect(seeded).toHaveLength(MOCK_FAWAID.length);
    expect(window.localStorage.getItem(SEED_STORAGE_KEY)).toBe('1');

    // Delete every single record
    for (const item of seeded) {
      await deleteFaida(item.id, testDb);
    }

    // Subsequent loads must remain empty and never re-seed MOCK_FAWAID
    const afterFullDelete = await getAllFawaid(testDb);
    expect(afterFullDelete).toEqual([]);
    expect(window.localStorage.getItem(SEED_STORAGE_KEY)).toBe('1');
  });

  it('supports create, update, toggleFavorite, and delete operations', async () => {
    const testDb = createIsolatedDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');

    const createdAt = new Date(Date.UTC(2026, 11, 31, 9, 0, 0));
    const created = await createFaida(
      {
        title: '  فائدةٌ في النَّحوِ  ',
        content: '  المبتدأُ مرفوعٌ بالابتداءِ.  ',
        category: 'نحو',
        book: '  الآجرومية  ',
        author: 'ابن آجروم',
        sourceRef: 'ص ١٢',
        tags: ['#إعراب', 'المبتدأ', '#إعراب'],
        comment: '  تعليق مختصر  ',
        favorite: false,
      },
      testDb,
      createdAt,
    );

    expect(created.id).toMatch(/^f_20261231_[a-z0-9]{4,6}$/);
    expect(created.title).toBe('فائدةٌ في النَّحوِ');
    expect(created.book).toBe('الآجرومية');
    expect(created.tags).toEqual(['إعراب', 'المبتدأ']);
    expect(created.favorite).toBe(false);
    expect(created.createdAt).toBe('2026-12-31T09:00:00.000Z');

    const updatedAt = new Date(Date.UTC(2026, 11, 31, 10, 30, 0));
    const updated = await updateFaida(
      created.id,
      {
        title: 'فائدةٌ محدَّثةٌ في النَّحوِ',
        comment: '   ',
        tags: ['#المبتدأ والخبر'],
      },
      testDb,
      updatedAt,
    );

    expect(updated.id).toBe(created.id);
    expect(updated.createdAt).toBe(created.createdAt);
    expect(updated.updatedAt).toBe('2026-12-31T10:30:00.000Z');
    expect(updated.title).toBe('فائدةٌ محدَّثةٌ في النَّحوِ');
    expect(updated.comment).toBeUndefined();
    expect(updated.tags).toEqual(['المبتدأ والخبر']);

    const favOn = await toggleFavorite(created.id, testDb, new Date(Date.UTC(2026, 11, 31, 11, 0, 0)));
    expect(favOn.favorite).toBe(true);

    const favOff = await toggleFavorite(created.id, testDb, new Date(Date.UTC(2026, 11, 31, 11, 5, 0)));
    expect(favOff.favorite).toBe(false);

    await deleteFaida(created.id, testDb);
    expect(await getAllFawaid(testDb)).toEqual([]);
  });

  it('rejects empty title or content on createFaida', async () => {
    const testDb = createIsolatedDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');

    await expect(
      createFaida({ title: '   ', content: 'نص', category: 'نحو' }, testDb),
    ).rejects.toThrow('يرجى إدخال عنوان الفائدة');

    await expect(
      createFaida({ title: 'عنوان', content: '   ', category: 'نحو' }, testDb),
    ).rejects.toThrow('يرجى إدخال نص الفائدة');
  });

  it('coalesces outbox operations (create+update, create+delete, update+update, update+delete)', async () => {
    const testDb = createIsolatedDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');

    const created = await createFaida(
      { title: 'عنوان أول', content: 'نص أول', category: 'نحو' },
      testDb,
    );

    // create + update -> remains create with latest payload
    await enqueueOutboxOperation('create', created.id, created, testDb);
    const updated1 = await updateFaida(created.id, { title: 'عنوان محدّث' }, testDb);
    await enqueueOutboxOperation('update', created.id, updated1, testDb);

    let queue = await getOutboxItems(testDb);
    expect(queue).toHaveLength(1);
    expect(queue[0]?.op).toBe('create');
    expect(queue[0]?.payload?.title).toBe('عنوان محدّث');

    // create + delete -> removed from outbox completely
    await enqueueOutboxOperation('delete', created.id, undefined, testDb);
    queue = await getOutboxItems(testDb);
    expect(queue).toEqual([]);

    // update + update -> single update with latest payload
    const syncedItem = await createFaida(
      { title: 'سجل متزامن', content: 'نص', category: 'فقه' },
      testDb,
    );
    const editA = await updateFaida(syncedItem.id, { title: 'تعديل ١' }, testDb);
    await enqueueOutboxOperation('update', syncedItem.id, editA, testDb);
    const editB = await updateFaida(syncedItem.id, { title: 'تعديل ٢' }, testDb);
    await enqueueOutboxOperation('update', syncedItem.id, editB, testDb);

    queue = await getOutboxItems(testDb);
    expect(queue).toHaveLength(1);
    expect(queue[0]?.op).toBe('update');
    expect(queue[0]?.payload?.title).toBe('تعديل ٢');

    // update + delete -> single delete without payload
    await enqueueOutboxOperation('delete', syncedItem.id, undefined, testDb);
    queue = await getOutboxItems(testDb);
    expect(queue).toHaveLength(1);
    expect(queue[0]?.op).toBe('delete');
    expect(queue[0]?.payload).toBeUndefined();
  });

  it('reconciles cloud sync without clobbering outbox items and clears demo mocks on empty cloud', async () => {
    const testDb = createIsolatedDb();

    // Seed demo mocks first
    const seeded = await getAllFawaid(testDb);
    expect(seeded).toHaveLength(MOCK_FAWAID.length);

    // User creates one real custom local note before logging in
    const customLocal = await createFaida(
      { title: 'فائدتي الخاصة', content: 'نص خاص بالمستخدم', category: 'لغة' },
      testDb,
    );

    // Connecting to an empty cloud repo removes starter mocks and preserves custom local notes
    const emptyCloudRes = await reconcileCloudFawaid([], testDb);
    expect(emptyCloudRes.customLocalNotes.map((item) => item.id)).toEqual([
      customLocal.id,
    ]);
    const remainingLocal = await getAllFawaid(testDb);
    expect(remainingLocal.map((item) => item.id)).toEqual([customLocal.id]);

    // Queue an offline create while pulling cloud data -> pending outbox item is preserved
    const offlineNew = await createFaida(
      { title: 'فائدة بدون اتصال', content: 'محتوى محلي', category: 'عقيدة' },
      testDb,
    );
    await enqueueOutboxOperation('create', offlineNew.id, offlineNew, testDb);

    const cloudNote = {
      id: 'f_20261231_cld01',
      title: 'فائدة من السحابة',
      content: 'نص سحابي محفوظ.',
      category: 'حديث' as const,
      tags: ['سحابة'],
      favorite: false,
      createdAt: '2026-12-31T10:00:00.000Z',
      updatedAt: '2026-12-31T10:00:00.000Z',
    };

    await reconcileCloudFawaid([cloudNote], testDb);
    const merged = await getAllFawaid(testDb);
    const mergedIds = merged.map((item) => item.id);
    expect(mergedIds).toContain(cloudNote.id);
    expect(mergedIds).toContain(offlineNew.id);
    // B4: customLocal is also preserved on non-empty cloud until uploaded
    expect(mergedIds).toContain(customLocal.id);
  });

  it('never enqueues starter MOCK_FAWAID IDs into outbox and issues fresh seq on coalescing (B2 + B4)', async () => {
    const testDb = createIsolatedDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');

    // Starter mock must be rejected silently
    const demoMock = MOCK_FAWAID[0]!;
    await enqueueOutboxOperation('update', demoMock.id, demoMock, testDb);
    await enqueueOutboxOperation('delete', demoMock.id, undefined, testDb);
    expect(await getOutboxItems(testDb)).toEqual([]);

    // Coalescing update -> fresh seq so deleting old seq never drops newer payload
    const note = await createFaida(
      { title: 'قبل التحديث', content: 'نص', category: 'نحو' },
      testDb,
    );
    await enqueueOutboxOperation('update', note.id, note, testDb);
    const firstSeq = (await getOutboxItems(testDb))[0]?.seq;
    expect(typeof firstSeq).toBe('number');

    const edited = await updateFaida(note.id, { title: 'بعد التحديث' }, testDb);
    await enqueueOutboxOperation('update', note.id, edited, testDb);
    const secondSeq = (await getOutboxItems(testDb))[0]?.seq;
    expect(secondSeq).not.toBe(firstSeq);
    expect(secondSeq).toBeGreaterThan(firstSeq!);

    // In-flight create + delete with preserveDelete keeps a delete entry instead of cancelling
    const creating = await createFaida(
      { title: 'قيد الإنشاء', content: 'نص', category: 'فقه' },
      testDb,
    );
    await enqueueOutboxOperation('create', creating.id, creating, testDb);
    await enqueueOutboxOperation('delete', creating.id, undefined, testDb, new Date(), {
      preserveDelete: true,
    });
    const finalItems = await getOutboxItems(testDb);
    const deleteEntry = finalItems.find((item) => item.faidaId === creating.id);
    expect(deleteEntry?.op).toBe('delete');
  });

  it('removes previously synced notes deleted remotely, honors pendingDeletes, and blocks mock re-seeding after cloud sync', async () => {
    const testDb = createIsolatedDb();
    window.localStorage.setItem(SEED_STORAGE_KEY, '1');

    const cloudA = {
      id: 'f_20261231_clda1',
      title: 'سحابية أ',
      content: 'نص أ',
      category: 'حديث' as const,
      tags: [],
      favorite: false,
      createdAt: '2026-12-31T08:00:00.000Z',
      updatedAt: '2026-12-31T08:00:00.000Z',
    };
    const cloudB = {
      id: 'f_20261231_cldb2',
      title: 'سحابية ب',
      content: 'نص ب',
      category: 'فقه' as const,
      tags: [],
      favorite: false,
      createdAt: '2026-12-31T09:00:00.000Z',
      updatedAt: '2026-12-31T09:00:00.000Z',
    };

    // First sync brings A and B
    await reconcileCloudFawaid([cloudA, cloudB], testDb);
    expect((await getAllFawaid(testDb)).map((i) => i.id).sort()).toEqual([
      cloudA.id,
      cloudB.id,
    ]);

    // Queue offline local delete for A while remote deletes B
    await deleteFaida(cloudA.id, testDb);
    await enqueueOutboxOperation('delete', cloudA.id, undefined, testDb);

    // Next sync has only A on cloud (B deleted remotely) -> A stays deleted (pendingDelete), B removed!
    const res = await reconcileCloudFawaid([cloudA], testDb);
    expect(res.customLocalNotes).toEqual([]);
    expect(await getAllFawaid(testDb)).toEqual([]);

    // Even if localStorage seed flag is cleared later, syncMeta prevents re-seeding mocks
    window.localStorage.removeItem(SEED_STORAGE_KEY);
    expect(await getAllFawaid(testDb)).toEqual([]);
  });
});
