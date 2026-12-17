// @vitest-environment happy-dom
import { APP_VERSION } from '@alq/shared';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ProductCredit } from './product-credit';

afterEach(cleanup);

describe('ProductCredit', () => {
  it('names the product, links its site and shows the version', () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    render(<ProductCredit />);
    const text = screen.getByTestId('product-credit').textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('Un producto de Acadexy.app');
    expect(text).toContain(`Versión ${APP_VERSION}`);
    const link = screen.getByRole('link', { name: /Acadexy\.app/ });
    expect(link.getAttribute('href')).toBe('https://acadexy.app');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });
});
