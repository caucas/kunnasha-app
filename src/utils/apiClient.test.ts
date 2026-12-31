import { afterEach, describe, expect, it, vi } from 'vitest';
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
} from './apiClient';

const SAMPLE_FAIDA: Faida = {
  id: 'f_20261231_cli01',
  title: 'ضابطٌ نحويٌّ',
  content: 'الفاعلُ مرفوعٌ دائماً.',
  category: 'نحو',
  tags: ['نحو'],
  favorite: false,
  createdAt: '2026-12-31T08:00:00.000Z',
  updatedAt: '2026-12-31T08:00:00.000Z',
};

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    get: () => online,
  });
}

afterEach(() => {
  setOnline(true);
});

describe('src/utils/apiClient', () => {
  it('distinguishes dev fallback (unavailable) from transient offline / 5xx in checkSession', async () => {
    const okAuth = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ authenticated: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await checkSession(okAuth)).toEqual({ status: 'authenticated' });

    const okUnauth = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ authenticated: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await checkSession(okUnauth)).toEqual({ status: 'unauthenticated' });

    const viteFallback = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ available: false, authenticated: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await checkSession(viteFallback)).toEqual({ status: 'unavailable' });

    const htmlFallback = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    );
    expect(await checkSession(htmlFallback)).toEqual({ status: 'unavailable' });

    const server502 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Bad Gateway' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await checkSession(server502)).toEqual({ status: 'offline' });

    const networkErr = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await checkSession(networkErr)).toEqual({ status: 'offline' });

    setOnline(false);
    const shouldNotCall = vi.fn<typeof fetch>();
    expect(await checkSession(shouldNotCall)).toEqual({ status: 'offline' });
    expect(shouldNotCall).not.toHaveBeenCalled();
  });

  it('classifies loginWithPasscode outcomes accurately (ok, 401, 503, dev fallback, network error)', async () => {
    const okFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ authenticated: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await loginWithPasscode('secret', okFetch)).toEqual({ ok: true });

    const wrongFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ authenticated: false, error: 'رمز الدخول غير صحيح' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await loginWithPasscode('bad', wrongFetch)).toEqual({
      ok: false,
      code: 'invalid_passcode',
      message: 'رمز الدخول غير صحيح',
    });

    const misconfigured503 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          authenticated: false,
          error: 'إعدادات المزامنة غير مكتملة على الخادم',
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    expect(await loginWithPasscode('secret', misconfigured503)).toEqual({
      ok: false,
      code: 'server_error',
      message: 'إعدادات المزامنة غير مكتملة على الخادم',
    });

    const viteFallback = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ available: false, authenticated: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await loginWithPasscode('secret', viteFallback)).toMatchObject({
      ok: false,
      code: 'unavailable',
    });

    const netDrop = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
    expect(await loginWithPasscode('secret', netDrop)).toMatchObject({
      ok: false,
      code: 'network_error',
    });
  });

  it('handles sync pull (200, 304, 401), CRUD pushes, and resilient logout', async () => {
    const syncFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, { status: 304, headers: { ETag: '"etag-1"' } }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ fawaid: [SAMPLE_FAIDA], syncedAt: '2026-12-31T10:00:00.000Z' }),
          { status: 200, headers: { 'Content-Type': 'application/json', ETag: '"etag-2"' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    expect(await fetchCloudSync('"etag-1"', syncFetch)).toEqual({
      notModified: true,
      etag: '"etag-1"',
    });
    expect(await fetchCloudSync(null, syncFetch)).toEqual({
      notModified: false,
      fawaid: [SAMPLE_FAIDA],
      etag: '"etag-2"',
      syncedAt: '2026-12-31T10:00:00.000Z',
    });
    await expect(fetchCloudSync(null, syncFetch)).rejects.toBeInstanceOf(ApiError);

    const createFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ faida: SAMPLE_FAIDA, etag: '"etag-3"' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await pushCreateFaida(SAMPLE_FAIDA, createFetch)).toEqual({
      faida: SAMPLE_FAIDA,
      etag: '"etag-3"',
    });

    const updateFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: 'عنوان الفائدة يتجاوز الطول المسموح' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await expect(pushUpdateFaida(SAMPLE_FAIDA, updateFetch)).rejects.toMatchObject({
      status: 400,
      message: 'عنوان الفائدة يتجاوز الطول المسموح',
    });

    const deleteFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ deletedId: SAMPLE_FAIDA.id, etag: '"etag-4"' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await pushDeleteFaida(SAMPLE_FAIDA.id, deleteFetch)).toEqual({
      deletedId: SAMPLE_FAIDA.id,
      etag: '"etag-4"',
    });

    const failingLogout = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'));
    await expect(logoutSession(failingLogout)).resolves.toBeUndefined();
  });
});
