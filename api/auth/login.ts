import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  buildSessionCookie,
  createSessionToken,
  isSecureRequest,
  parseJsonBody,
  verifyPasscode,
} from '../_lib/auth.js';

export const FAILED_LOGIN_DELAY_MS = 300;
const MAX_PASSCODE_LENGTH = 512;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'الطريقة غير مسموحة' });
    return;
  }

  const expectedPasscode = process.env.APP_PASSCODE;
  const sessionSecret = process.env.SESSION_SECRET;

  if (!expectedPasscode || !sessionSecret) {
    res.status(503).json({
      authenticated: false,
      error: 'إعدادات المزامنة غير مكتملة على الخادم',
    });
    return;
  }

  const body = parseJsonBody(req.body);
  const passcode = typeof body?.passcode === 'string' ? body.passcode : '';

  if (
    !passcode ||
    passcode.length > MAX_PASSCODE_LENGTH ||
    !verifyPasscode(passcode, expectedPasscode)
  ) {
    await delay(FAILED_LOGIN_DELAY_MS);
    res.status(401).json({
      authenticated: false,
      error: 'رمز الدخول غير صحيح',
    });
    return;
  }

  const token = createSessionToken(sessionSecret);
  res.setHeader('Set-Cookie', buildSessionCookie(token, isSecureRequest(req)));
  res.status(200).json({ authenticated: true });
}
