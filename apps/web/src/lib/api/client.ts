import { API_PREFIX, isProblemDetails, PROBLEM_CONTENT_TYPE, SITE_HEADER } from '@alq/shared';
import { ApiError } from './errors';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ApiRequestOptions {
  method?: Method;
  /** JSON body (serialized by the client), or a `Blob` sent as raw bytes with its own type. */
  body?: unknown;
  /** Active site for staff routes (`x-site-id`). */
  siteId?: string;
  signal?: AbortSignal;
  /** Skip the automatic refresh-and-retry on 401 (auth endpoints). */
  skipRefresh?: boolean;
}

/**
 * Endpoints where a 401 is a business answer (bad credentials, dead refresh token), never an
 * expired access token: the client must not try to refresh for them.
 */
const NO_REFRESH_PATHS = new Set([
  '/auth/login',
  '/auth/refresh',
  '/auth/logout',
  '/auth/password/forgot',
  '/auth/password/reset',
]);

/** One refresh at a time per tab: parallel 401s wait for the same rotation. */
let refreshInFlight: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  refreshInFlight ??= fetch(`${API_PREFIX}/auth/refresh`, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
  })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

function retryAfter(res: Response): number | undefined {
  const raw = res.headers.get('retry-after');
  if (!raw) return undefined;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

async function toApiError(res: Response): Promise<ApiError> {
  const type = res.headers.get('content-type') ?? '';
  if (type.includes(PROBLEM_CONTENT_TYPE) || type.includes('application/json')) {
    const body: unknown = await res.json().catch(() => null);
    if (isProblemDetails(body)) {
      return new ApiError(res.status, body.code, {
        problem: body,
        retryAfterSeconds: retryAfter(res),
      });
    }
  }
  return new ApiError(res.status, 'UNEXPECTED_RESPONSE', { retryAfterSeconds: retryAfter(res) });
}

async function send(path: string, options: ApiRequestOptions): Promise<Response> {
  const headers: Record<string, string> = { accept: 'application/json' };
  const raw = options.body instanceof Blob ? options.body : null;
  if (raw) headers['content-type'] = raw.type || 'application/octet-stream';
  else if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.siteId) headers[SITE_HEADER] = options.siteId;
  try {
    return await fetch(`${API_PREFIX}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: options.signal,
    });
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    throw new ApiError(0, 'NETWORK_ERROR', { cause });
  }
}

/** Sends the request; on `401 UNAUTHORIZED` rotates the session once and retries once. */
async function request(path: string, options: ApiRequestOptions): Promise<Response> {
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new Error(`apiFetch: path must be relative to ${API_PREFIX} (got "${path}")`);
  }
  let res = await send(path, options);

  const canRefresh = !options.skipRefresh && !NO_REFRESH_PATHS.has(path.split('?')[0] ?? path);
  if (res.status === 401 && canRefresh) {
    const error = await toApiError(res.clone());
    if (error.code === 'UNAUTHORIZED') {
      await refreshSession();
      res = await send(path, options);
    }
  }

  if (!res.ok) throw await toApiError(res);
  return res;
}

/**
 * Same-origin call to the API (`/api/v1/...`, proxied by Next). Auth is the httpOnly cookie pair:
 * on `401 UNAUTHORIZED` (expired access token) it rotates the session once and retries once.
 * The retry also runs when the refresh lost a race with another tab (that tab already rotated
 * the cookies). Throws `ApiError` for any non-2xx answer; returns `undefined` for 204.
 */
export async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const res = await request(path, options);
  if (res.status === 204 || res.headers.get('content-length') === '0') return undefined as T;
  try {
    return (await res.json()) as T;
  } catch (cause) {
    throw new ApiError(res.status, 'UNEXPECTED_RESPONSE', { cause });
  }
}

export interface ApiDownload {
  blob: Blob;
  /** Safe file name (letters, digits, `.`, `_`, `-`), from `Content-Disposition` or the fallback. */
  filename: string;
}

/** `attachment; filename="x.csv"` → `x.csv`; anything odd → the fallback (never a path). */
export function downloadFilename(disposition: string | null, fallback: string): string {
  const raw = /filename="?([^";]+)"?/i.exec(disposition ?? '')?.[1]?.trim() ?? '';
  const safe = raw.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^[._]+/, '');
  return safe.length > 0 && safe.length <= 120 ? safe : fallback;
}

/**
 * A file from the API (F11 reports): same auth, refresh and `ApiError` rules as `apiFetch`, but
 * the body is returned as a `Blob`. Errors still arrive as problem+json.
 */
export async function apiDownload(
  path: string,
  fallbackName: string,
  options: Omit<ApiRequestOptions, 'body' | 'method'> = {},
): Promise<ApiDownload> {
  const res = await request(path, { ...options, method: 'GET' });
  try {
    const blob = await res.blob();
    return {
      blob,
      filename: downloadFilename(res.headers.get('content-disposition'), fallbackName),
    };
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    throw new ApiError(0, 'NETWORK_ERROR', { cause });
  }
}
