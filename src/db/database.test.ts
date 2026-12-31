import { afterEach, describe, expect, it } from 'vitest';
import { MOCK_FAWAID } from '../data/mockFawaid';
import {
  SEED_STORAGE_KEY,
  KunnashaDB,
  createFaida,
  deleteFaida,
  generateFaidaId,
  getAllFawaid,
  normalizeTags,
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
});
