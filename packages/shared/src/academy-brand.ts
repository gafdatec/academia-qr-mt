import { z } from 'zod';
import { BRAND_SPORTS, type Brand, type BrandSport } from './brand.js';
import { PRODUCT } from './product.js';

/**
 * F40 · identity of an academy of a pool, read from its row of `academies` (there is no branch nor
 * build per academy). A dedicated installation keeps using `BRAND` (brand.ts). Public data: the
 * login page shows it before anybody signs in.
 */

/** Same-origin address of the logo (the API redirects to the private bucket). */
export const ACADEMY_LOGO_PATH = '/api/v1/academy/logo';

export const AcademyBrandSchema = z.object({
  slug: z.string().min(3).max(40),
  name: z.string().min(1).max(160),
  shortName: z.string().min(1).max(40),
  subtitle: z.string().max(60),
  initials: z.string().min(1).max(3),
  /** It ends up inside a <style>: nothing but a hex color may pass. */
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  logo: z
    .object({
      src: z.string().regex(/^\/api\/v1\/academy\/logo\?v=[a-f0-9]{8}$/),
      alt: z.string().min(1).max(160),
    })
    .nullable(),
  defaultProvince: z.string().min(1).max(80),
  sport: z.enum(BRAND_SPORTS),
});
/** `GET /academy/brand`. */
export type AcademyBrandDto = z.infer<typeof AcademyBrandSchema>;

/** What the screens need of a brand (both modes). */
export type UiBrand = Pick<
  Brand,
  | 'name'
  | 'shortName'
  | 'subtitle'
  | 'initials'
  | 'primaryColor'
  | 'logo'
  | 'defaultProvince'
  | 'sport'
>;

/** Color of an academy without its own: the one of the product. */
export const DEFAULT_ACADEMY_COLOR = '#0066fd';

/** Columns of `academies` the brand is made of. */
export interface AcademyBrandRow {
  slug: string;
  name: string;
  shortName: string | null;
  initials: string | null;
  subtitle: string | null;
  primaryColor: string | null;
  province: string | null;
  sport: string | null;
}

/** Words that say nothing about which academy it is. */
const GENERIC = new Set(
  'academia academias escuela club deportiva deportivo deportes de del la las el los y e fc'.split(
    ' ',
  ),
);

const words = (text: string) => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** "Academia Los Andes" → "AN"; "Club Deportivo Sur Norte" → "SN". */
export function initialsOf(name: string): string {
  const all = words(name);
  const own = all.filter((w) => !GENERIC.has(w.toLowerCase()));
  const pick = own.length > 0 ? own : all;
  const letters =
    pick.length >= 2 ? `${pick[0]?.charAt(0)}${pick[1]?.charAt(0)}` : (pick[0] ?? '').slice(0, 2);
  return letters.toUpperCase() || 'A';
}

/** The name up to 40 characters, cut between words. */
export function shortNameOf(name: string): string {
  const clean = name.trim();
  if (clean.length <= 40) return clean;
  const cut = clean.slice(0, 40);
  const space = cut.lastIndexOf(' ');
  return (space >= 12 ? cut.slice(0, space) : cut).trim();
}

const SPORT_WORDS: readonly (readonly [RegExp, BrandSport])[] = [
  [/v[oó]le|volley/i, 'volleyball'],
  [/b[aá]s(quet|ket)/i, 'basketball'],
  [/t[eé]nis|tennis/i, 'tennis'],
];

export function brandSportOf(sport: string | null): BrandSport {
  return SPORT_WORDS.find(([re]) => re.test(sport ?? ''))?.[1] ?? 'football';
}

/** `logoVersion`: 8 hex characters that change with the file (null = no logo). */
export function academyBrandOf(row: AcademyBrandRow, logoVersion: string | null): AcademyBrandDto {
  return {
    slug: row.slug,
    name: row.name,
    shortName: row.shortName ?? shortNameOf(row.name),
    subtitle: row.subtitle ?? '',
    initials: row.initials ?? initialsOf(row.name),
    primaryColor: row.primaryColor ?? DEFAULT_ACADEMY_COLOR,
    logo: logoVersion ? { src: `${ACADEMY_LOGO_PATH}?v=${logoVersion}`, alt: row.name } : null,
    defaultProvince: row.province ?? 'Lima',
    sport: brandSportOf(row.sport),
  };
}

/** Brand of the pages that belong to no academy (unknown subdomain, API down). */
export const PRODUCT_BRAND: UiBrand = {
  name: PRODUCT.name,
  shortName: PRODUCT.name,
  subtitle: '',
  initials: 'AX',
  primaryColor: DEFAULT_ACADEMY_COLOR,
  logo: null,
  defaultProvince: 'Lima',
  sport: 'football',
};

/** Product name shown in titles and in the installed app. */
export const appName = (brand: Pick<UiBrand, 'shortName'>) => `${brand.shortName} · Asistencia`;
/** Short name of the installed app (home screen label). */
export const appShortName = (brand: Pick<UiBrand, 'initials'>) => `Asistencia ${brand.initials}`;
