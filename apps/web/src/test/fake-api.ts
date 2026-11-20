import { vi } from 'vitest';

/** Test helpers: a fake `fetch` for the same-origin API (`/api/v1/...`). */
export interface ApiCall {
  method: string;
  path: string;
  body: unknown;
  headers: Record<string, string>;
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export const noContent = () => new Response(null, { status: 204 });

export const problem = (
  status: number,
  code: string,
  errors?: { path: string; message: string }[],
) =>
  new Response(
    JSON.stringify({
      type: `urn:alq:problem:${code}`,
      title: code,
      status,
      code,
      requestId: 'r1',
      ...(errors ? { errors } : {}),
    }),
    { status, headers: { 'content-type': 'application/problem+json' } },
  );

export const page = <T>(items: T[], total = items.length) => ({
  items,
  page: 1,
  pageSize: 25,
  total,
});

/** Installs a fake fetch; `handler` answers by method and path (query string included). */
export function fakeApi(handler: (call: ApiCall) => Response | Promise<Response>): ApiCall[] {
  const calls: ApiCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const call: ApiCall = {
        method: init.method ?? 'GET',
        path: url.replace(/^\/api\/v1/, ''),
        body: typeof init.body === 'string' ? JSON.parse(init.body) : (init.body ?? undefined),
        headers: (init.headers ?? {}) as Record<string, string>,
      };
      calls.push(call);
      return handler(call);
    }),
  );
  return calls;
}
