import type { Category, Faida } from '../types/faida';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export type SessionCheckResult =
  | { status: 'authenticated' }
  | { status: 'unauthenticated' }
  | { status: 'unavailable' }
  | { status: 'offline' };

export type LoginResult =
  | { ok: true }
  | {
      ok: false;
      code: 'invalid_passcode' | 'unavailable' | 'network_error' | 'server_error';
      message: string;
    };

export type CloudSyncResult =
  | { notModified: true; etag: string | null }
  | { notModified: false; fawaid: Faida[]; etag: string | null; syncedAt: string };

export interface ExtractSourceHint {
  book?: string;
  author?: string;
  sourceRef?: string;
}

export type ExtractRequestPayload =
  | {
      mode: 'image';
      imageBase64: string;
      mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
      sourceHint?: ExtractSourceHint;
    }
  | {
      mode: 'text';
      text: string;
      sourceHint?: ExtractSourceHint;
    };

export interface ExtractedFaidaDraft {
  title: string;
  content: string;
  category: Category;
  book?: string;
  author?: string;
  sourceRef?: string;
  tags: string[];
  comment?: string;
}

export type ExtractFawaidResult =
  | { ok: true; drafts: ExtractedFaidaDraft[]; warning?: string }
  | {
      ok: false;
      code:
        | 'unauthorized'
        | 'payload_too_large'
        | 'rate_limited'
        | 'unavailable'
        | 'offline'
        | 'server_error';
      message: string;
    };

function isJsonResponse(response: Response): boolean {
  const contentType = response.headers.get('content-type') ?? '';
  return contentType.toLowerCase().includes('application/json');
}

async function readJsonSafely(response: Response): Promise<Record<string, unknown> | null> {
  if (!isJsonResponse(response)) {
    return null;
  }
  try {
    const parsed = (await response.json()) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export async function checkSession(
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<SessionCheckResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'offline' };
  }

  try {
    const response = await fetchImpl('/api/auth/session', {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });

    if (response.status >= 500) {
      return { status: 'offline' };
    }

    if (response.status === 404 || !isJsonResponse(response)) {
      return { status: 'unavailable' };
    }

    const data = await readJsonSafely(response);
    if (data?.available === false) {
      return { status: 'unavailable' };
    }

    if (!response.ok || !data || typeof data.authenticated !== 'boolean') {
      return { status: 'offline' };
    }

    return data.authenticated
      ? { status: 'authenticated' }
      : { status: 'unauthenticated' };
  } catch {
    return { status: 'offline' };
  }
}

export async function loginWithPasscode(
  passcode: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<LoginResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      code: 'network_error',
      message: 'تعذّر الاتصال بالخادم — تحقق من اتصال الإنترنت',
    };
  }

  try {
    const response = await fetchImpl('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ passcode }),
    });

    if (response.status === 404 || response.status === 405 || !isJsonResponse(response)) {
      return {
        ok: false,
        code: 'unavailable',
        message: 'المزامنة غير متاحة حالياً — يعمل التطبيق محلياً',
      };
    }

    const data = await readJsonSafely(response);

    if (data?.available === false) {
      return {
        ok: false,
        code: 'unavailable',
        message: 'المزامنة غير متاحة حالياً — يعمل التطبيق محلياً',
      };
    }

    if (response.status === 401) {
      return {
        ok: false,
        code: 'invalid_passcode',
        message:
          typeof data?.error === 'string' ? data.error : 'رمز الدخول غير صحيح',
      };
    }

    if (response.status === 503) {
      return {
        ok: false,
        code: 'server_error',
        message:
          typeof data?.error === 'string'
            ? data.error
            : 'إعدادات المزامنة غير مكتملة على الخادم',
      };
    }

    if (response.ok && data?.authenticated === true) {
      return { ok: true };
    }

    return {
      ok: false,
      code: 'server_error',
      message:
        typeof data?.error === 'string' ? data.error : 'تعذّر تسجيل الدخول حالياً',
    };
  } catch {
    return {
      ok: false,
      code: 'network_error',
      message: 'تعذّر الاتصال بالخادم — تحقق من اتصال الإنترنت',
    };
  }
}

export async function logoutSession(
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<void> {
  try {
    await fetchImpl('/api/auth/session', {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
  } catch {
    // Clearing local sync state proceeds even if offline
  }
}

export async function fetchCloudSync(
  etag?: string | null,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<CloudSyncResult> {
  let response: Response;
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (etag) {
      headers['If-None-Match'] = etag;
    }
    response = await fetchImpl('/api/sync', {
      method: 'GET',
      credentials: 'same-origin',
      headers,
    });
  } catch {
    throw new ApiError(0, 'تعذّر الاتصال بالخادم — تحقق من اتصال الإنترنت');
  }

  if (response.status === 304) {
    return {
      notModified: true,
      etag: response.headers.get('etag') ?? etag ?? null,
    };
  }

  const data = await readJsonSafely(response);

  if (response.status === 401) {
    throw new ApiError(401, 'انتهت الجلسة — يرجى إعادة تسجيل الدخول');
  }

  if (!response.ok || !data || !Array.isArray(data.fawaid)) {
    throw new ApiError(
      response.status,
      typeof data?.error === 'string' ? data.error : 'تعذّرت المزامنة مع السحابة',
    );
  }

  return {
    notModified: false,
    fawaid: data.fawaid as Faida[],
    etag: response.headers.get('etag'),
    syncedAt:
      typeof data.syncedAt === 'string' ? data.syncedAt : new Date().toISOString(),
  };
}

export async function pushCreateFaida(
  faida: Faida,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<{ faida: Faida; etag: string | null }> {
  let response: Response;
  try {
    response = await fetchImpl('/api/fawaid', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(faida),
    });
  } catch {
    throw new ApiError(0, 'تعذّر الاتصال بالخادم — ستُرفع الفائدة عند عودة الإنترنت');
  }

  const data = await readJsonSafely(response);

  if (response.status === 401) {
    throw new ApiError(401, 'انتهت الجلسة — يرجى إعادة تسجيل الدخول');
  }

  if (!response.ok || !data) {
    throw new ApiError(
      response.status,
      typeof data?.error === 'string' ? data.error : 'تعذّر حفظ الفائدة في السحابة',
    );
  }

  return {
    faida: (data.faida as Faida | undefined) ?? faida,
    etag:
      typeof data.etag === 'string'
        ? data.etag
        : response.headers.get('etag'),
  };
}

export async function pushUpdateFaida(
  faida: Faida,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<{ faida: Faida; etag: string | null }> {
  let response: Response;
  try {
    response = await fetchImpl('/api/fawaid', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(faida),
    });
  } catch {
    throw new ApiError(0, 'تعذّر الاتصال بالخادم — ستُرفع التعديلات عند عودة الإنترنت');
  }

  const data = await readJsonSafely(response);

  if (response.status === 401) {
    throw new ApiError(401, 'انتهت الجلسة — يرجى إعادة تسجيل الدخول');
  }

  if (!response.ok || !data) {
    throw new ApiError(
      response.status,
      typeof data?.error === 'string' ? data.error : 'تعذّر تحديث الفائدة في السحابة',
    );
  }

  return {
    faida: (data.faida as Faida | undefined) ?? faida,
    etag:
      typeof data.etag === 'string'
        ? data.etag
        : response.headers.get('etag'),
  };
}

export async function pushDeleteFaida(
  id: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<{ deletedId: string; etag: string | null }> {
  let response: Response;
  try {
    response = await fetchImpl(`/api/fawaid?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new ApiError(0, 'تعذّر الاتصال بالخادم — سيُحذف السجل عند عودة الإنترنت');
  }

  const data = await readJsonSafely(response);

  if (response.status === 401) {
    throw new ApiError(401, 'انتهت الجلسة — يرجى إعادة تسجيل الدخول');
  }

  if (!response.ok || !data) {
    throw new ApiError(
      response.status,
      typeof data?.error === 'string' ? data.error : 'تعذّر حذف الفائدة من السحابة',
    );
  }

  return {
    deletedId: typeof data.deletedId === 'string' ? data.deletedId : id,
    etag:
      typeof data.etag === 'string'
        ? data.etag
        : response.headers.get('etag'),
  };
}

export const MAX_CLIENT_EXTRACT_BODY_BYTES = 4_000_000;

function measureUtf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).byteLength;
  }
  return text.length;
}

export async function extractFawaidWithAI(
  payload: ExtractRequestPayload,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ExtractFawaidResult> {
  const serializedBody = JSON.stringify(payload);
  if (measureUtf8ByteLength(serializedBody) > MAX_CLIENT_EXTRACT_BODY_BYTES) {
    return {
      ok: false,
      code: 'payload_too_large',
      message: 'حجم الطلب يتجاوز الحد المسموح — يرجى اختيار صورة أصغر أو تقصير النص',
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      code: 'offline',
      message: 'لا يوجد اتصال بالإنترنت — يتطلب الاستخراج بالذكاء الاصطناعي اتصالاً بالشبكة',
    };
  }

  let response: Response;
  try {
    response = await fetchImpl('/api/extract', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: serializedBody,
    });
  } catch {
    return {
      ok: false,
      code: 'offline',
      message: 'تعذّر الاتصال بالخادم — تحقق من اتصال الإنترنت',
    };
  }

  const data = await readJsonSafely(response);

  // Check explicit HTTP error statuses BEFORE non-JSON fallback so Vercel edge
  // responses (e.g. plain-text 413/502/503/504) are never masked as local preview.
  if (response.status === 401) {
    return {
      ok: false,
      code: 'unauthorized',
      message:
        typeof data?.error === 'string'
          ? data.error
          : 'انتهت الجلسة — يرجى تسجيل الدخول من «المزامنة والحساب»',
    };
  }

  if (response.status === 413) {
    return {
      ok: false,
      code: 'payload_too_large',
      message:
        typeof data?.error === 'string'
          ? data.error
          : 'حجم الصورة أو النص يتجاوز الحد المسموح',
    };
  }

  if (response.status === 429) {
    return {
      ok: false,
      code: 'rate_limited',
      message:
        typeof data?.error === 'string'
          ? data.error
          : 'تم تجاوز حد طلبات الذكاء الاصطناعي حالياً — يرجى المحاولة بعد قليل',
    };
  }

  if (response.status === 503) {
    return {
      ok: false,
      code: 'server_error',
      message:
        typeof data?.error === 'string'
          ? data.error
          : 'خدمة الاستخراج بالذكاء الاصطناعي غير مفعّلة على الخادم',
    };
  }

  if (response.status === 504) {
    return {
      ok: false,
      code: 'server_error',
      message:
        typeof data?.error === 'string'
          ? data.error
          : 'انتهت مهلة الاستجابة من خدمة الذكاء الاصطناعي — يرجى المحاولة مجدداً',
    };
  }

  if (response.status >= 500) {
    return {
      ok: false,
      code: 'server_error',
      message:
        typeof data?.error === 'string'
          ? data.error
          : 'تعذّر تحليل المحتوى عبر خدمة الذكاء الاصطناعي — يرجى المحاولة مجدداً',
    };
  }

  if (response.status === 404 || response.status === 405 || !isJsonResponse(response)) {
    return {
      ok: false,
      code: 'unavailable',
      message: 'خدمة الاستخراج بالذكاء الاصطناعي غير متاحة حالياً',
    };
  }

  if (data?.available === false) {
    return {
      ok: false,
      code: 'unavailable',
      message: 'خدمة الاستخراج بالذكاء الاصطناعي غير متاحة حالياً — يعمل التطبيق محلياً',
    };
  }

  if (!response.ok || !data || !Array.isArray(data.drafts)) {
    return {
      ok: false,
      code: 'server_error',
      message:
        typeof data?.error === 'string'
          ? data.error
          : 'تعذّر تحليل المحتوى عبر خدمة الذكاء الاصطناعي — يرجى المحاولة مجدداً',
    };
  }

  return {
    ok: true,
    drafts: data.drafts as ExtractedFaidaDraft[],
    ...(typeof data.warning === 'string' && data.warning.trim()
      ? { warning: data.warning.trim() }
      : {}),
  };
}
