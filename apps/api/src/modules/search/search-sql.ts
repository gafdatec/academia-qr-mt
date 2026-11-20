import { Prisma } from '@alq/database';
import { normalizeSearchText, type SearchQuery, searchTokens } from '@alq/shared';
import { chargeOverdueSql } from '../../common/sql/class-days.js';

/**
 * SQL pieces of the smart search (B12, ARQUITECTURA §7.7). Names are compared with the same
 * expression as the B2 trigram indexes (`f_unaccent(lower(first || ' ' || last))`); every
 * user value is a bound parameter. Ranking (higher first), same as the F2 demo:
 * exact document 100 › document prefix 90 › email prefix 85 › phone 80 › every word is a word
 * prefix 70 › every word contained 60 › similar name (pg_trgm `%`, similarity ≥ 0.3) 10–50.
 */
export interface SearchTerms {
  /** Normalized words joined by a space (for similarity). */
  text: string;
  tokens: string[];
  /** Document-like term (letters/digits/hyphen, ≥ 4 chars) or null. */
  document: string | null;
  /** Only digits, ≥ 4 (phone search) or null. */
  phone: string | null;
  /** Lowercased email prefix when `q` contains `@`, LIKE-escaped, or null. */
  emailPrefix: string | null;
}

/** Escapes LIKE wildcards (default escape character is the backslash). */
export function likeEscape(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function searchTerms(q: SearchQuery['q']): SearchTerms {
  const raw = q.trim();
  const tokens = searchTokens(raw);
  const compact = raw.replace(/\s+/g, '');
  return {
    text: tokens.join(' '),
    tokens,
    document: /^[A-Za-z0-9-]{4,20}$/.test(compact) ? compact : null,
    phone: /^\+?[\d\s-]{4,20}$/.test(raw) ? raw.replace(/\D/g, '') || null : null,
    emailPrefix: raw.includes('@') ? likeEscape(raw.toLowerCase()) : null,
  };
}

/** `f_unaccent(lower(first || ' ' || last))` of a table alias (trusted, from code). */
export function nameExpr(alias: 'g' | 's'): Prisma.Sql {
  return Prisma.raw(`public.f_unaccent(lower(${alias}.first_name || ' ' || ${alias}.last_name))`);
}

const FALSE = Prisma.sql`FALSE`;

/** Conditions and rank of one table (students or guardians). */
export function matchSql(alias: 'g' | 's', t: SearchTerms) {
  const name = nameExpr(alias);
  const doc = Prisma.raw(`${alias}.document_number`);
  const words = t.tokens.map((w) => normalizeSearchText(w));
  const all = (build: (w: string) => Prisma.Sql) =>
    words.length ? Prisma.join(words.map(build), ' AND ') : FALSE;
  const wordPrefix = all((w) => Prisma.sql`(${name} LIKE ${`${w}%`} OR ${name} LIKE ${`% ${w}%`})`);
  const contains = all((w) => Prisma.sql`${name} LIKE ${`%${w}%`}`);
  const docExact = t.document ? Prisma.sql`${doc} = ${t.document}` : FALSE;
  const docPrefix = t.document ? Prisma.sql`${doc} LIKE ${`${likeEscape(t.document)}%`}` : FALSE;
  const email =
    alias === 'g' && t.emailPrefix ? Prisma.sql`g.email LIKE ${`${t.emailPrefix}%`}` : FALSE;
  const phone = alias === 'g' && t.phone ? Prisma.sql`g.phone LIKE ${`%${t.phone}%`}` : FALSE;
  const qtext = Prisma.sql`public.f_unaccent(lower(${t.text}))`;
  const similar = Prisma.sql`${name} OPERATOR(extensions.%) ${qtext}`;
  const sim = Prisma.sql`extensions.similarity(${name}, ${qtext})`;
  const rank = Prisma.sql`CASE
      WHEN ${docExact} THEN 100
      WHEN ${docPrefix} THEN 90
      WHEN ${email} THEN 85
      WHEN ${phone} THEN 80
      WHEN ${wordPrefix} THEN 70
      WHEN ${contains} THEN 60
      ELSE 10 + floor(${sim} * 40)::int
    END`;
  const where = Prisma.sql`(${docExact} OR ${docPrefix} OR ${email} OR ${phone} OR ${contains} OR ${similar})`;
  return { where, rank, sim };
}

/**
 * The student `studentId` has an overdue charge (grace days of the charge's site). The outer
 * query must not use the aliases `c` / `cs`.
 */
export function overdueSql(studentId: Prisma.Sql, today: string): Prisma.Sql {
  return Prisma.sql`EXISTS (
    SELECT 1 FROM charges c JOIN sites cs ON cs.id = c.site_id
    WHERE c.student_id = ${studentId} AND ${chargeOverdueSql(today)})`;
}
