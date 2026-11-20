import { SiteListQuerySchema, UserListQuerySchema } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { SITE_A_ID } from '@/test/fixtures';
import { sitesListPath } from './sites/sites-api';
import { usersListPath } from './users/users-api';

const query = (path: string) => Object.fromEntries(new URL(path, 'http://x').searchParams);

describe('list query strings match the B5 schemas', () => {
  it('sites: defaults and every filter', () => {
    expect(sitesListPath({ q: '', status: 'ALL', includeDeleted: false, page: 1 })).toBe(
      '/sites?page=1&pageSize=25',
    );
    const path = sitesListPath({
      q: '  borja ',
      status: 'INACTIVE',
      includeDeleted: true,
      page: 3,
    });
    expect(SiteListQuerySchema.parse(query(path))).toMatchObject({
      q: 'borja',
      status: 'INACTIVE',
      includeDeleted: true,
      page: 3,
    });
  });

  it('users: every filter, long queries cut to the API limit', () => {
    const path = usersListPath({
      q: 'x'.repeat(200),
      role: 'SITE_ADMIN',
      status: 'LOCKED',
      siteId: SITE_A_ID,
      includeDeleted: false,
      page: 2,
    });
    const parsed = UserListQuerySchema.parse(query(path));
    expect(parsed.q).toHaveLength(80);
    expect(parsed).toMatchObject({ role: 'SITE_ADMIN', status: 'LOCKED', siteId: SITE_A_ID });
    expect(path).not.toContain('includeDeleted');
  });

  it('encodes search text (no query-string injection)', () => {
    const path = sitesListPath({
      q: 'a&status=ACTIVE',
      status: 'ALL',
      includeDeleted: false,
      page: 1,
    });
    expect(query(path)).toMatchObject({ q: 'a&status=ACTIVE' });
    expect(query(path).status).toBeUndefined();
  });
});
