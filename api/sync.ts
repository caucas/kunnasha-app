import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAuth } from './_lib/auth.js';
import { GitHubSyncError, readIndex } from './_lib/github.js';

export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'الطريقة غير مسموحة' });
    return;
  }

  if (!requireAuth(req, res)) {
    return;
  }

  const rawIfNoneMatch = req.headers['if-none-match'];
  const ifNoneMatch = Array.isArray(rawIfNoneMatch)
    ? rawIfNoneMatch[0]
    : rawIfNoneMatch;

  try {
    const result = await readIndex({ ifNoneMatch });

    if (result.etag) {
      res.setHeader('ETag', result.etag);
    }

    if (result.notModified) {
      res.status(304).end();
      return;
    }

    res.status(200).json({
      fawaid: result.fawaid,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    if (err instanceof GitHubSyncError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'حدث خطأ غير متوقع أثناء المزامنة' });
  }
}
