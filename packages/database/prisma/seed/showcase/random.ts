// B34 · Deterministic randomness for the showcase dataset (same date -> same data).
// mulberry32: tiny, fast and good enough for fictitious demo data (never for security).

export interface Rng {
  /** Float in [0, 1). */
  next(): number;
  /** Integer in [min, max] (both included). */
  int(min: number, max: number): number;
  /** True with probability `p`. */
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
}

export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (p) => next() < p,
    pick: <T>(items: readonly T[]): T => {
      const item = items[Math.floor(next() * items.length)];
      if (item === undefined) throw new Error('showcase: pick from an empty list');
      return item;
    },
  };
}

/** Stable seed from the business date, so a reset on the same day gives the same people. */
export function seedFromDate(isoDate: string): number {
  let h = 2_166_136_261;
  for (const ch of isoDate) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16_777_619);
  }
  return h >>> 0;
}

export const FIRST_NAMES_BOYS = [
  'Santiago',
  'Sebastián',
  'Matías',
  'Nicolás',
  'Joaquín',
  'Adrián',
  'Gabriel',
  'Rodrigo',
  'Lucas',
  'Daniel',
  'Fabricio',
  'Leonardo',
  'Bruno',
  'Emiliano',
  'Alonso',
  'Renzo',
  'Gonzalo',
  'Piero',
  'Iker',
  'Benjamín',
] as const;

export const FIRST_NAMES_GIRLS = [
  'Camila',
  'Luciana',
  'Mariana',
  'Isabella',
  'Ximena',
  'Daniela',
  'Fernanda',
  'Antonella',
  'Valeria',
  'Micaela',
  'Alessandra',
  'Rafaela',
  'Kiara',
  'Zoe',
  'Abril',
] as const;

export const ADULT_NAMES = {
  MOTHER: ['María', 'Patricia', 'Carmen', 'Milagros', 'Roxana', 'Giovanna', 'Karina', 'Elizabeth'],
  FATHER: ['José', 'Luis', 'Miguel', 'César', 'Raúl', 'Javier', 'Ricardo', 'Óscar'],
} as const;

export const SURNAMES = [
  'Mendoza',
  'Flores',
  'García',
  'Rojas',
  'Vargas',
  'Castillo',
  'Chávez',
  'Huamaní',
  'Torres',
  'Salazar',
  'Gutiérrez',
  'Palacios',
  'Cárdenas',
  'Espinoza',
  'Villanueva',
  'Zapata',
  'Medina',
  'Aguilar',
  'Paredes',
  'Peña',
  'Benavides',
  'Arévalo',
  'Ccori',
  'Mamani',
] as const;

/** Lowercase ASCII slug for fictitious emails (`maria.flores12@example.com`). */
export function emailSlug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}
