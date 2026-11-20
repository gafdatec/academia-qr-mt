// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Modal } from './dialog';

afterEach(cleanup);

describe('Modal on wide screens (F19)', () => {
  it('size xl: lg below 1280 px, wider above; every size at most 85 % high on PC', () => {
    render(
      <Modal
        open
        onOpenChange={() => {}}
        title="Nuevo alumno"
        size="xl"
        footer={<button type="button">Guardar</button>}
      >
        <p>campos</p>
      </Modal>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('data-size')).toBe('xl');
    expect(dialog.className).toContain('max-w-3xl');
    expect(dialog.className).toContain('xl:max-w-6xl');
    expect(dialog.className).toContain('xl:max-h-[85dvh]');
    // the footer is outside the scrolling body, so the buttons stay visible
    const body = screen.getByText('campos').parentElement as HTMLElement;
    expect(body.className).toContain('overflow-y-auto');
    expect(body.contains(screen.getByRole('button', { name: 'Guardar' }))).toBe(false);
  });

  it('other sizes keep their width', () => {
    render(<Modal open onOpenChange={() => {}} title="Confirmar" size="sm" />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('max-w-md');
    expect(dialog.className).not.toContain('xl:max-w-6xl');
  });
});
