// @vitest-environment happy-dom
import { BRAND, BRAND_SPORTS } from '@alq/shared';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { sportSequence, sportShift } from '@/lib/loading/sport-order';
import {
  CardGridSkeleton,
  DashboardSkeleton,
  ListSkeleton,
  PageSkeleton,
  QrSkeleton,
  RecordSkeleton,
} from './skeletons';
import { SportLoader } from './sport-loader';

afterEach(cleanup);

describe('skeletons (F38, M1)', () => {
  const cases = [
    ['ListSkeleton', ListSkeleton],
    ['CardGridSkeleton', CardGridSkeleton],
    ['DashboardSkeleton', DashboardSkeleton],
    ['RecordSkeleton', RecordSkeleton],
    ['QrSkeleton', QrSkeleton],
  ] as const;

  it.each(cases)('%s: one busy status named by the loading message, blocks hidden', (_n, Comp) => {
    render(<Comp label="Cargando alumnos" />);
    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(status.textContent).toBe('Cargando alumnos');
    expect(status.className).toContain('alq-loading-in');
    expect(status.querySelector('[aria-hidden="true"] .alq-skeleton')).not.toBeNull();
  });

  it('ListSkeleton draws the asked number of rows', () => {
    const { container } = render(<ListSkeleton label="Cargando" rows={3} />);
    expect(container.querySelectorAll('li')).toHaveLength(3);
  });

  it('PageSkeleton (loading.tsx) keeps a single status region', () => {
    render(<PageSkeleton label="Cargando la pantalla" />);
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });
});

describe('SportLoader (F38, M2)', () => {
  it('is a status with a visible message and decorative drawings', () => {
    render(<SportLoader label="Cargando tu sesión" />);
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Cargando tu sesión');
    for (const svg of status.querySelectorAll('svg')) {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('starts with the academy main sport and draws every ball once', () => {
    render(<SportLoader label="Cargando" />);
    const balls = [...screen.getByTestId('sport-loader').querySelectorAll('svg')].map((svg) =>
      svg.getAttribute('data-sport'),
    );
    expect(balls[0]).toBe(BRAND.sport);
    expect([...balls].sort()).toEqual([...BRAND_SPORTS].sort());
  });
});

describe('sport order', () => {
  it.each(BRAND_SPORTS)('%s first, the rest in their usual order', (main) => {
    const order = sportSequence(main);
    expect(order[0]).toBe(main);
    expect(order).toHaveLength(BRAND_SPORTS.length);
    expect(new Set(order).size).toBe(BRAND_SPORTS.length);
  });

  it('shifts: the first ball is visible at time 0, each next one a slot later', () => {
    expect([0, 1, 2, 3].map((i) => sportShift(i, 4))).toEqual([0, 3, 2, 1]);
  });
});
