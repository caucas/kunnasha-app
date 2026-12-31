import Dexie, { type EntityTable } from 'dexie';
import { MOCK_FAWAID } from '../data/mockFawaid';
import type { Category, Faida } from '../types/faida';

export const SEED_STORAGE_KEY = 'kunnasha_seeded_v1';
export const SYNC_META_ETAG = 'etag';
export const SYNC_META_LAST_SYNCED_AT = 'lastSyncedAt';
export const SYNC_META_SYNCED_IDS = 'syncedIds';
export const SYNC_META_SEEDED = 'seeded';

const MOCK_FAWAID_IDS = new Set<string>(MOCK_FAWAID.map((item) => item.id));

export type OutboxOp = 'create' | 'update' | 'delete';

export interface OutboxItem {
  seq?: number;
  faidaId: string;
  op: OutboxOp;
  payload?: Faida;
  createdAt: string;
}

export interface SyncMetaRecord {
  key: string;
  value: string;
}

export interface CreateFaidaInput {
  title: string;
  content: string;
  comment?: string;
  category: Category;
  book?: string;
  author?: string;
  sourceRef?: string;
  tags?: string[];
  favorite?: boolean;
}

export type UpdateFaidaInput = Partial<CreateFaidaInput>;

export class KunnashaDB extends Dexie {
  fawaid!: EntityTable<Faida, 'id'>;
  outbox!: EntityTable<OutboxItem, 'seq'>;
  syncMeta!: EntityTable<SyncMetaRecord, 'key'>;

  constructor(name = 'KunnashaDB') {
    super(name);
    this.version(1).stores({
      fawaid: 'id, category, book, author, favorite, createdAt, updatedAt, *tags',
    });
    this.version(2).stores({
      fawaid: 'id, category, book, author, favorite, createdAt, updatedAt, *tags',
      outbox: '++seq, faidaId, op, createdAt',
      syncMeta: 'key',
    });
  }
}

export const db = new KunnashaDB();

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const pendingSeeds = new WeakMap<KunnashaDB, Promise<void>>();

export function isMockFaidaId(id: string): boolean {
  return MOCK_FAWAID_IDS.has(id);
}

function randomSuffix(length = 5): string {
  const chars: string[] = [];

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i += 1) {
      chars.push(ID_ALPHABET[(bytes[i] ?? 0) % ID_ALPHABET.length] ?? 'a');
    }
    return chars.join('');
  }

  for (let i = 0; i < length; i += 1) {
    const index = Math.floor(Math.random() * ID_ALPHABET.length);
    chars.push(ID_ALPHABET[index] ?? 'a');
  }
  return chars.join('');
}

export function generateFaidaId(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  return `f_${year}${month}${day}_${randomSuffix(5)}`;
}

export function normalizeTag(rawTag: string): string {
  return rawTag
    .replace(/^#+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeTags(tags: readonly string[] | undefined): string[] {
  if (!tags || tags.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of tags) {
    const cleaned = normalizeTag(raw);
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }

  return result;
}

function cleanOptionalText(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function readSeedFlag(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      window.localStorage.getItem(SEED_STORAGE_KEY) === '1'
    );
  } catch {
    return false;
  }
}

function writeSeedFlag(): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SEED_STORAGE_KEY, '1');
    }
  } catch {
    // Ignore storage write failures in restricted contexts
  }
}

export async function ensureSeeded(database: KunnashaDB = db): Promise<void> {
  if (readSeedFlag()) {
    return;
  }

  const existingPromise = pendingSeeds.get(database);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async () => {
    await database.transaction(
      'rw',
      database.fawaid,
      database.syncMeta,
      async () => {
        if (readSeedFlag()) {
          return;
        }
        const [seededRecord, syncedRecord] = await Promise.all([
          database.syncMeta.get(SYNC_META_SEEDED),
          database.syncMeta.get(SYNC_META_SYNCED_IDS),
        ]);
        if (seededRecord?.value === '1' || syncedRecord !== undefined) {
          return;
        }

        const count = await database.fawaid.count();
        if (count === 0) {
          await database.fawaid.bulkPut(
            MOCK_FAWAID.map((item) => ({ ...item, tags: [...item.tags] })),
          );
        }
        await database.syncMeta.put({ key: SYNC_META_SEEDED, value: '1' });
      },
    );
    writeSeedFlag();
  })().finally(() => {
    pendingSeeds.delete(database);
  });

  pendingSeeds.set(database, task);
  return task;
}

export async function getAllFawaid(database: KunnashaDB = db): Promise<Faida[]> {
  await ensureSeeded(database);
  const items = await database.fawaid.toArray();
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createFaida(
  input: CreateFaidaInput,
  database: KunnashaDB = db,
  now: Date = new Date(),
): Promise<Faida> {
  const title = input.title.trim();
  const content = input.content.trim();

  if (!title) {
    throw new Error('يرجى إدخال عنوان الفائدة');
  }
  if (!content) {
    throw new Error('يرجى إدخال نص الفائدة');
  }

  let id = generateFaidaId(now);
  while (await database.fawaid.get(id)) {
    id = generateFaidaId(now);
  }

  const timestamp = now.toISOString();
  const faida: Faida = {
    id,
    title,
    content,
    comment: cleanOptionalText(input.comment),
    category: input.category,
    book: cleanOptionalText(input.book),
    author: cleanOptionalText(input.author),
    sourceRef: cleanOptionalText(input.sourceRef),
    tags: normalizeTags(input.tags),
    favorite: Boolean(input.favorite),
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  await database.fawaid.add(faida);
  return faida;
}

export async function updateFaida(
  id: string,
  patch: UpdateFaidaInput,
  database: KunnashaDB = db,
  now: Date = new Date(),
): Promise<Faida> {
  const existing = await database.fawaid.get(id);
  if (!existing) {
    throw new Error('لم يُعثر على الفائدة المطلوبة');
  }

  const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
  const nextContent =
    patch.content !== undefined ? patch.content.trim() : existing.content;

  if (!nextTitle) {
    throw new Error('يرجى إدخال عنوان الفائدة');
  }
  if (!nextContent) {
    throw new Error('يرجى إدخال نص الفائدة');
  }

  const updated: Faida = {
    ...existing,
    title: nextTitle,
    content: nextContent,
    comment:
      patch.comment !== undefined ? cleanOptionalText(patch.comment) : existing.comment,
    category: patch.category ?? existing.category,
    book: patch.book !== undefined ? cleanOptionalText(patch.book) : existing.book,
    author: patch.author !== undefined ? cleanOptionalText(patch.author) : existing.author,
    sourceRef:
      patch.sourceRef !== undefined
        ? cleanOptionalText(patch.sourceRef)
        : existing.sourceRef,
    tags: patch.tags !== undefined ? normalizeTags(patch.tags) : existing.tags,
    favorite: patch.favorite !== undefined ? Boolean(patch.favorite) : existing.favorite,
    updatedAt: now.toISOString(),
  };

  await database.fawaid.put(updated);
  return updated;
}

export async function deleteFaida(id: string, database: KunnashaDB = db): Promise<void> {
  await database.fawaid.delete(id);
}

export async function toggleFavorite(
  id: string,
  database: KunnashaDB = db,
  now: Date = new Date(),
): Promise<Faida> {
  const existing = await database.fawaid.get(id);
  if (!existing) {
    throw new Error('لم يُعثر على الفائدة المطلوبة');
  }

  const updated: Faida = {
    ...existing,
    favorite: !existing.favorite,
    updatedAt: now.toISOString(),
  };

  await database.fawaid.put(updated);
  return updated;
}

function parseSyncedIds(raw: string | undefined): Set<string> {
  if (!raw) {
    return new Set<string>();
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set<string>(
        parsed.filter((item): item is string => typeof item === 'string'),
      );
    }
  } catch {
    // Ignore malformed metadata
  }
  return new Set<string>();
}

export interface EnqueueOutboxOptions {
  preserveDelete?: boolean;
}

export async function enqueueOutboxOperation(
  op: OutboxOp,
  faidaId: string,
  payload?: Faida,
  database: KunnashaDB = db,
  now: Date = new Date(),
  options?: EnqueueOutboxOptions,
): Promise<void> {
  // Starter demo notes must NEVER enter the sync outbox or reach GitHub
  if (isMockFaidaId(faidaId)) {
    return;
  }

  const timestamp = now.toISOString();

  await database.transaction('rw', database.outbox, async () => {
    const existingList = await database.outbox
      .where('faidaId')
      .equals(faidaId)
      .sortBy('seq');

    const existing = existingList[existingList.length - 1];
    // Clean any unexpected duplicates for the same faidaId
    if (existingList.length > 1) {
      const olderSeqs = existingList
        .slice(0, -1)
        .map((item) => item.seq)
        .filter((seq): seq is number => typeof seq === 'number');
      if (olderSeqs.length > 0) {
        await database.outbox.bulkDelete(olderSeqs);
      }
    }

    if (!existing || typeof existing.seq !== 'number') {
      await database.outbox.add({
        faidaId,
        op,
        payload: op === 'delete' ? undefined : payload,
        createdAt: timestamp,
      });
      return;
    }

    // Coalescing state machine:
    // Always delete the old seq and insert a fresh row (new auto-increment seq)
    // so an in-flight flush removing oldSeq can never delete a newer edit/delete.
    // - create + update -> create (latest payload)
    // - create + delete -> remove completely (unless create is currently in-flight)
    // - update + update -> update (latest payload)
    // - update + delete -> delete (no payload)
    // - delete + create -> create (latest payload)
    if (existing.op === 'create' && op === 'delete' && !options?.preserveDelete) {
      await database.outbox.delete(existing.seq);
      return;
    }

    const nextOp: OutboxOp =
      existing.op === 'create' && op === 'update'
        ? 'create'
        : existing.op === 'update' && op === 'update'
          ? 'update'
          : existing.op === 'update' && op === 'delete'
            ? 'delete'
            : op;

    await database.outbox.delete(existing.seq);
    await database.outbox.add({
      faidaId,
      op: nextOp,
      payload: nextOp === 'delete' ? undefined : payload,
      createdAt: timestamp,
    });
  });
}

export async function getOutboxItems(database: KunnashaDB = db): Promise<OutboxItem[]> {
  return database.outbox.orderBy('seq').toArray();
}

export async function removeOutboxItem(
  seq: number,
  database: KunnashaDB = db,
): Promise<void> {
  await database.outbox.delete(seq);
}

export async function clearOutbox(database: KunnashaDB = db): Promise<void> {
  await database.outbox.clear();
}

export async function getSyncMeta(
  key: string,
  database: KunnashaDB = db,
): Promise<string | null> {
  const record = await database.syncMeta.get(key);
  return record ? record.value : null;
}

export async function setSyncMeta(
  key: string,
  value: string | null,
  database: KunnashaDB = db,
): Promise<void> {
  if (value === null) {
    await database.syncMeta.delete(key);
    return;
  }
  await database.syncMeta.put({ key, value });
}

export async function clearSyncMeta(database: KunnashaDB = db): Promise<void> {
  await database.syncMeta.bulkDelete([
    SYNC_META_ETAG,
    SYNC_META_LAST_SYNCED_AT,
    SYNC_META_SYNCED_IDS,
  ]);
}

export async function markFaidaSynced(
  faidaId: string,
  database: KunnashaDB = db,
): Promise<void> {
  if (isMockFaidaId(faidaId)) {
    return;
  }
  await database.transaction('rw', database.syncMeta, async () => {
    const record = await database.syncMeta.get(SYNC_META_SYNCED_IDS);
    const ids = parseSyncedIds(record?.value);
    ids.add(faidaId);
    await database.syncMeta.put({
      key: SYNC_META_SYNCED_IDS,
      value: JSON.stringify(Array.from(ids)),
    });
  });
}

export async function unmarkFaidaSynced(
  faidaId: string,
  database: KunnashaDB = db,
): Promise<void> {
  await database.transaction('rw', database.syncMeta, async () => {
    const record = await database.syncMeta.get(SYNC_META_SYNCED_IDS);
    if (!record) {
      return;
    }
    const ids = parseSyncedIds(record.value);
    if (ids.delete(faidaId)) {
      await database.syncMeta.put({
        key: SYNC_META_SYNCED_IDS,
        value: JSON.stringify(Array.from(ids)),
      });
    }
  });
}

export async function getUnuploadedLocalNotes(
  database: KunnashaDB = db,
): Promise<Faida[]> {
  return database.transaction(
    'r',
    database.fawaid,
    database.outbox,
    database.syncMeta,
    async () => {
      const [localItems, outboxItems, syncedRecord] = await Promise.all([
        database.fawaid.toArray(),
        database.outbox.toArray(),
        database.syncMeta.get(SYNC_META_SYNCED_IDS),
      ]);

      const syncedIds = parseSyncedIds(syncedRecord?.value);
      const queuedIds = new Set(outboxItems.map((item) => item.faidaId));

      return localItems
        .filter(
          (item) =>
            !isMockFaidaId(item.id) &&
            !syncedIds.has(item.id) &&
            !queuedIds.has(item.id),
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  );
}

export async function reconcileCloudFawaid(
  cloudFawaid: readonly Faida[],
  database: KunnashaDB = db,
): Promise<{ customLocalNotes: Faida[] }> {
  let customLocalNotes: Faida[] = [];

  await database.transaction(
    'rw',
    database.fawaid,
    database.outbox,
    database.syncMeta,
    async () => {
      const [outboxItems, currentLocal, syncedRecord] = await Promise.all([
        database.outbox.toArray(),
        database.fawaid.toArray(),
        database.syncMeta.get(SYNC_META_SYNCED_IDS),
      ]);

      const previouslySyncedIds = parseSyncedIds(syncedRecord?.value);
      const pendingDeletes = new Set<string>();
      const pendingUpserts = new Map<string, OutboxItem>();
      const mockOutboxSeqs: number[] = [];

      for (const item of outboxItems) {
        if (isMockFaidaId(item.faidaId)) {
          if (typeof item.seq === 'number') {
            mockOutboxSeqs.push(item.seq);
          }
          continue;
        }
        if (item.op === 'delete') {
          pendingDeletes.add(item.faidaId);
        } else {
          pendingUpserts.set(item.faidaId, item);
        }
      }

      if (mockOutboxSeqs.length > 0) {
        await database.outbox.bulkDelete(mockOutboxSeqs);
      }

      const localById = new Map(currentLocal.map((item) => [item.id, item]));
      const cloudIds = new Set(cloudFawaid.map((item) => item.id));
      const merged = new Map<string, Faida>();

      // 1. Add all cloud items except those pending local deletion
      for (const cloudItem of cloudFawaid) {
        if (!pendingDeletes.has(cloudItem.id)) {
          merged.set(cloudItem.id, { ...cloudItem, tags: [...cloudItem.tags] });
        }
      }

      // 2. Strip starter demo mocks while preserving custom user-created local notes
      //    that have never been synced to the cloud (works for both empty and non-empty cloud).
      const preservedLocal: Faida[] = [];
      for (const localItem of currentLocal) {
        if (isMockFaidaId(localItem.id)) {
          continue;
        }
        if (pendingDeletes.has(localItem.id)) {
          continue;
        }
        if (merged.has(localItem.id) || pendingUpserts.has(localItem.id)) {
          continue;
        }
        if (!previouslySyncedIds.has(localItem.id)) {
          merged.set(localItem.id, localItem);
          preservedLocal.push(localItem);
        }
      }

      // 3. Apply pending local upserts on top of cloud state (never clobber unsynced edits)
      for (const [id, outboxItem] of pendingUpserts) {
        const localVersion = localById.get(id) ?? outboxItem.payload;
        if (localVersion && !isMockFaidaId(localVersion.id)) {
          merged.set(id, localVersion);
        }
      }

      customLocalNotes = preservedLocal.sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );

      await database.fawaid.clear();
      if (merged.size > 0) {
        await database.fawaid.bulkPut(Array.from(merged.values()));
      }

      await database.syncMeta.bulkPut([
        {
          key: SYNC_META_SYNCED_IDS,
          value: JSON.stringify(Array.from(cloudIds)),
        },
        { key: SYNC_META_SEEDED, value: '1' },
      ]);
      writeSeedFlag();
    },
  );

  return { customLocalNotes };
}
