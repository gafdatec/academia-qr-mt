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
    expect(using(/\brunGlobal\(/)).toEqual(['infra/prisma/deployment-academy.service.ts']);
    expect(using(/setTestFallbackAcademy/)).toEqual([]);
    expect(using(/\brunInRequestScope\(/)).toEqual(['infra/prisma/academy-context.middleware.ts']);
    expect(using(/\bbindAcademy\(/)).toEqual(['common/auth/auth.guard.ts']);
  });
});
