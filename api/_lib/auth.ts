import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

export const SESSION_COOKIE_NAME = 'kunnasha_session';
export const SESSION_MAX_AGE_SECONDS = 2_592_000; // 30 days

export interface SessionPayload {
  sub: 'owner';
  iat: number;
  exp: number;
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

export function verifyPasscode(candidate: string, expected: string): boolean {
  if (!candidate || !expected) {
    return false;
  }

  const candidateHash = sha256Buffer(candidate);
  const expectedHash = sha256Buffer(expected);
  return crypto.timingSafeEqual(candidateHash, expectedHash);
}

function signPayload(encodedPayload: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(encodedPayload, 'utf8')
    .digest('base64url');
}

export function createSessionToken(
  secret: string,
  nowMs: number = Date.now(),
  ttlSeconds: number = SESSION_MAX_AGE_SECONDS,
): string {
  if (!secret) {
    throw new Error('SESSION_SECRET is required to sign session tokens');
  }

  const iat = Math.floor(nowMs / 1000);
  const payload: SessionPayload = {
    sub: 'owner',
    iat,
    exp: iat + ttlSeconds,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signPayload(encodedPayload, secret);
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(
  token: string | undefined,
  secret: string | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!token || !secret) {
    return false;
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return false;
  }

  const [encodedPayload, providedSignature] = parts;
  if (!encodedPayload || !providedSignature) {
    return false;
  }

  const expectedSignature = signPayload(encodedPayload, secret);
  const sigMatch = crypto.timingSafeEqual(
    sha256Buffer(providedSignature),
    sha256Buffer(expectedSignature),
  );
  if (!sigMatch) {
    return false;
  }

  try {
    const rawJson = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    const parsed = JSON.parse(rawJson) as Partial<SessionPayload>;
    if (
      parsed.sub !== 'owner' ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.iat !== 'number'
    ) {
      return false;
    }

    const nowSec = Math.floor(nowMs / 1000);
    return parsed.exp > nowSec;
  } catch {
    return false;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }

  const cookies: Record<string, string> = {};
  for (const segment of cookieHeader.split(';')) {
    const separator = segment.indexOf('=');
    if (separator === -1) {
      continue;
    }
    const key = segment.slice(0, separator).trim();
    const rawVal = segment.slice(separator + 1).trim();
    if (!key) {
      continue;
    }
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

export function isSecureRequest(req: Pick<VercelRequest, 'headers'>): boolean {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const protoValue = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
  return (
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL === '1' ||
    protoValue === 'https'
  );
}

export function buildSessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function buildClearSessionCookie(secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function extractSessionToken(
  req: Pick<VercelRequest, 'cookies' | 'headers'>,
): string | undefined {
  if (req.cookies && typeof req.cookies[SESSION_COOKIE_NAME] === 'string') {
    return req.cookies[SESSION_COOKIE_NAME];
  }
  const parsed = parseCookies(req.headers.cookie);
  return parsed[SESSION_COOKIE_NAME];
}

export function isAuthenticatedRequest(
  req: Pick<VercelRequest, 'cookies' | 'headers'>,
  secret: string | undefined = process.env.SESSION_SECRET,
  nowMs: number = Date.now(),
): boolean {
  const token = extractSessionToken(req);
  return verifySessionToken(token, secret, nowMs);
}

export function requireAuth(req: VercelRequest, res: VercelResponse): boolean {
  if (isAuthenticatedRequest(req)) {
    return true;
  }

  res.setHeader('Cache-Control', 'no-store');
  res.status(401).json({ error: 'انتهت الجلسة أو يلزم تسجيل الدخول أولاً' });
  return false;
}

export function parseJsonBody(body: unknown): Record<string, unknown> | null {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }

  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }

  return null;
}
