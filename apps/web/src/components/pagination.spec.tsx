// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Pagination } from './pagination';

afterEach(cleanup);

describe('Pagination', () => {
  it('without a size selector it hides when everything fits (as before F18)', () => {
    const { container } = render(
      <Pagination page={1} pageSize={25} total={25} onPageChange={vi.fn()} />,
    );
    expect(container.textContent).toBe('');
    cleanup();
    render(<Pagination page={1} pageSize={25} total={26} onPageChange={vi.fn()} />);
    expect(screen.getByText('Página 1 de 2')).toBeTruthy();
    expect(screen.queryByLabelText(/Mostrar/)).toBeNull();
  });

  it('shows the range and the rows per page; a change reports the new size', () => {
    const onPage = vi.fn();
    const onSize = vi.fn();
    render(
      <Pagination
        page={3}
        pageSize={25}
        total={120}
        onPageChange={onPage}
        onPageSizeChange={onSize}
      />,
    );
    expect(screen.getByText('51–75 de 120')).toBeTruthy();
    expect(screen.getByText('Página 3 de 5')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Mostrar/), { target: { value: '100' } });
    expect(onSize).toHaveBeenCalledWith(100);
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(onPage).toHaveBeenCalledWith(4);
  });

  it('keeps the selector (to go back to 25) when a bigger size fits everything', () => {
    render(
      <Pagination
        page={1}
        pageSize={100}
        total={40}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
      />,
    );
    expect(screen.getByText('1–40 de 40')).toBeTruthy();
    expect(screen.queryByText(/Página/)).toBeNull();
    expect((screen.getByLabelText(/Mostrar/) as HTMLSelectElement).value).toBe('100');
  });

  it('a short list (≤ 25) needs no pagination at all', () => {
    const { container } = render(
      <Pagination
        page={1}
        pageSize={25}
        total={12}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
      />,
    );
    expect(container.textContent).toBe('');
  });
});
