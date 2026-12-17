import { describe, expect, it } from 'vitest';
import {
  AcademyBrandSchema,
  academyBrandOf,
  appName,
  appShortName,
  brandSportOf,
  initialsOf,
  shortNameOf,
} from './academy-brand.js';
import { APP_NAME, APP_SHORT_NAME, BRAND } from './brand.js';

const ROW = {
  slug: 'los-andes',
  name: 'Academia Deportiva Los Andes',
  shortName: null,
  initials: null,
  subtitle: null,
  primaryColor: null,
  province: null,
  sport: null,
};

describe('F40 · brand of an academy of a pool', () => {
  it('an academy with only its name already has a complete, valid brand', () => {
    const brand = academyBrandOf(ROW, null);
    expect(brand).toEqual({
      slug: 'los-andes',
      name: 'Academia Deportiva Los Andes',
      shortName: 'Academia Deportiva Los Andes',
      subtitle: '',
      initials: 'AN',
      primaryColor: '#0066fd',
      logo: null,
      defaultProvince: 'Lima',
      sport: 'football',
    });
    expect(AcademyBrandSchema.parse(brand)).toEqual(brand);
  });

  it('its own values win; the logo address changes with the file', () => {
    const brand = academyBrandOf(
      { ...ROW, shortName: 'Andes', initials: 'LA', primaryColor: '#C8102E', sport: 'vóley' },
      'a1b2c3d4',
    );
    expect(brand).toMatchObject({ shortName: 'Andes', initials: 'LA', sport: 'volleyball' });
    expect(brand.logo).toEqual({
      src: '/api/v1/academy/logo?v=a1b2c3d4',
      alt: 'Academia Deportiva Los Andes',
    });
    expect(AcademyBrandSchema.safeParse(brand).success).toBe(true);
  });

  it('a color or a logo that is not one never reaches the page', () => {
    const brand = academyBrandOf(ROW, null);
    for (const bad of [
      { primaryColor: 'red;}</style><script>' },
      { logo: { src: 'https://evil.example/x.png', alt: 'x' } },
    ]) {
      expect(AcademyBrandSchema.safeParse({ ...brand, ...bad }).success).toBe(false);
    }
  });

  it('initials, short name and sport from free text', () => {
    expect(initialsOf('Club Deportivo Sur Norte')).toBe('SN');
    expect(initialsOf('Academia')).toBe('AC');
    expect(initialsOf('Ñandú F.C.')).toBe('ÑF');
    expect(initialsOf('---')).toBe('A');
    expect(shortNameOf('Academia de Fútbol y Vóley San Juan de Lurigancho')).toBe(
      'Academia de Fútbol y Vóley San Juan de',
    );
    expect(shortNameOf('x'.repeat(90))).toHaveLength(40);
    expect(['Básquet', 'basketball', 'Tenis', 'futbol', null].map(brandSportOf)).toEqual([
      'basketball',
      'basketball',
      'tennis',
      'football',
      'football',
    ]);
  });

  it('a dedicated installation keeps its titles', () => {
    expect(appName(BRAND)).toBe(APP_NAME);
    expect(appShortName(BRAND)).toBe(APP_SHORT_NAME);
  });
});
