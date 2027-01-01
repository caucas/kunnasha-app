import type { VercelRequest, VercelResponse } from '@vercel/node';
import { parseJsonBody, requireAuth } from './_lib/auth.js';
import {
  ExtractError,
  extractFawaid,
  logExtractFailure,
  MAX_IMAGE_BASE64_BYTES,
  resolveGeminiApiKey,
  resolveGeminiModel,
  sanitizeLogMessage,
  validateExtractRequest,
  type ValidatedExtractRequest,
} from './_lib/extract.js';
import { isPayloadWithinSizeLimit } from './_lib/faida.js';

export const config = {
  maxDuration: 60,
};

// Allow base64 image up to 4 MB plus JSON metadata wrapper overhead
const MAX_RAW_EXTRACT_BODY_BYTES = MAX_IMAGE_BASE64_BYTES + 128_000;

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

  if (!requireAuth(req, res)) {
    return;
  }

  const apiKey = resolveGeminiApiKey();
  const model = resolveGeminiModel();
  if (!apiKey) {
    logExtractFailure({
      stage: 'sdk_call',
      model,
      status: 503,
      code: 'MISSING_API_KEY',
      message: 'GEMINI_API_KEY is missing or empty',
    });
    res.status(503).json({
      error: 'خدمة الاستخراج بالذكاء الاصطناعي غير مفعّلة على الخادم',
    });
    return;
  }

  if (!isPayloadWithinSizeLimit(req.body, MAX_RAW_EXTRACT_BODY_BYTES)) {
    res.status(413).json({
      error: 'حجم الطلب يتجاوز الحد المسموح (٤ ميغابايت)',
    });
    return;
  }

  const body = parseJsonBody(req.body);
  if (!body) {
    res.status(400).json({ error: 'بيانات الطلب غير صالحة' });
    return;
  }

  let validated: ValidatedExtractRequest | undefined;
  try {
    validated = validateExtractRequest(body);
    const result = await extractFawaid(validated, {
      apiKey,
      model,
    });

    res.status(200).json(result);
  } catch (err) {
    if (err instanceof ExtractError) {
      res.status(err.status).json({ error: err.message });
      return;
    }

    const sensitiveValues: string[] = [apiKey];
    if (validated) {
      sensitiveValues.push(
        validated.mode === 'image' ? validated.imageBase64 : validated.text,
      );
    } else {
      if (typeof body.text === 'string' && body.text.trim()) {
        sensitiveValues.push(body.text);
      }
      if (typeof body.imageBase64 === 'string' && body.imageBase64.trim()) {
        sensitiveValues.push(body.imageBase64);
      }
    }

    const rawMessage = err instanceof Error ? err.message : 'Unexpected extraction error';
    logExtractFailure({
      stage: 'sdk_call',
      model,
      status: 502,
      code: 'UNEXPECTED_ERROR',
      message: sanitizeLogMessage(rawMessage, sensitiveValues),
    });

    res.status(502).json({
      error: 'تعذّر تحليل المحتوى عبر خدمة الذكاء الاصطناعي — يرجى المحاولة مجدداً',
    });
  }
}
