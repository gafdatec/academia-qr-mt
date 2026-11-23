import { describe, expect, it, vi } from 'vitest';
import type { Clock } from '../../infra/clock/clock.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { ObjectStorage } from '../../infra/storage/object-storage.js';
import type { AuditService } from '../audit/audit.service.js';
import type { GuardianAnonymizer } from './guardian-anonymizer.js';
import { anonymizedDocument, cutoffs } from './retention.db.js';
import { RetentionService } from './retention.service.js';
import type { RetentionNotices } from './retention-notices.js';
import type { StudentAnonymizer } from './student-anonymizer.js';

const NOW = new Date('2026-11-23T09:10:00.000Z'); // 04:10 in Lima

describe('B19 · retention helpers', () => {
  it('anonymized document: "X" + 19 hex digits of the id, valid for type OTHER', () => {
    const doc = anonymizedDocument('0196f0c2-8f1a-7a3b-9c4d-5e6f7a8b9c0d');
    expect(doc).toBe('XA3B9C4D5E6F7A8B9C0D');
    expect(doc).toMatch(/^[A-Z0-9]{4,20}$/);
  });

  it('cutoffs: whole Lima days, compared with "<" (00:00 Lima of the next day)', () => {
    const cut = cutoffs(NOW);
    expect(cut.today).toBe('2026-11-23');
    expect(cut.leftBefore.toISOString()).toBe('2024-11-24T05:00:00.000Z');
    expect(cut.noticeLeftBefore.toISOString()).toBe('2024-12-24T05:00:00.000Z');
    expect(cut.noticedBefore.toISOString()).toBe('2026-10-25T05:00:00.000Z');
    expect(cut.paidBefore.toISOString()).toBe('2021-11-24T05:00:00.000Z');
    expect(cut.dates.anonymizeOn).toBe('2026-12-23');
  });
});

describe('B19 · RetentionService.run', () => {
  const setup = (removeFails: boolean) => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([
        { id: 'a', photo_path: 'students/a/p.jpg' },
        { id: 'b', photo_path: null },
      ])
      .mockResolvedValueOnce([]) // due guardians
      .mockResolvedValue([{ n: 0 }]); // remaining
    const prisma = {
      client: {
        $queryRaw: queryRaw,
        $transaction: vi.fn(async (fn: (tx: unknown) => unknown) =>
          fn({ $executeRaw: vi.fn().mockResolvedValue(0) }),
        ),
      },
    } as unknown as PrismaService;
    const storage = {
      remove: removeFails ? vi.fn().mockRejectedValue(new Error('bucket down')) : vi.fn(),
    } as unknown as ObjectStorage;
    const students = { anonymize: vi.fn().mockResolvedValue(true) };
    const service = new RetentionService(
      prisma,
      { now: () => NOW } as Clock,
      { record: vi.fn() } as unknown as AuditService,
      {
        run: vi.fn().mockResolvedValue({ noticed: 2, messages: 3 }),
      } as unknown as RetentionNotices,
      students as unknown as StudentAnonymizer,
      { anonymize: vi.fn() } as unknown as GuardianAnonymizer,
      storage,
    );
    return { service, students, storage };
  };

  it('deletes the photo object first, then anonymizes', async () => {
    const { service, students, storage } = setup(false);
    const out = await service.run(false);
    expect(storage.remove).toHaveBeenCalledWith(['students/a/p.jpg']);
    expect(students.anonymize).toHaveBeenCalledTimes(2);
    expect(out).toMatchObject({
      dryRun: false,
      noticed: 2,
      noticeMessages: 3,
      students: 2,
      photoErrors: 0,
    });
  });

  it('a bucket failure leaves that student for the next run (counts only)', async () => {
    const { service, students } = setup(true);
    const out = await service.run(false);
    expect(students.anonymize).toHaveBeenCalledTimes(1);
    expect(students.anonymize).toHaveBeenCalledWith('b', expect.anything());
    expect(out).toMatchObject({ students: 1, photoErrors: 1 });
  });
});
