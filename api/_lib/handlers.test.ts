// @vitest-environment node
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const generateContentMock = vi.fn();

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@google/genai')>();
  return {
    ...actual,
    GoogleGenAI: class MockGoogleGenAI {
      models = {
        generateContent: generateContentMock,
      };
    },
  };
});

import loginHandler, { FAILED_LOGIN_DELAY_MS } from '../auth/login.js';
import sessionHandler from '../auth/session.js';
import extractHandler from '../extract.js';
import fawaidHandler from '../fawaid.js';
import syncHandler from '../sync.js';
import { createSessionToken, SESSION_COOKIE_NAME } from './auth.js';
import { MAX_IMAGE_BASE64_BYTES } from './extract.js';
import { MAX_FAIDA_PAYLOAD_BYTES, type Faida } from './faida.js';

const TEST_PASSCODE = 'kunnasha-pass-2026';
const TEST_SECRET = 'session-secret-key-at-least-32-chars';

const SAMPLE_FAIDA: Faida = {
  id: 'f_20261231_hdl01',
  title: 'ضابطٌ في أصولِ الفقهِ',
  content: 'الأصلُ في الأشياءِ الإباحةُ.',
  category: 'فقه',
  book: 'الأشباه والنظائر',
  author: 'السيوطي',
  tags: ['قواعد فقهية'],
  favorite: false,
  createdAt: '2026-12-31T08:00:00.000Z',
  updatedAt: '2026-12-31T08:00:00.000Z',
};

function createMockRes() {
  const headers: Record<string, string | string[]> = {};
  let statusCode = 200;
  let jsonBody: unknown = undefined;
  let ended = false;

  const res = {
    setHeader: vi.fn((name: string, value: string | string[]) => {
      headers[name.toLowerCase()] = value;
      return res;
    }),
    status: vi.fn((code: number) => {
      statusCode = code;
      return res;
    }),
    json: vi.fn((body: unknown) => {
      jsonBody = body;
      ended = true;
      return res;
    }),
    end: vi.fn(() => {
      ended = true;
      return res;
    }),
  } as unknown as VercelResponse;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => jsonBody,
    getHeaders: () => headers,
    isEnded: () => ended,
  };
}

function createMockReq(overrides: Partial<VercelRequest> = {}): VercelRequest {
  return {
    method: 'GET',
    headers: {},
    cookies: {},
    query: {},
    body: undefined,
    ...overrides,
  } as VercelRequest;
}

function createAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = createSessionToken(TEST_SECRET);
  return {
    cookie: `${SESSION_COOKIE_NAME}=${token}`,
    ...extra,
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

const originalEnv = { ...process.env };

beforeEach(() => {
  generateContentMock.mockReset();
  process.env.APP_PASSCODE = TEST_PASSCODE;
  process.env.SESSION_SECRET = TEST_SECRET;
  process.env.GITHUB_TOKEN = 'ghp_test_token';
  process.env.GITHUB_DATA_REPO = 'caucas/kunnasha-data';
  process.env.GITHUB_DATA_BRANCH = 'main';
  process.env.GEMINI_API_KEY = 'test-gemini-api-key';
  process.env.GEMINI_MODEL = 'gemini-3.5-flash-lite';
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const key of [
    'APP_PASSCODE',
    'SESSION_SECRET',
    'GITHUB_TOKEN',
    'GITHUB_DATA_REPO',
    'GITHUB_DATA_BRANCH',
    'GEMINI_API_KEY',
    'GEMINI_MODEL',
    'VERCEL',
  ]) {
    if (originalEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = originalEnv[key];
    }
  }
});

describe('API route handlers (/api/*)', () => {
  describe('POST /api/auth/login', () => {
    it('rejects non-POST methods with 405 and Cache-Control: no-store', async () => {
      const mock = createMockRes();
      await loginHandler(createMockReq({ method: 'GET' }), mock.res);

      expect(mock.getStatus()).toBe(405);
      expect(mock.getHeaders()['allow']).toBe('POST');
      expect(mock.getHeaders()['cache-control']).toBe('no-store');
    });

    it('returns 503 when server secrets are missing', async () => {
      delete process.env.APP_PASSCODE;
      const mock = createMockRes();
      await loginHandler(
        createMockReq({ method: 'POST', body: { passcode: TEST_PASSCODE } }),
        mock.res,
      );

      expect(mock.getStatus()).toBe(503);
      expect(mock.getBody()).toMatchObject({ authenticated: false });
    });

    it('delays and returns 401 on wrong or whitespace-padded passcode', async () => {
      vi.useFakeTimers();
      const mock = createMockRes();

      const pending = loginHandler(
        createMockReq({ method: 'POST', body: { passcode: ` ${TEST_PASSCODE} ` } }),
        mock.res,
      );

      await vi.advanceTimersByTimeAsync(FAILED_LOGIN_DELAY_MS - 10);
      expect(mock.isEnded()).toBe(false);

      await vi.advanceTimersByTimeAsync(20);
      await pending;

      expect(mock.getStatus()).toBe(401);
      expect(mock.getBody()).toMatchObject({
        authenticated: false,
        error: 'رمز الدخول غير صحيح',
      });
    });

    it('sets HttpOnly SameSite=Lax Secure session cookie on valid passcode over HTTPS', async () => {
      const mock = createMockRes();
      await loginHandler(
        createMockReq({
          method: 'POST',
          headers: { 'x-forwarded-proto': 'https' },
          body: { passcode: TEST_PASSCODE },
        }),
        mock.res,
      );

      expect(mock.getStatus()).toBe(200);
      expect(mock.getBody()).toEqual({ authenticated: true });
      const setCookie = String(mock.getHeaders()['set-cookie']);
      expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('SameSite=Lax');
      expect(setCookie).toContain('Secure');
    });
  });

  describe('GET/DELETE /api/auth/session', () => {
    it('reports authentication status on GET and clears cookie on DELETE', () => {
      const unauthRes = createMockRes();
      sessionHandler(createMockReq({ method: 'GET' }), unauthRes.res);
      expect(unauthRes.getStatus()).toBe(200);
      expect(unauthRes.getBody()).toEqual({ authenticated: false });

      const authRes = createMockRes();
      sessionHandler(
        createMockReq({ method: 'GET', headers: createAuthHeaders() }),
        authRes.res,
      );
      expect(authRes.getStatus()).toBe(200);
      expect(authRes.getBody()).toEqual({ authenticated: true });

      const delRes = createMockRes();
      sessionHandler(
        createMockReq({
          method: 'DELETE',
          headers: { 'x-forwarded-proto': 'https' },
        }),
        delRes.res,
      );
      expect(delRes.getStatus()).toBe(200);
      expect(delRes.getBody()).toEqual({ authenticated: false });
      expect(String(delRes.getHeaders()['set-cookie'])).toContain('Max-Age=0');

      const badMethodRes = createMockRes();
      sessionHandler(createMockReq({ method: 'POST' }), badMethodRes.res);
      expect(badMethodRes.getStatus()).toBe(405);
    });
  });

  describe('GET /api/sync', () => {
    it('enforces method and auth, returns fawaid with ETag, and handles 304 Not Modified', async () => {
      const methodRes = createMockRes();
      await syncHandler(createMockReq({ method: 'POST' }), methodRes.res);
      expect(methodRes.getStatus()).toBe(405);

      const unauthRes = createMockRes();
      await syncHandler(createMockReq({ method: 'GET' }), unauthRes.res);
      expect(unauthRes.getStatus()).toBe(401);

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify([SAMPLE_FAIDA]), {
            status: 200,
            headers: { ETag: '"etag-sync-1"' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(null, {
            status: 304,
            headers: { ETag: '"etag-sync-1"' },
          }),
        );

      const okRes = createMockRes();
      await syncHandler(
        createMockReq({ method: 'GET', headers: createAuthHeaders() }),
        okRes.res,
      );
      expect(okRes.getStatus()).toBe(200);
      expect(okRes.getHeaders()['etag']).toBe('"etag-sync-1"');
      expect(okRes.getBody()).toMatchObject({ fawaid: [SAMPLE_FAIDA] });

      const notModRes = createMockRes();
      await syncHandler(
        createMockReq({
          method: 'GET',
          headers: createAuthHeaders({ 'if-none-match': '"etag-sync-1"' }),
        }),
        notModRes.res,
      );
      expect(notModRes.getStatus()).toBe(304);
      expect(notModRes.getHeaders()['etag']).toBe('"etag-sync-1"');
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('POST/PATCH/DELETE /api/fawaid', () => {
    it('requires auth on all methods and validates payload size, ID, and method', async () => {
      const unauthRes = createMockRes();
      await fawaidHandler(
        createMockReq({ method: 'POST', body: SAMPLE_FAIDA }),
        unauthRes.res,
      );
      expect(unauthRes.getStatus()).toBe(401);

      const badMethodRes = createMockRes();
      await fawaidHandler(
        createMockReq({ method: 'GET', headers: createAuthHeaders() }),
        badMethodRes.res,
      );
      expect(badMethodRes.getStatus()).toBe(405);

      const badIdRes = createMockRes();
      await fawaidHandler(
        createMockReq({
          method: 'DELETE',
          headers: createAuthHeaders(),
          query: { id: '../index' },
        }),
        badIdRes.res,
      );
      expect(badIdRes.getStatus()).toBe(400);

      const hugeRes = createMockRes();
      await fawaidHandler(
        createMockReq({
          method: 'POST',
          headers: createAuthHeaders(),
          body: 'x'.repeat(MAX_FAIDA_PAYLOAD_BYTES + 10),
        }),
        hugeRes.res,
      );
      expect(hugeRes.getStatus()).toBe(413);
    });

    it('treats PATCH as an idempotent upsert when target is absent and preserves createdAt when present', async () => {
      let currentRemote: Faida[] = [];
      let lastCommitMessage = '';

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        const target = String(url);
        const method = init?.method ?? 'GET';

        if (method === 'GET' && target.endsWith('/git/ref/heads/main')) {
          return jsonResponse({ object: { sha: 'head-1' } });
        }
        if (method === 'GET' && target.endsWith('/git/commits/head-1')) {
          return jsonResponse({ tree: { sha: 'tree-1' } });
        }
        if (method === 'GET' && target.includes('/contents/index.json')) {
          return new Response(JSON.stringify(currentRemote), { status: 200 });
        }
        if (method === 'POST' && target.endsWith('/git/trees')) {
          const parsed = JSON.parse(String(init?.body)) as {
            tree: Array<{ path: string; content?: string }>;
          };
          const indexEntry = parsed.tree.find((e) => e.path === 'index.json');
          if (indexEntry?.content) {
            currentRemote = JSON.parse(indexEntry.content) as Faida[];
          }
          return jsonResponse({ sha: 'tree-2' }, 201);
        }
        if (method === 'POST' && target.endsWith('/git/commits')) {
          const parsed = JSON.parse(String(init?.body)) as { message: string };
          lastCommitMessage = parsed.message;
          return jsonResponse({ sha: 'commit-2' }, 201);
        }
        if (method === 'PATCH' && target.endsWith('/git/refs/heads/main')) {
          return jsonResponse({ object: { sha: 'commit-2' } });
        }
        throw new Error(`Unexpected request: ${method} ${target}`);
      });

      // 1. PATCH on absent item -> creates it idempotently (200) instead of 404
      const upsertRes = createMockRes();
      await fawaidHandler(
        createMockReq({
          method: 'PATCH',
          headers: createAuthHeaders(),
          body: SAMPLE_FAIDA,
        }),
        upsertRes.res,
      );
      expect(upsertRes.getStatus()).toBe(200);
      expect(lastCommitMessage).toBe(`Add faida ${SAMPLE_FAIDA.id}`);
      expect(currentRemote).toHaveLength(1);

      // 2. PATCH on existing item -> updates title and preserves original createdAt
      const updateRes = createMockRes();
      await fawaidHandler(
        createMockReq({
          method: 'PATCH',
          headers: createAuthHeaders(),
          body: {
            ...SAMPLE_FAIDA,
            title: 'عنوان محدّث',
            createdAt: '2099-01-01T00:00:00.000Z',
            updatedAt: '2026-12-31T12:00:00.000Z',
          },
        }),
        updateRes.res,
      );
      expect(updateRes.getStatus()).toBe(200);
      expect(lastCommitMessage).toBe(`Update faida ${SAMPLE_FAIDA.id}`);
      expect((updateRes.getBody() as { faida: Faida }).faida.createdAt).toBe(
        SAMPLE_FAIDA.createdAt,
      );
      expect((updateRes.getBody() as { faida: Faida }).faida.title).toBe('عنوان محدّث');
    });

    it('treats DELETE as idempotent via query or body without mutating tree when already absent', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async (url, init) => {
          const target = String(url);
          const method = init?.method ?? 'GET';

          if (method === 'GET' && target.endsWith('/git/ref/heads/main')) {
            return jsonResponse({ object: { sha: 'head-empty' } });
          }
          if (method === 'GET' && target.endsWith('/git/commits/head-empty')) {
            return jsonResponse({ tree: { sha: 'tree-empty' } });
          }
          if (method === 'GET' && target.includes('/contents/index.json')) {
            return new Response(JSON.stringify([]), {
              status: 200,
              headers: { ETag: '"empty-etag"' },
            });
          }
          throw new Error(`Should not write when already deleted: ${method} ${target}`);
        });

      const delByBodyRes = createMockRes();
      await fawaidHandler(
        createMockReq({
          method: 'DELETE',
          headers: createAuthHeaders(),
          body: { id: SAMPLE_FAIDA.id },
        }),
        delByBodyRes.res,
      );

      expect(delByBodyRes.getStatus()).toBe(200);
      expect(delByBodyRes.getBody()).toEqual({
        deletedId: SAMPLE_FAIDA.id,
        etag: '"empty-etag"',
      });
      expect(
        fetchSpy.mock.calls.some((call) => String(call[0]).endsWith('/git/trees')),
      ).toBe(false);
    });
  });

  describe('POST /api/extract', () => {
    it('enforces POST method (405), auth cookie (401), and GEMINI_API_KEY presence (503)', async () => {
      const methodRes = createMockRes();
      await extractHandler(createMockReq({ method: 'GET' }), methodRes.res);
      expect(methodRes.getStatus()).toBe(405);
      expect(methodRes.getHeaders()['allow']).toBe('POST');
      expect(methodRes.getHeaders()['cache-control']).toBe('no-store');

      const unauthRes = createMockRes();
      await extractHandler(
        createMockReq({ method: 'POST', body: { mode: 'text', text: 'فائدة' } }),
        unauthRes.res,
      );
      expect(unauthRes.getStatus()).toBe(401);

      delete process.env.GEMINI_API_KEY;
      const missingKeyRes = createMockRes();
      await extractHandler(
        createMockReq({
          method: 'POST',
          headers: createAuthHeaders(),
          body: { mode: 'text', text: 'فائدة' },
        }),
        missingKeyRes.res,
      );
      expect(missingKeyRes.getStatus()).toBe(503);
    });

    it('rejects unsupported MIME types with 400 and > 4 MB base64 images with 413', async () => {
      const badMimeRes = createMockRes();
      await extractHandler(
        createMockReq({
          method: 'POST',
          headers: createAuthHeaders(),
          body: {
            mode: 'image',
            mimeType: 'application/pdf',
            imageBase64: 'QUJDRA==',
          },
        }),
        badMimeRes.res,
      );
      expect(badMimeRes.getStatus()).toBe(400);

      const oversizedRes = createMockRes();
      await extractHandler(
        createMockReq({
          method: 'POST',
          headers: createAuthHeaders(),
          body: {
            mode: 'image',
            mimeType: 'image/jpeg',
            imageBase64: 'A'.repeat(MAX_IMAGE_BASE64_BYTES + 4),
          },
        }),
        oversizedRes.res,
      );
      expect(oversizedRes.getStatus()).toBe(413);
    });

    it('returns sanitized drafts on 200 and maps upstream 429 rate limits cleanly', async () => {
      generateContentMock.mockResolvedValueOnce({
        text: JSON.stringify({
          drafts: [
            {
              title: 'ضابِطُ المَقصورِ',
              content: 'تُقدَّرُ الحركاتُ الثَّلاثُ على الاسمِ المقصورِ للتَّعذُّرِ.',
              category: 'نحو',
              tags: ['#نحو', 'المقصور'],
            },
          ],
        }),
      });

      const okRes = createMockRes();
      await extractHandler(
        createMockReq({
          method: 'POST',
          headers: createAuthHeaders(),
          body: {
            mode: 'text',
            text: 'تقدر الحركات الثلاث على المقصور للتعذر.',
            sourceHint: { book: 'متممة الآجرومية' },
          },
        }),
        okRes.res,
      );

      expect(okRes.getStatus()).toBe(200);
      expect(okRes.getBody()).toEqual({
        drafts: [
          {
            title: 'ضابِطُ المَقصورِ',
            content: 'تُقدَّرُ الحركاتُ الثَّلاثُ على الاسمِ المقصورِ للتَّعذُّرِ.',
            category: 'نحو',
            book: 'متممة الآجرومية',
            tags: ['نحو', 'المقصور'],
          },
        ],
      });

      generateContentMock.mockRejectedValueOnce(
        Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 }),
      );
      const rateLimitRes = createMockRes();
      await extractHandler(
        createMockReq({
          method: 'POST',
          headers: createAuthHeaders(),
          body: { mode: 'text', text: 'نص تجريبي' },
        }),
        rateLimitRes.res,
      );
      expect(rateLimitRes.getStatus()).toBe(429);
    });
  });
});
