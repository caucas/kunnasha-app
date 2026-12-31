import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Faida } from '../types/faida';
import {
  ApiError,
  checkSession,
  extractFawaidWithAI,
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

  it('handles extractFawaidWithAI across 200, 401, 413, 429, unavailable, 5xx, and offline states', async () => {
    const okFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          drafts: [
            {
              title: 'ضابطٌ صرفيٌّ',
              content: 'الميزانُ الصَّرفيُّ فَعَلَ.',
              category: 'صرف',
              tags: ['صرف'],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    expect(
      await extractFawaidWithAI({ mode: 'text', text: 'الميزان الصرفي فعل' }, okFetch),
    ).toEqual({
      ok: true,
      drafts: [
        {
          title: 'ضابطٌ صرفيٌّ',
          content: 'الميزانُ الصَّرفيُّ فَعَلَ.',
          category: 'صرف',
          tags: ['صرف'],
        },
      ],
    });

    const unauthFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: 'غير مصرح' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(
      await extractFawaidWithAI({ mode: 'text', text: 'نص' }, unauthFetch),
    ).toMatchObject({ ok: false, code: 'unauthorized' });

    const tooLargeFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: 'حجم الصورة يتجاوز الحد' }), {
        status: 413,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(
      await extractFawaidWithAI({ mode: 'text', text: 'نص' }, tooLargeFetch),
    ).toMatchObject({ ok: false, code: 'payload_too_large' });

    const rateLimitFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: 'تم تجاوز الحد' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(
      await extractFawaidWithAI({ mode: 'text', text: 'نص' }, rateLimitFetch),
    ).toMatchObject({ ok: false, code: 'rate_limited' });

    const localFallbackFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ available: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(
      await extractFawaidWithAI({ mode: 'text', text: 'نص' }, localFallbackFetch),
    ).toMatchObject({ ok: false, code: 'unavailable' });

    const serverErrorFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: 'فشل الخادم' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(
      await extractFawaidWithAI({ mode: 'text', text: 'نص' }, serverErrorFetch),
    ).toMatchObject({ ok: false, code: 'server_error' });

    const missingKey503Fetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: 'خدمة الاستخراج بالذكاء الاصطناعي غير مفعّلة على الخادم',
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    expect(
      await extractFawaidWithAI({ mode: 'text', text: 'نص' }, missingKey503Fetch),
    ).toEqual({
      ok: false,
      code: 'server_error',
      message: 'خدمة الاستخراج بالذكاء الاصطناعي غير مفعّلة على الخادم',
    });

    const nonJsonTimeout504 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('FUNCTION_INVOCATION_TIMEOUT', {
        status: 504,
        headers: { 'Content-Type': 'text/plain' },
      }),
    );
    expect(
      await extractFawaidWithAI({ mode: 'text', text: 'نص' }, nonJsonTimeout504),
    ).toMatchObject({ ok: false, code: 'server_error' });

    const nonJsonGateway502 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('<html>502 Bad Gateway</html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      }),
    );
    expect(
      await extractFawaidWithAI({ mode: 'text', text: 'نص' }, nonJsonGateway502),
    ).toMatchObject({ ok: false, code: 'server_error' });

    const nonJsonTooLarge413 = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('FUNCTION_PAYLOAD_TOO_LARGE', {
        status: 413,
        headers: { 'Content-Type': 'text/plain' },
      }),
    );
    expect(
      await extractFawaidWithAI({ mode: 'text', text: 'نص' }, nonJsonTooLarge413),
    ).toMatchObject({ ok: false, code: 'payload_too_large' });

    const oversizedClientFetch = vi.fn<typeof fetch>();
    expect(
      await extractFawaidWithAI(
        {
          mode: 'image',
          mimeType: 'image/jpeg',
          imageBase64: 'A'.repeat(4_000_010),
        },
        oversizedClientFetch,
      ),
    ).toMatchObject({ ok: false, code: 'payload_too_large' });
    expect(oversizedClientFetch).not.toHaveBeenCalled();

    const networkErrorFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('Failed to fetch'));
    expect(
      await extractFawaidWithAI({ mode: 'text', text: 'نص' }, networkErrorFetch),
    ).toMatchObject({ ok: false, code: 'offline' });

    setOnline(false);
    const shouldNotFetch = vi.fn<typeof fetch>();
    expect(
      await extractFawaidWithAI({ mode: 'text', text: 'نص' }, shouldNotFetch),
    ).toMatchObject({ ok: false, code: 'offline' });
    expect(shouldNotFetch).not.toHaveBeenCalled();
  });
});
