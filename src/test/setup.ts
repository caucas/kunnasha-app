import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { db } from '../db/database';

beforeEach(() => {
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, 'scrollTo', {
      value: vi.fn(),
      writable: true,
      configurable: true,
    });

    Object.defineProperty(window, 'matchMedia', {
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
      writable: true,
      configurable: true,
    });
  }
});

afterEach(async () => {
  if (typeof document !== 'undefined') {
    cleanup();
    document.documentElement.classList.remove('dark');
    document.body.style.overflow = '';
  }
  if (typeof window !== 'undefined') {
    window.localStorage.clear();
  }
  if (typeof indexedDB !== 'undefined') {
    await db.fawaid.clear();
    if (db.tables.some((table) => table.name === 'outbox')) {
      await db.table('outbox').clear();
    }
    if (db.tables.some((table) => table.name === 'syncMeta')) {
      await db.table('syncMeta').clear();
    }
  }
});
