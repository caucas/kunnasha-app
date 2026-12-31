import type { VercelRequest, VercelResponse } from '@vercel/node';
import { parseJsonBody, requireAuth } from './_lib/auth.js';
import {
  isPayloadWithinSizeLimit,
  isValidFaidaId,
  validateFaidaPayload,
} from './_lib/faida.js';
import { commitFaidaChange, GitHubSyncError } from './_lib/github.js';

function readDeleteId(req: VercelRequest): string | null {
  const queryId = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
  if (typeof queryId === 'string' && queryId.trim()) {
    return queryId.trim();
  }

  const body = parseJsonBody(req.body);
  if (typeof body?.id === 'string' && body.id.trim()) {
    return body.id.trim();
  }

  return null;
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (!requireAuth(req, res)) {
    return;
  }

  try {
    if (req.method === 'POST') {
      if (!isPayloadWithinSizeLimit(req.body)) {
        res.status(413).json({ error: 'حجم بيانات الفائدة يتجاوز الحد المسموح' });
        return;
      }

      const body = parseJsonBody(req.body);
      const validation = validateFaidaPayload(body);
      if (!validation.ok) {
        res.status(400).json({ error: validation.error });
        return;
      }

      const target = validation.faida;
      const result = await commitFaidaChange((current) => {
        const withoutExisting = current.filter((item) => item.id !== target.id);
        return {
          nextFawaid: [target, ...withoutExisting],
          change: {
            action: 'upsert',
            faida: target,
            commitMessage: `Add faida ${target.id}`,
          },
        };
      });

      res.setHeader('ETag', result.etag);
      res.status(200).json({ faida: target, etag: result.etag });
      return;
    }

    if (req.method === 'PATCH') {
      if (!isPayloadWithinSizeLimit(req.body)) {
        res.status(413).json({ error: 'حجم بيانات الفائدة يتجاوز الحد المسموح' });
        return;
      }

      const body = parseJsonBody(req.body);
      const validation = validateFaidaPayload(body);
      if (!validation.ok) {
        res.status(400).json({ error: validation.error });
        return;
      }

      const incoming = validation.faida;
      let savedFaida = incoming;

      const result = await commitFaidaChange((current) => {
        const existing = current.find((item) => item.id === incoming.id);
        savedFaida = existing
          ? {
              ...incoming,
              createdAt: existing.createdAt,
            }
          : incoming;

        const nextFawaid = existing
          ? current.map((item) => (item.id === savedFaida.id ? savedFaida : item))
          : [savedFaida, ...current];

        return {
          nextFawaid,
          change: {
            action: 'upsert',
            faida: savedFaida,
            commitMessage: existing
              ? `Update faida ${savedFaida.id}`
              : `Add faida ${savedFaida.id}`,
          },
        };
      });

      res.setHeader('ETag', result.etag);
      res.status(200).json({ faida: savedFaida, etag: result.etag });
      return;
    }

    if (req.method === 'DELETE') {
      const targetId = readDeleteId(req);
      if (!isValidFaidaId(targetId)) {
        res.status(400).json({ error: 'معرّف الفائدة غير صالح' });
        return;
      }

      const result = await commitFaidaChange((current) => {
        const nextFawaid = current.filter((item) => item.id !== targetId);
        return {
          nextFawaid,
          change: {
            action: 'delete',
            id: targetId,
            commitMessage: `Delete faida ${targetId}`,
          },
        };
      });

      res.setHeader('ETag', result.etag);
      res.status(200).json({ deletedId: targetId, etag: result.etag });
      return;
    }

    res.setHeader('Allow', 'POST, PATCH, DELETE');
    res.status(405).json({ error: 'الطريقة غير مسموحة' });
  } catch (err) {
    if (err instanceof GitHubSyncError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'حدث خطأ غير متوقع أثناء حفظ التغيير' });
  }
}
