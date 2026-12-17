// B39 · static guard over the API sources: the academy of a query only comes from the scope.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '..', '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

const sources = files(SRC).map((path) => ({
  path: relative(SRC, path),
  text: readFileSync(path, 'utf8'),
}));

const using = (pattern: RegExp) => sources.filter((s) => pattern.test(s.text)).map((s) => s.path);

describe('B39 · tenant rules of the API sources', () => {
  it('nothing sets app.academy_id by hand (only AcademyPool in @alq/database)', () => {
    expect(using(/app\.academy_id/)).toEqual([]);
  });

  it('only the tenant-aware client is created (no owner client, no second PrismaClient)', () => {
    expect(using(/\bcreatePrismaClient\(|new PrismaClient\(/)).toEqual([]);
    expect(using(/createTenantPrismaClient\(/)).toEqual(['infra/prisma/prisma.service.ts']);
  });

  it('global scopes and the test fallback are not used by business code', () => {
    expect(using(/\brunGlobal\(/).sort()).toEqual([
      'infra/prisma/academy-context.middleware.ts',
      'infra/prisma/academy-directory.service.ts',
      'infra/prisma/deployment-academy.service.ts',
    ]);
    expect(using(/setTestFallbackAcademy/)).toEqual([]);
    expect(using(/\brunInAcademy\(/).sort()).toEqual([
      'infra/prisma/academy-context.middleware.ts',
      'infra/prisma/academy-directory.service.ts',
      'infra/prisma/deployment-academy.service.ts',
    ]);
  });

  it('B40: links and origins use academyUrl(), the header is read once, caches are per academy', () => {
    expect(using(/config\.APP_URL/).sort()).toEqual([
      'infra/prisma/academy-url.ts',
      'modules/auth/auth-cookies.ts', // only http/https
    ]);
    // F41: the sales site and the address of an academy that does not exist yet.
    expect(using(/\b(siteUrl|academyUrlOf)\(/).sort()).toEqual([
      'infra/prisma/academy-url.ts',
      'modules/provisioning/provisioning.service.ts',
      'modules/trial-signups/trial-signups.service.ts',
    ]);
    expect(using(/ACADEMY_HEADER/)).toEqual(['infra/prisma/academy-context.middleware.ts']);
  });

  it('PB14: academies change only through the store, behind the signature of the Panel', () => {
    expect(using(/alq_provision_/)).toEqual(['modules/provisioning/provisioning.store.ts']);
    const controller = sources.find((s) => s.path.endsWith('provisioning.controller.ts'))?.text;
    expect(controller).toMatch(/@UseGuards\(ProvisioningGuard\)\s+@RateLimit/);
    expect(using(/\bacademy\.(create|update|upsert|delete)/)).toEqual([]);
  });

  it('B41: every Redis key is per academy, names come from academyName(), QR keys from QrSigner', () => {
    // A file that talks to Redis builds its keys with academyKey()/scopedKey(); only the
    // subdomain cache is shared by the pool.
    const redis = using(/redis\.client\b/);
    expect(redis.length).toBeGreaterThanOrEqual(5);
    const scoped = new Set(using(/\b(academyKey|scopedKey)\(/));
    expect(redis.filter((path) => !scoped.has(path))).toEqual([
      'infra/prisma/academy-directory.service.ts',
    ]);
    expect(using(/BRAND\.name/).sort()).toEqual([
      'infra/config/env.schema.ts', // default of MAIL_FROM_NAME (dedicated)
      'infra/prisma/academy-name.ts',
    ]);
    expect(using(/config\.QR_SIGNING_PRIVATE_KEY/)).toEqual(['modules/qr/qr-signer.ts']);
    expect(using(/alq_academies_(for_job|with_due_email)/)).toEqual([
      'infra/prisma/academy-directory.service.ts',
    ]);
  });
});
