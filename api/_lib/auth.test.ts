// @vitest-environment node
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  createSessionToken,
  isAuthenticatedRequest,
  parseCookies,
  requireAuth,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  verifyPasscode,
  verifySessionToken,
} from './auth.js';

const TEST_SECRET = 'test-super-secret-signing-key-32-bytes';

function createMockResponse() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let jsonBody: unknown = null;

  const res = {
    setHeader: vi.fn((key: string, value: string) => {
      headers[key.toLowerCase()] = value;
      return res;
    }),
    status: vi.fn((code: number) => {
      statusCode = code;
      return res;
    }),
    json: vi.fn((body: unknown) => {
      jsonBody = body;
      return res;
    }),
  } as unknown as VercelResponse;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => jsonBody,
    getHeaders: () => headers,
  };
}

afterEach(() => {
  delete process.env.SESSION_SECRET;
});

describe('api/_lib/auth', () => {
  it('verifies passcodes safely using SHA-256 + timingSafeEqual', () => {
    expect(verifyPasscode('my-secret-2026', 'my-secret-2026')).toBe(true);
    expect(verifyPasscode('كلمة-سر-عربية', 'كلمة-سر-عربية')).toBe(true);
    expect(verifyPasscode('short', 'much-longer-passcode')).toBe(false);
    expect(verifyPasscode('', 'non-empty')).toBe(false);
    expect(verifyPasscode('non-empty', '')).toBe(false);
  });

  it('creates and verifies signed session tokens and rejects tampered or expired tokens', () => {
    const issuedAtMs = Date.UTC(2026, 11, 31, 12, 0, 0);
    const token = createSessionToken(TEST_SECRET, issuedAtMs, 3600);

    // Valid right after issuance and 30 minutes later
    expect(verifySessionToken(token, TEST_SECRET, issuedAtMs)).toBe(true);
    expect(verifySessionToken(token, TEST_SECRET, issuedAtMs + 1_800_000)).toBe(true);

    // Wrong signing secret fails
    expect(verifySessionToken(token, 'wrong-secret', issuedAtMs)).toBe(false);

    // Expired token fails
    expect(verifySessionToken(token, TEST_SECRET, issuedAtMs + 3_600_000)).toBe(false);
    expect(verifySessionToken(token, TEST_SECRET, issuedAtMs + 7_200_000)).toBe(false);

    // Tampered signature fails
    const [payloadPart, sigPart] = token.split('.');
    const flippedLastChar = sigPart?.endsWith('A') ? 'B' : 'A';
    const tamperedSig = `${payloadPart}.${sigPart?.slice(0, -1)}${flippedLastChar}`;
    expect(verifySessionToken(tamperedSig, TEST_SECRET, issuedAtMs)).toBe(false);

    // Tampered payload fails
    const forgedPayload = Buffer.from(
      JSON.stringify({ sub: 'owner', iat: 0, exp: 9_999_999_999 }),
      'utf8',
    ).toString('base64url');
    expect(verifySessionToken(`${forgedPayload}.${sigPart}`, TEST_SECRET, issuedAtMs)).toBe(
      false,
    );

    // Malformed tokens fail cleanly
    expect(verifySessionToken('not-a-valid-token', TEST_SECRET, issuedAtMs)).toBe(false);
    expect(verifySessionToken(undefined, TEST_SECRET, issuedAtMs)).toBe(false);
  });

  it('builds HttpOnly SameSite=Lax cookies with Secure flag when HTTPS/production', () => {
    const cookieProd = buildSessionCookie('abc.def', true);
    expect(cookieProd).toContain(`${SESSION_COOKIE_NAME}=abc.def`);
    expect(cookieProd).toContain('HttpOnly');
    expect(cookieProd).toContain('SameSite=Lax');
    expect(cookieProd).toContain('Path=/');
    expect(cookieProd).toContain(`Max-Age=${SESSION_MAX_AGE_SECONDS}`);
    expect(cookieProd).toContain('Secure');

    const cookieDev = buildSessionCookie('abc.def', false);
    expect(cookieDev).not.toContain('Secure');

    const clearCookie = buildClearSessionCookie(true);
    expect(clearCookie).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(clearCookie).toContain('Max-Age=0');
    expect(clearCookie).toContain('Secure');
  });

  it('parses cookies and enforces requireAuth with 401 when unauthenticated', () => {
    const parsed = parseCookies(`foo=bar; ${SESSION_COOKIE_NAME}=tok123.sig456; theme=dark`);
    expect(parsed[SESSION_COOKIE_NAME]).toBe('tok123.sig456');

    process.env.SESSION_SECRET = TEST_SECRET;
    const validToken = createSessionToken(TEST_SECRET);

    const validReq = {
      cookies: {},
      headers: { cookie: `${SESSION_COOKIE_NAME}=${validToken}` },
    } as unknown as VercelRequest;
    expect(isAuthenticatedRequest(validReq)).toBe(true);

    const okMock = createMockResponse();
    expect(requireAuth(validReq, okMock.res)).toBe(true);
    expect(okMock.getStatus()).toBe(200);

    const unauthReq = {
      cookies: {},
      headers: {},
    } as unknown as VercelRequest;
    const failMock = createMockResponse();
    expect(requireAuth(unauthReq, failMock.res)).toBe(false);
    expect(failMock.getStatus()).toBe(401);
  });
});
