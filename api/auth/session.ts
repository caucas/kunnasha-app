import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  buildClearSessionCookie,
  isAuthenticatedRequest,
  isSecureRequest,
} from '../_lib/auth.js';

export default function handler(req: VercelRequest, res: VercelResponse): void {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const authenticated = isAuthenticatedRequest(req);
    res.status(200).json({ authenticated });
    return;
  }

  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', buildClearSessionCookie(isSecureRequest(req)));
    res.status(200).json({ authenticated: false });
    return;
  }

  res.setHeader('Allow', 'GET, DELETE');
  res.status(405).json({ error: 'الطريقة غير مسموحة' });
}
