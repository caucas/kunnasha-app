import Dexie, { type EntityTable } from 'dexie';
import { MOCK_FAWAID } from '../data/mockFawaid';
import type { Category, Faida } from '../types/faida';

export const SEED_STORAGE_KEY = 'kunnasha_seeded_v1';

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

  constructor(name = 'KunnashaDB') {
    super(name);
    this.version(1).stores({
      fawaid: 'id, category, book, author, favorite, createdAt, updatedAt, *tags',
    });
  }
}

export const db = new KunnashaDB();

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const pendingSeeds = new WeakMap<KunnashaDB, Promise<void>>();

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
    return typeof window !== 'undefined' && window.localStorage.getItem(SEED_STORAGE_KEY) === '1';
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
      await database.fawaid.bulkPut(MOCK_FAWAID.map((item) => ({ ...item, tags: [...item.tags] })));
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
  const nextContent = patch.content !== undefined ? patch.content.trim() : existing.content;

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
      patch.sourceRef !== undefined ? cleanOptionalText(patch.sourceRef) : existing.sourceRef,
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
