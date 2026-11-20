import { describe, expect, it } from 'vitest';
import { GUARDIAN_ID, STUDENT_ID } from '@/test/fixtures';
import { guardiansListPath } from './guardians-api';
import { ageOn, formatAge, formatCalendarDate, initials } from './labels';
import { checkPhotoFile, fitWithin, isSafePhotoUrl } from './photo';
import { guardianRecordHref, readRecordId, studentRecordHref } from './record-links';
import { studentsListPath } from './students-api';

describe('labels', () => {
  it('computes whole years on a Lima business date', () => {
    expect(ageOn('2015-03-07', '2026-03-06')).toBe(10);
    expect(ageOn('2015-03-07', '2026-03-07')).toBe(11);
    expect(ageOn('2016-02-29', '2026-02-28')).toBe(9);
    expect(formatAge(1)).toBe('1 año');
    expect(formatAge(11)).toBe('11 años');
  });

  it('formats calendar dates without shifting the day', () => {
    expect(formatCalendarDate('2015-03-07')).toBe('07/03/2015');
    expect(initials({ firstName: 'ángel', lastName: 'Ñahui' })).toBe('ÁÑ');
  });
});

describe('list paths', () => {
  it('builds the B6 list queries (trimmed, capped, flags only when set)', () => {
    expect(
      studentsListPath({ q: '  mateo ', status: 'ACTIVE', includeDeleted: false, page: 2 }),
    ).toBe('/students?page=2&pageSize=25&q=mateo&status=ACTIVE');
    expect(studentsListPath({ q: '', status: 'ALL', includeDeleted: true, page: 1 })).toBe(
      '/students?page=1&pageSize=25&includeDeleted=true',
    );
    expect(guardiansListPath({ q: 'x'.repeat(90), includeDeleted: false, page: 1 })).toBe(
      `/guardians?page=1&pageSize=25&q=${'x'.repeat(80)}`,
    );
  });
});

describe('record links', () => {
  it('opens records by UUID only', () => {
    expect(studentRecordHref(STUDENT_ID)).toBe(`/admin/alumnos/ficha?id=${STUDENT_ID}`);
    expect(guardianRecordHref(GUARDIAN_ID)).toBe(`/admin/apoderados/ficha?id=${GUARDIAN_ID}`);
    expect(readRecordId(new URLSearchParams(`id=${STUDENT_ID.toUpperCase()}`))).toBe(STUDENT_ID);
    for (const bad of ['id=../users', 'id=1', `id=${STUDENT_ID}&id=${GUARDIAN_ID}`, '', 'id=']) {
      expect(readRecordId(new URLSearchParams(bad))).toBeNull();
    }
    expect(readRecordId(null)).toBeNull();
  });
});

describe('photo', () => {
  it('fits inside 640 px keeping the ratio, never upscaling', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 640, height: 480 });
    expect(fitWithin(1080, 1920)).toEqual({ width: 360, height: 640 });
    expect(fitWithin(300, 200)).toEqual({ width: 300, height: 200 });
    expect(fitWithin(0, 10)).toEqual({ width: 0, height: 0 });
  });

  it('accepts only the API image types and refuses huge inputs before decoding', () => {
    expect(checkPhotoFile({ type: 'image/jpeg', size: 3_000_000 })).toBeNull();
    expect(checkPhotoFile({ type: 'image/heic', size: 1000 })).toBe('type');
    expect(checkPhotoFile({ type: 'image/svg+xml', size: 1000 })).toBe('type');
    expect(checkPhotoFile({ type: 'image/png', size: 20_000_000 })).toBe('too-big');
  });

  it('renders only https or same-origin signed URLs', () => {
    const origin = 'http://localhost:3000';
    expect(isSafePhotoUrl('https://abc.supabase.co/storage/v1/object/sign/x?token=t', origin)).toBe(
      true,
    );
    expect(isSafePhotoUrl('http://localhost:3000/api/v1/storage/local/tok', origin)).toBe(true);
    expect(isSafePhotoUrl('/api/v1/storage/local/tok', origin)).toBe(true);
    expect(isSafePhotoUrl('http://evil.test/x.jpg', origin)).toBe(false);
    expect(isSafePhotoUrl('javascript:alert(1)', origin)).toBe(false);
    expect(isSafePhotoUrl('data:image/svg+xml,<svg/>', origin)).toBe(false);
    expect(isSafePhotoUrl('https://user:pw@abc.supabase.co/x', origin)).toBe(false);
  });
});
