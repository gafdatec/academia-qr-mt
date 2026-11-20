import { Logger } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { ObjectStorage } from '../../infra/storage/object-storage.js';
import type { AuditService } from '../audit/audit.service.js';
import { DeletedPhotoPurger, PHOTO_PURGE_BATCH } from './deleted-photo-purger.js';

const A = '0193a6f2-0000-7000-8000-00000000000a';
const B = '0193a6f2-0000-7000-8000-00000000000b';
const SITE = '0193a6f2-0000-7000-8000-000000000001';
const key = (id: string) => `students/${id}/${id}.jpg`;
const row = (id: string, photoPath: string | null = key(id)) => ({ id, siteId: SITE, photoPath });

function setup(rows: ReturnType<typeof row>[], updated: Record<string, number> = {}) {
  const findMany = vi.fn().mockResolvedValue(rows);
  const updateMany = vi.fn(async ({ where }: { where: { id: string } }) => ({
    count: updated[where.id] ?? 1,
  }));
  const tx = { student: { updateMany } };
  const prisma = {
    client: {
      student: { findMany },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    },
  } as unknown as PrismaService;
  const record = vi.fn().mockResolvedValue(undefined);
  const audit = { record } as unknown as AuditService;
  const remove = vi.fn().mockResolvedValue(undefined);
  const storage = { put: vi.fn(), remove, signedUrl: vi.fn() } as unknown as ObjectStorage;
  return {
    purger: new DeletedPhotoPurger(prisma, audit, storage),
    findMany,
    updateMany,
    record,
    remove,
  };
}

describe('DeletedPhotoPurger (B16)', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('no candidates: the bucket is not called and nothing changes', async () => {
    const t = setup([]);
    expect(await t.purger.purge()).toBe(0);
    expect(t.remove).not.toHaveBeenCalled();
    expect(t.updateMany).not.toHaveBeenCalled();
    expect(t.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deletedAt: { not: null }, photoPath: { not: null } },
        orderBy: { deletedAt: 'asc' },
        take: PHOTO_PURGE_BATCH,
      }),
    );
  });

  it('objects removed first, then each reference cleared and audited as the system', async () => {
    const t = setup([row(A), row(B)]);
    expect(await t.purger.purge()).toBe(2);
    expect(t.remove).toHaveBeenCalledWith([key(A), key(B)]);
    expect(t.remove.mock.invocationCallOrder[0]).toBeLessThan(
      t.updateMany.mock.invocationCallOrder[0] ?? 0,
    );
    expect(t.updateMany).toHaveBeenCalledWith({
      where: { id: A, photoPath: key(A) },
      data: { photoPath: null },
    });
    expect(t.record).toHaveBeenCalledTimes(2);
    expect(t.record).toHaveBeenCalledWith(
      expect.anything(),
      { userId: null, role: null },
      {
        action: 'UPDATE',
        entity: 'student',
        entityId: B,
        siteId: SITE,
        before: { photo: 'set' },
        after: { photo: 'removed: student deleted' },
      },
    );
  });

  it('bucket failure: database untouched, no audit, returns 0, log without keys or ids', async () => {
    const t = setup([row(A)]);
    t.remove.mockRejectedValueOnce(new Error(`S3 503 on ${key(A)}`));
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    expect(await t.purger.purge()).toBe(0);
    expect(t.updateMany).not.toHaveBeenCalled();
    expect(t.record).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).not.toContain(A);
  });

  it('studentIds only narrows the deleted candidates (a live student is never selected)', async () => {
    const t = setup([]);
    expect(await t.purger.purge([A])).toBe(0);
    expect(t.findMany.mock.calls[0]?.[0].where).toEqual({
      deletedAt: { not: null },
      photoPath: { not: null },
      id: { in: [A] },
    });
    t.findMany.mockClear();
    expect(await t.purger.purge([])).toBe(0);
    expect(t.findMany).not.toHaveBeenCalled();
  });

  it('race: a reference that changed after the read is left alone and not audited', async () => {
    const t = setup([row(A), row(B)], { [A]: 0 });
    expect(await t.purger.purge()).toBe(1);
    expect(t.record).toHaveBeenCalledTimes(1);
    expect(t.record.mock.calls[0]?.[2]).toMatchObject({ entityId: B });
  });
});
