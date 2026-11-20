import { z } from 'zod';

/**
 * Smart search of students and guardians (B12, ARQUITECTURA §7.7): `GET /search` with the
 * active site (`x-site-id`). Staff only (`search.read`). Accent- and case-insensitive, tolerant
 * to small typos (pg_trgm + unaccent on the server).
 */
export const SEARCH_KINDS = ['all', 'students', 'guardians'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];
export const SEARCH_STATUSES = ['active', 'all'] as const;
export type SearchStatus = (typeof SEARCH_STATUSES)[number];

export const SEARCH_MIN_CHARS = 2;
export const SEARCH_MAX_CHARS = 80;
export const SEARCH_LIMIT = 20;
/** Words of a query that are used (a pasted paragraph stays cheap). */
export const SEARCH_MAX_TOKENS = 6;

/** Lowercase without diacritics ("Pérez" → "perez", "Ñahui" → "nahui"). */
export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();
}

/** Words of a query (letters/digits only), at most {@link SEARCH_MAX_TOKENS}. */
export function searchTokens(query: string): string[] {
  return normalizeSearchText(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, SEARCH_MAX_TOKENS);
}

export const SearchQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(SEARCH_MIN_CHARS)
    .max(SEARCH_MAX_CHARS)
    .refine((q) => searchTokens(q).length > 0, { message: 'must contain letters or digits' }),
  kind: z.enum(SEARCH_KINDS).default('all'),
  status: z.enum(SEARCH_STATUSES).default('active'),
  limit: z.coerce.number().int().min(1).max(SEARCH_LIMIT).default(SEARCH_LIMIT),
});
export type SearchQuery = z.output<typeof SearchQuerySchema>;

/** What the web sends (the limit is the server default). */
export interface SearchParams {
  q: string;
  kind: SearchKind;
  status: SearchStatus;
}

export interface SearchHit {
  kind: 'student' | 'guardian';
  id: string;
  fullName: string;
  /** DNI / document as stored (staff may see it). */
  document: string;
  /** Student: group(s) · site. Guardian: "Apoderado de" + children's first names. */
  detail: string;
  active: boolean;
  /** Student with overdue charges, or guardian of one (alert only, never blocks). */
  overdue: boolean;
}

export interface SearchResponse {
  items: SearchHit[];
  /** Matches before the limit. */
  total: number;
}
