import { describe, expect, it } from 'vitest';
import { isolateBatches } from './tenant-batching.js';
import {
  AcademyContextError,
  currentAcademyScope,
  requireAcademyId,
  runGlobal,
  runInAcademy,
} from './tenant-context.js';
import { scopeArgs, tenantModelInfo } from './tenant-extension.js';

const A = '0193b2c4-0000-7000-8000-00000000000a';
const B = '0193b2c4-0000-7000-8000-00000000000b';

const info = tenantModelInfo({
  models: {
    Academy: { fields: [{ name: 'id', kind: 'scalar', type: 'String' }] },
    Site: {
      fields: [
        { name: 'academyId', kind: 'scalar', type: 'String' },
        { name: 'code', kind: 'scalar', type: 'String' },
        { name: 'academy', kind: 'object', type: 'Academy' },
        { name: 'students', kind: 'object', type: 'Student' },
      ],
    },
    Student: {
      fields: [
        { name: 'academyId', kind: 'scalar', type: 'String' },
        { name: 'siteId', kind: 'scalar', type: 'String' },
        { name: 'site', kind: 'object', type: 'Site' },
        { name: 'academy', kind: 'object', type: 'Academy' },
      ],
    },
  },
});

describe('tenant context', () => {
  it('scopes, nests and requires a uuid', () => {
    expect(currentAcademyScope()).toBeUndefined();
    expect(() => requireAcademyId()).toThrow(AcademyContextError);
    runInAcademy(A, () => {
      expect(requireAcademyId()).toBe(A);
      runInAcademy(B, () => expect(requireAcademyId()).toBe(B));
      expect(requireAcademyId()).toBe(A);
    });
    expect(() => runInAcademy('not-a-uuid', () => 1)).toThrow(AcademyContextError);
    runGlobal('catalog', () => expect(() => requireAcademyId()).toThrow(/global: catalog/));
    expect(() => runGlobal(' ', () => 1)).toThrow(AcademyContextError);
  });

  it('keeps the scope for lazy thenables (Prisma promises start on then)', async () => {
    // biome-ignore lint/suspicious/noThenProperty: a lazy thenable is exactly what is tested
    const lazy = { then: (resolve: (v: string) => void) => resolve(requireAcademyId()) };
    await expect(runInAcademy(A, () => lazy)).resolves.toBe(A);
  });

  it('carries the subdomain of the academy only when it was resolved (B40)', () => {
    runInAcademy(A, () => expect(currentAcademyScope()?.slug).toBe('academia-x'), 'academia-x');
    runInAcademy(A, () => expect(currentAcademyScope()?.slug).toBeNull());
  });
});

describe('isolateBatches (B40)', () => {
  it('refuses a client whose data loader it does not know', () => {
    expect(() => isolateBatches({})).toThrow(/data loader changed/);
  });
});

describe('tenant extension (scopeArgs)', () => {
  it('leaves global models alone and refuses academy models without an academy', () => {
    expect(scopeArgs(info, 'Academy', 'findMany', { where: { slug: 'x' } })).toEqual({
      where: { slug: 'x' },
    });
    expect(() => scopeArgs(info, 'Site', 'findMany', {})).toThrow(/no academy context/);
    runGlobal('x', () =>
      expect(() => scopeArgs(info, 'Site', 'count', {})).toThrow(/need an academy/),
    );
  });

  it('adds academyId to every where and refuses another academy', () => {
    runInAcademy(A, () => {
      for (const op of ['findUnique', 'findFirst', 'findMany', 'count', 'update', 'deleteMany']) {
        expect(scopeArgs(info, 'Site', op, { where: { code: 'X' } })?.where).toEqual({
          code: 'X',
          academyId: A,
        });
      }
      expect(scopeArgs(info, 'Site', 'findMany', undefined)).toEqual({ where: { academyId: A } });
      expect(scopeArgs(info, 'Site', 'findMany', { where: { academyId: A } })?.where).toEqual({
        academyId: A,
      });
      expect(() => scopeArgs(info, 'Site', 'findMany', { where: { academyId: B } })).toThrow(
        AcademyContextError,
      );
    });
  });

  it('sets the academy on created data (scalar or relation form) and never moves rows', () => {
    runInAcademy(A, () => {
      expect(scopeArgs(info, 'Student', 'create', { data: { siteId: 's' } })?.data).toEqual({
        siteId: 's',
        academyId: A,
      });
      expect(
        scopeArgs(info, 'Student', 'create', { data: { site: { connect: { id: 's' } } } })?.data,
      ).toEqual({ site: { connect: { id: 's' } } });
      expect(() =>
        scopeArgs(info, 'Student', 'create', {
          data: { site: { connect: { id: 's' } }, academy: { connect: { id: B } } },
        }),
      ).toThrow(AcademyContextError);
      expect(
        scopeArgs(info, 'Site', 'createMany', { data: [{ code: 'a' }, { code: 'b' }] })?.data,
      ).toEqual([
        { code: 'a', academyId: A },
        { code: 'b', academyId: A },
      ]);
      const upsert = scopeArgs(info, 'Site', 'upsert', {
        where: { id: 'x' },
        create: { code: 'a' },
        update: { code: 'b' },
      });
      expect(upsert).toMatchObject({ where: { id: 'x', academyId: A }, create: { academyId: A } });
      expect(() =>
        scopeArgs(info, 'Site', 'create', { data: { code: 'a', academyId: B } }),
      ).toThrow(AcademyContextError);
      expect(() =>
        scopeArgs(info, 'Site', 'update', { where: { id: 'x' }, data: { academyId: A } }),
      ).toThrow(/cannot change/);
      expect(() =>
        scopeArgs(info, 'Site', 'createMany', { data: [{ code: 'a', academyId: B }] }),
      ).toThrow(AcademyContextError);
    });
  });
});
