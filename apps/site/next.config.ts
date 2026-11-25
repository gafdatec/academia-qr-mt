import type { NextConfig } from 'next';

/**
 * F27: Acadexy public site, exported as plain HTML (`out/`) and served by Caddy
 * (apps/site/Caddyfile), like the F14 landing. No Node server, no API, no cookies. Headers,
 * www → apex and caching live in the Caddyfile (`headers()` does not apply to a static export).
 * Photos are pre-optimized WebP files in public/fotos, so the image optimizer is off.
 */
const nextConfig: NextConfig = {
  output: 'export',
  reactStrictMode: true,
  poweredByHeader: false,
  // `next dev` would otherwise write apps/site/AGENTS.md; the repo has its own
  agentRules: false,
  trailingSlash: false,
  images: { unoptimized: true },
};

export default nextConfig;
