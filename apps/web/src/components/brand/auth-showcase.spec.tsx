// @vitest-environment happy-dom
import { BRAND, PRODUCT } from '@alq/shared';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const fromTo = vi.fn();
const to = vi.fn();
const add = vi.fn();
vi.mock('@/lib/onboarding/gsap', async () => {
  const { useLayoutEffect } = await import('react');
  return {
    gsap: {
      matchMedia: () => ({ add, revert: vi.fn() }),
      fromTo,
      to,
      quickTo: vi.fn(() => vi.fn()),
      utils: { toArray: (s: string) => [...document.querySelectorAll(s)] },
    },
    // Runs the callback once, like useGSAP after mounting.
    useGSAP: (fn: () => unknown) => useLayoutEffect(() => void fn(), []),
  };
});

const { AuthShowcase, SHOWCASE_MOTION } = await import('./auth-showcase');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AuthShowcase (F31)', () => {
  it('shows the academy brand and the product, never another club or a sales pitch', () => {
    const { container } = render(<AuthShowcase />);
    const text = container.textContent ?? '';
    expect(text).toContain(BRAND.shortName);
    // The product credit shows on every academy brand, not on the product's own demo brand.
    const credit = screen.queryByText(`Con la tecnología de ${PRODUCT.name}`);
    expect(credit === null).toBe(BRAND.name === PRODUCT.name);
    expect(text).not.toMatch(/alianza/i);
    expect(text).not.toMatch(/S\/|prueba gratis|IGV|precio/i);
  });

  it('renders seven floating cards in parallax layers, photos lazy and decorative', () => {
    const { container } = render(<AuthShowcase />);
    expect(container.querySelectorAll('[data-float]')).toHaveLength(7);
    expect(container.querySelectorAll('[data-depth]')).toHaveLength(7);
    const imgs = [...container.querySelectorAll('img')].filter((i) =>
      i.getAttribute('src')?.startsWith('/login/'),
    );
    expect(imgs).toHaveLength(3);
    for (const img of imgs) {
      expect(img.getAttribute('alt')).toBe('');
      expect(img.getAttribute('loading')).toBe('lazy');
    }
  });

  it('animates only on desktop with motion allowed (matchMedia), nothing outside it', () => {
    render(<AuthShowcase />);
    expect(SHOWCASE_MOTION).toBe('(min-width: 1024px) and (prefers-reduced-motion: no-preference)');
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0]?.[0]).toBe(SHOWCASE_MOTION);
    // The tweens live inside the matchMedia callback: none were created by the render itself.
    expect(fromTo).not.toHaveBeenCalled();
    expect(to).not.toHaveBeenCalled();
  });

  it('starts the entrance and one idle float per card when the query matches', () => {
    const { container } = render(<AuthShowcase />);
    const tween = { pause: vi.fn(), resume: vi.fn() };
    fromTo.mockReturnValue(tween);
    to.mockReturnValue(tween);
    const setup = add.mock.calls[0]?.[1] as () => () => void;
    const cleanupFn = setup();
    expect(fromTo).toHaveBeenCalledTimes(1);
    expect(to).toHaveBeenCalledTimes(container.querySelectorAll('[data-float]').length);
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(tween.pause).toHaveBeenCalled();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    cleanupFn();
  });
});
