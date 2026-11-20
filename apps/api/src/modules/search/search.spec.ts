import { Prisma } from '@alq/database';
import { describe, expect, it } from 'vitest';
import type { AccessContext } from '../../common/auth/access-context.js';
import { scopeKey, scopeSql } from '../../common/auth/scope-sql.js';
import { likeEscape, searchTerms } from './search-sql.js';

const ctx = (over: Partial<AccessContext>): AccessContext => ({
  userId: 'u',
  role: 'SITE_ADMIN',
  sessionId: 's',
  allSites: false,
  siteIds: [],
  activeSiteId: null,
  guardianId: null,
  studentId: null,
  mustChangePassword: false,
  ...over,
});

describe('search terms', () => {
  it('normalizes words and detects documents, phones and emails', () => {
    expect(searchTerms('José  Cárdenas')).toMatchObject({
      text: 'jose cardenas',
      tokens: ['jose', 'cardenas'],
      document: null,
      phone: null,
      emailPrefix: null,
    });
    expect(searchTerms('71234567')).toMatchObject({ document: '71234567', phone: '71234567' });
    expect(searchTerms('987 654')).toMatchObject({ document: '987654', phone: '987654' });
    expect(searchTerms('Rosa_P%@Mail')).toMatchObject({ emailPrefix: 'rosa\\_p\\%@mail' });
    expect(searchTerms('ab1').document).toBeNull();
  });

  it('escapes LIKE wildcards', () => {
    expect(likeEscape('50%_off\\')).toBe('50\\%\\_off\\\\');
  });
});

describe('raw SQL scope', () => {
  const col = Prisma.raw('s.site_id');

  it('active site, all sites, assigned sites', () => {
    const one = scopeSql(ctx({ activeSiteId: 'a' }), col);
    expect(one.sql).toBe('s.site_id = ?::uuid');
    expect(one.values).toEqual(['a']);
    expect(scopeSql(ctx({ role: 'GENERAL_ADMIN', allSites: true }), col).sql).toBe('TRUE');
    const many = scopeSql(ctx({ siteIds: ['b', 'a'] }), col);
    expect(many.sql).toBe('s.site_id = ANY(?::uuid[])');
    expect(many.values).toEqual([['b', 'a']]);
  });

  it('cache keys never hold the raw site list; families are rejected', () => {
    expect(scopeKey(ctx({ activeSiteId: 'a' }))).toBe('a');
    expect(scopeKey(ctx({ role: 'SYSTEM_ADMIN', allSites: true }))).toBe('all');
    const k1 = scopeKey(ctx({ siteIds: ['b', 'a'] }));
    expect(k1).toMatch(/^in:[0-9a-f]{16}$/);
    expect(scopeKey(ctx({ siteIds: ['a', 'b'] }))).toBe(k1);
    expect(() => scopeSql(ctx({ role: 'GUARDIAN', guardianId: 'g' }), col)).toThrow();
  });
});
