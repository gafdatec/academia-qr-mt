import { join } from 'node:path';
import type { NextConfig } from 'next';

/**
 * Same-origin API: the browser calls /api/* on the web domain and Next proxies it to the NestJS
 * API. Rewrites and headers are computed at BUILD time, so the production image receives
 * API_INTERNAL_URL (Railway: http://api.railway.internal:4000) and PHOTO_STORAGE_ORIGIN as
 * build args; apps/web/Dockerfile refuses to build without them (B14).
 */
const apiUrl = apiInternalUrl(process.env.API_INTERNAL_URL ?? 'http://localhost:4000');

function apiInternalUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(
      'API_INTERNAL_URL must be an http(s) origin, e.g. http://api.railway.internal:4000',
    );
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== value.replace(/\/$/, '')) {
    throw new Error(
      'API_INTERNAL_URL must be an http(s) origin, e.g. http://api.railway.internal:4000',
    );
  }
  return url.origin;
}

/**
 * F40 · web of a pool (many academies, one per subdomain): base host of the subdomains, e.g.
 * `acadexy.app` or `localhost:3000`. Unset = dedicated installation. Also baked at build time: it
 * decides whether the pages are static (dedicated) or carry the brand of each academy.
 */
const poolBaseHost = process.env.NEXT_PUBLIC_POOL_BASE_HOST;
if (poolBaseHost && !/^[a-z0-9.-]+(?::\d{2,5})?$/.test(poolBaseHost)) {
  throw new Error('NEXT_PUBLIC_POOL_BASE_HOST must be a host without protocol, e.g. acadexy.app');
}

const isDev = process.env.NODE_ENV !== 'production';

/**
 * Student photos are read through short-lived presigned URLs of the private S3 bucket (B14:
 * Railway Buckets, virtual-hosted `https://<bucket>.<endpoint host>`), so img-src must allow
 * that origin (and only it). The local storage driver of development serves them under /api on
 * our own origin ('self').
 */
function photoStorageOrigin(value: string | undefined): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('PHOTO_STORAGE_ORIGIN must be an https origin');
  }
  if (url.protocol !== 'https:' || url.origin !== value.replace(/\/$/, '')) {
    throw new Error(
      'PHOTO_STORAGE_ORIGIN must be an https origin (no path), e.g. https://bucket.storage.example.com',
    );
  }
  return url.origin;
}

const photoOrigin = photoStorageOrigin(process.env.PHOTO_STORAGE_ORIGIN);

/**
 * Static CSP (no nonces): pages are prerendered shells and F7 caches them for offline use, so a
 * per-request nonce cannot work. Inline scripts stay allowed because Next.js needs them to
 * hydrate; React escapes all rendered data and no page injects raw HTML.
 * img-src: our origin plus the bucket origin of the student photos (F4, B14).
 * frame-src: only the OpenStreetMap embed of a site's map (F3), loaded when the admin asks.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${photoOrigin ? ` ${photoOrigin}` : ''}`,
  "font-src 'self'",
  `connect-src 'self'${isDev ? ' ws: wss:' : ''}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  'frame-src https://www.openstreetmap.org',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // camera stays allowed for our own origin (QR scanner)
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
  // F14: the system is internal (sistema.<dominio>); search engines must never index it.
  // The academy public website, if any, is a separate site and nothing links them.
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
];

const nextConfig: NextConfig = {
  // B14: self-contained server (apps/web/server.js + traced node_modules) for the Docker image.
  output: 'standalone',
  // Monorepo: trace workspace packages (@alq/shared) from the repository root.
  outputFileTracingRoot: join(import.meta.dirname, '..', '..'),
  reactStrictMode: true,
  poweredByHeader: false,
  // `next dev` would otherwise write apps/web/AGENTS.md; the repo has its own (root AGENTS.md)
  agentRules: false,
  // F40: the server asks the API for the brand of the academy (same origin as the rewrite).
  env: { ALQ_API_ORIGIN: apiUrl },
  // `next dev` of a pool is opened as http://<academy>.localhost:3000
  ...(isDev && poolBaseHost ? { allowedDevOrigins: [`*.${poolBaseHost.split(':')[0]}`] } : {}),
  async rewrites() {
    const api = [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }];
    // F40 · pool: the images of the installed app are drawn per academy (app/marca/[file]) instead
    // of the static ones of the build. After proxy.ts, so they already carry the academy.
    const images = [
      { source: '/icon', destination: '/marca/icon' },
      { source: '/apple-icon', destination: '/marca/apple-icon' },
      { source: '/pwa/:file', destination: '/marca/:file' },
    ];
    return { beforeFiles: poolBaseHost ? images : [], afterFiles: api, fallback: [] };
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
