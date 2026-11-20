/**
 * B14 · Railway healthcheck of the `web` service: answers from the Next server itself (no API,
 * no database), so a deploy is marked healthy as soon as the new server can serve pages.
 */
export const dynamic = 'force-dynamic';

export function GET(): Response {
  return new Response('ok', {
    status: 200,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}
