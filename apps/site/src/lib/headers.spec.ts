import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..', '..', '..', '..');

function parseHeadersFile(content: string): Map<string, Map<string, string>> {
  const result = new Map<string, Map<string, string>>();
  let currentPath: string | null = null;
  const lines = content.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!line.startsWith(' ')) {
      currentPath = trimmed;
      result.set(currentPath, new Map());
    } else if (currentPath) {
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx > 0) {
        const key = trimmed.slice(0, colonIdx).trim();
        const value = trimmed.slice(colonIdx + 1).trim();
        const pathMap = result.get(currentPath);
        if (pathMap) pathMap.set(key.toLowerCase(), value);
      }
    }
  }
  return result;
}

function parseCaddyfileHeaders(content: string): Map<string, Map<string, string>> {
  const result = new Map<string, Map<string, string>>();
  const lines = content.split('\n');
  let inHeaderBlock = false;
  let _currentMatcher: string | null = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === 'header {') {
      inHeaderBlock = true;
      _currentMatcher = '*'; // default matcher
      continue;
    }
    if (inHeaderBlock && trimmed === '}') {
      inHeaderBlock = false;
      _currentMatcher = null;
      continue;
    }
    if (inHeaderBlock) {
      // Inside header block: lines are "Header-Name "value"" or "-Header-Name" (remove)
      // Skip comments
      if (trimmed.startsWith('#')) continue;
      // Handle -Server (remove header)
      if (trimmed.startsWith('-')) continue;
      const spaceIdx = trimmed.indexOf(' ');
      if (spaceIdx > 0) {
        const key = trimmed.slice(0, spaceIdx).trim();
        const value = trimmed
          .slice(spaceIdx + 1)
          .trim()
          .replace(/^"|"$/g, '');
        if (!result.has('*')) result.set('*', new Map());
        result.get('*')?.set(key.toLowerCase(), value);
      }
      continue;
    }
    // Also parse @immutable and @revalidate header blocks (outside the main header block)
    if (trimmed.startsWith('header @')) {
      const match = trimmed.match(/^header\s+(@\w+)\s+(.+)$/);
      if (match?.[1] && match[2]) {
        const matcher = match[1];
        const headerLine = match[2].trim();
        if (!result.has(matcher)) result.set(matcher, new Map());
        const matcherMap = result.get(matcher);
        if (matcherMap) {
          const spaceIdx = headerLine.indexOf(' ');
          if (spaceIdx > 0) {
            const key = headerLine.slice(0, spaceIdx).trim();
            const value = headerLine
              .slice(spaceIdx + 1)
              .trim()
              .replace(/^"|"$/g, '');
            matcherMap.set(key.toLowerCase(), value);
          }
        }
      }
    }
  }
  return result;
}

describe('headers consistency: _headers vs Caddyfile', () => {
  const headersContent = readFileSync(join(ROOT, 'apps/site/public/_headers'), 'utf-8');
  const caddyfileContent = readFileSync(join(ROOT, 'apps/site/Caddyfile'), 'utf-8');
  const headers = parseHeadersFile(headersContent);
  const caddy = parseCaddyfileHeaders(caddyfileContent);

  // Expected CSP value from Caddyfile
  const EXPECTED_CSP =
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests";

  it('CSP matches exactly between _headers and Caddyfile', () => {
    const cspHeaders = headers.get('/*')?.get('content-security-policy');
    const cspCaddy = caddy.get('*')?.get('content-security-policy');
    expect(cspHeaders).toBe(EXPECTED_CSP);
    expect(cspCaddy).toBe(EXPECTED_CSP);
    expect(cspHeaders).toBe(cspCaddy);
  });

  it('HSTS matches exactly', () => {
    const hstsHeaders = headers.get('/*')?.get('strict-transport-security');
    const hstsCaddy = caddy.get('*')?.get('strict-transport-security');
    expect(hstsHeaders).toBe('max-age=31536000; includeSubDomains');
    expect(hstsCaddy).toBe('max-age=31536000; includeSubDomains');
    expect(hstsHeaders).toBe(hstsCaddy);
  });

  it('Permissions-Policy matches exactly', () => {
    const permHeaders = headers.get('/*')?.get('permissions-policy');
    const permCaddy = caddy.get('*')?.get('permissions-policy');
    expect(permHeaders).toBe('camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    expect(permCaddy).toBe('camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    expect(permHeaders).toBe(permCaddy);
  });

  it('All security headers on /* match between _headers and Caddyfile', () => {
    const securityHeaders = [
      'content-security-policy',
      'strict-transport-security',
      'x-content-type-options',
      'x-frame-options',
      'referrer-policy',
      'permissions-policy',
      'cross-origin-opener-policy',
    ];
    for (const key of securityHeaders) {
      const hVal = headers.get('/*')?.get(key);
      const cVal = caddy.get('*')?.get(key);
      expect(hVal).toBeDefined();
      expect(cVal).toBeDefined();
      expect(hVal).toBe(cVal);
    }
  });

  it('Cache-Control on /* is revalidate (not immutable)', () => {
    const cc = headers.get('/*')?.get('cache-control');
    expect(cc).toBe('public, max-age=0, must-revalidate');
  });

  it('Immutable cache rules exist for /_next/static/* and /fotos/*', () => {
    const immutable = 'public, max-age=31536000, immutable';
    expect(headers.get('/_next/static/*')?.get('cache-control')).toBe(immutable);
    expect(headers.get('/fotos/*')?.get('cache-control')).toBe(immutable);
    const caddyImmutable = caddy.get('@immutable')?.get('cache-control');
    expect(caddyImmutable).toBeDefined();
    expect(caddyImmutable).toBe(immutable);
  });

  it('Revalidate cache rule exists for non-immutable paths in Caddyfile', () => {
    expect(caddy.get('@revalidate')?.get('cache-control')).toBe(
      'public, max-age=0, must-revalidate',
    );
  });

  it('Cloudflare Pages noindex rules use documented placeholder patterns', () => {
    const noindex1 = headers.get('https://:project.pages.dev/*')?.get('x-robots-tag');
    const noindex2 = headers.get('https://:version.:project.pages.dev/*')?.get('x-robots-tag');
    expect(noindex1).toBeDefined();
    expect(noindex1).toBe('noindex');
    expect(noindex2).toBeDefined();
    expect(noindex2).toBe('noindex');
  });

  it('No _headers rule pattern contains more than one asterisk', () => {
    for (const pattern of headers.keys()) {
      const asteriskCount = (pattern.match(/\*/g) || []).length;
      expect(asteriskCount).toBeLessThanOrEqual(1);
    }
  });

  it('Noindex is not applied to /* or acadexy.app', () => {
    const rootNoindex = headers.get('/*')?.get('x-robots-tag');
    expect(rootNoindex).toBeUndefined();
    for (const pattern of headers.keys()) {
      if (pattern.includes('acadexy.app') && !pattern.includes(':project')) {
        const noindex = headers.get(pattern)?.get('x-robots-tag');
        expect(noindex).toBeUndefined();
      }
    }
  });

  it('No extra security headers differ between _headers and Caddyfile', () => {
    const allHeaderKeys = new Set([
      ...(headers.get('/*')?.keys() || []),
      ...(caddy.get('*')?.keys() || []),
    ]);
    for (const key of allHeaderKeys) {
      if (key === 'cache-control') continue; // intentionally different per path
      if (key === '-server') continue; // Caddyfile-only removal
      const hVal = headers.get('/*')?.get(key);
      const cVal = caddy.get('*')?.get(key);
      if (hVal !== undefined || cVal !== undefined) {
        expect(hVal).toBe(cVal);
      }
    }
  });
});
