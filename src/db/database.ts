import Dexie, { type EntityTable } from 'dexie';
import { MOCK_FAWAID } from '../data/mockFawaid';
import type { Category, Faida } from '../types/faida';

export const SEED_STORAGE_KEY = 'kunnasha_seeded_v1';
export const SYNC_META_ETAG = 'etag';
export const SYNC_META_LAST_SYNCED_AT = 'lastSyncedAt';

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
    const count = await database.fawaid.count();
    if (count === 0) {
      await database.fawaid.bulkPut(
        MOCK_FAWAID.map((item) => ({ ...item, tags: [...item.tags] })),
      );
    }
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

export async function enqueueOutboxOperation(
  op: OutboxOp,
  faidaId: string,
  payload?: Faida,
  database: KunnashaDB = db,
  now: Date = new Date(),
): Promise<void> {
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
    // create + update -> create (latest payload)
    // create + delete -> remove entry completely
    // update + update -> update (latest payload)
    // update + delete -> delete (no payload)
    // delete + create -> create (latest payload)
    if (existing.op === 'create' && op === 'update') {
      await database.outbox.put({
        ...existing,
        op: 'create',
        payload,
      });
      return;
    }

    if (existing.op === 'create' && op === 'delete') {
      await database.outbox.delete(existing.seq);
      return;
    }

    if (existing.op === 'update' && op === 'update') {
      await database.outbox.put({
        ...existing,
        op: 'update',
        payload,
      });
      return;
    }

    if (existing.op === 'update' && op === 'delete') {
      await database.outbox.put({
        ...existing,
        op: 'delete',
        payload: undefined,
      });
      return;
    }

    await database.outbox.put({
      ...existing,
      op,
      payload: op === 'delete' ? undefined : payload,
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
  await database.syncMeta.clear();
}

export async function reconcileCloudFawaid(
  cloudFawaid: readonly Faida[],
  database: KunnashaDB = db,
): Promise<{ customLocalNotes: Faida[] }> {
  let customLocalNotes: Faida[] = [];

  await database.transaction('rw', database.fawaid, database.outbox, async () => {
    const outboxItems = await database.outbox.toArray();
    const pendingDeletes = new Set<string>();
    const pendingUpserts = new Map<string, OutboxItem>();

    for (const item of outboxItems) {
      if (item.op === 'delete') {
        pendingDeletes.add(item.faidaId);
      } else {
        pendingUpserts.set(item.faidaId, item);
      }
    }

    const currentLocal = await database.fawaid.toArray();
    const localById = new Map(currentLocal.map((item) => [item.id, item]));

    if (cloudFawaid.length === 0) {
      // Cloud repository is empty: strip starter demo mocks so they are never uploaded,
      // while keeping any custom user-created local notes and unsynced outbox items.
      const keptMap = new Map<string, Faida>();

      for (const localItem of currentLocal) {
        if (pendingDeletes.has(localItem.id)) {
          continue;
        }
        if (!isMockFaidaId(localItem.id) || pendingUpserts.has(localItem.id)) {
          keptMap.set(localItem.id, localItem);
        }
      }

      for (const [id, outboxItem] of pendingUpserts) {
        if (!keptMap.has(id) && outboxItem.payload) {
          keptMap.set(id, outboxItem.payload);
        }
      }

      customLocalNotes = Array.from(keptMap.values()).filter(
        (item) => !isMockFaidaId(item.id) && !pendingUpserts.has(item.id),
      );

      await database.fawaid.clear();
      if (keptMap.size > 0) {
        await database.fawaid.bulkPut(Array.from(keptMap.values()));
      }
      writeSeedFlag();
      return;
    }

    // Cloud has real data: merge cloud items while preserving any unsynced outbox changes
    const merged = new Map<string, Faida>();

    for (const cloudItem of cloudFawaid) {
      if (!pendingDeletes.has(cloudItem.id)) {
        merged.set(cloudItem.id, { ...cloudItem, tags: [...cloudItem.tags] });
      }
    }

    for (const [id, outboxItem] of pendingUpserts) {
      const localVersion = localById.get(id) ?? outboxItem.payload;
      if (localVersion) {
        merged.set(id, localVersion);
      }
    }

    await database.fawaid.clear();
    if (merged.size > 0) {
      await database.fawaid.bulkPut(Array.from(merged.values()));
    }
    writeSeedFlag();
  });

  return { customLocalNotes };
}
