import { ACADEMY_HEADER } from '@alq/shared';
import { type NextRequest, NextResponse } from 'next/server';
import { hostTarget, isServicePath, poolBaseHost } from '@/lib/tenancy/host';

/**
 * F40 (ADR-0001 §4) · the subdomain decides the academy. Runs before the pages and before the
 * rewrite of /api/*: it drops any `X-Academy` of the browser and writes the one of the host, so
 * the API (no public domain) only gets a value from here. Unknown hosts reach nothing.
 */
export function proxy(request: NextRequest): NextResponse {
  const headers = new Headers(request.headers);
  headers.delete(ACADEMY_HEADER);
  const next = () => NextResponse.next({ request: { headers } });

  const baseHost = poolBaseHost();
  const { pathname } = request.nextUrl;
  // The platform checks the health with a host of its own.
  if (!baseHost || pathname === '/healthz') return next();

  const target = hostTarget(request.headers.get('host'), baseHost);
  if (target.kind === 'service') {
    return isServicePath(pathname) ? next() : new NextResponse(null, { status: 404 });
  }
  const isApi = pathname === '/api' || pathname.startsWith('/api/');
  if (target.kind === 'unknown') {
    if (isApi) return new NextResponse(null, { status: 404 });
    return next(); // the root layout answers "no encontramos esta academia"
  }
  headers.set(ACADEMY_HEADER, target.slug);
  return next();
}

export const config = {
  // Files of the build: the same for everybody.
  matcher: ['/((?!_next/static/|brand/|login/|plantillas/|serwist/).*)'],
};
