// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { resetListState } from '@/test/list-state';
import {
  dateParam,
  enumParam,
  flagParam,
  idParam,
  nextSearch,
  parsePage,
  useClampPage,
  useListHref,
  useListParams,
  useSessionText,
} from './list-params';

const GROUP = '0190a000-0000-7000-8000-0000000000a1';
const SPEC = {
  status: enumParam('estado', ['ALL', 'ACTIVE', 'SUSPENDED'], 'ACTIVE'),
  deleted: flagParam('eliminados'),
  from: dateParam('desde'),
  group: idParam('grupo', 'ALL'),
};

afterEach(() => {
  cleanup();
  resetListState();
});

describe('params (F19)', () => {
  it('parse valid values and fall back on anything else', () => {
    expect(SPEC.status.parse('SUSPENDED')).toBe('SUSPENDED');
    expect(SPEC.status.parse('DROP TABLE')).toBe('ACTIVE');
    expect(SPEC.status.parse(null)).toBe('ACTIVE');
    expect(SPEC.deleted.parse('1')).toBe(true);
    expect(SPEC.deleted.parse('true')).toBe(false);
    expect(SPEC.from.parse('2026-11-17')).toBe('2026-11-17');
    expect(SPEC.from.parse('2026-02-30')).toBe('');
    expect(SPEC.from.parse('17/11/2026')).toBe('');
    expect(SPEC.group.parse(GROUP.toUpperCase())).toBe(GROUP);
    expect(SPEC.group.parse('../../etc')).toBe('ALL');
  });

  it('leave defaults out of the URL', () => {
    expect(SPEC.status.format('ACTIVE')).toBeNull();
    expect(SPEC.status.format('ALL')).toBe('ALL');
    expect(SPEC.deleted.format(false)).toBeNull();
    expect(SPEC.deleted.format(true)).toBe('1');
    expect(SPEC.from.format('')).toBeNull();
    expect(SPEC.from.format('nope')).toBeNull();
    expect(SPEC.group.format('ALL')).toBeNull();
    expect(idParam('local', null).format(null)).toBeNull();
  });

  it('page: positive integers only', () => {
    expect(parsePage('3')).toBe(3);
    expect(parsePage('0')).toBe(1);
    expect(parsePage('-2')).toBe(1);
    expect(parsePage('2.5')).toBe(1);
    expect(parsePage('9999999')).toBe(1);
    expect(parsePage(null)).toBe(1);
  });

  it('nextSearch merges, removes nulls and can keep only some keys', () => {
    expect(nextSearch('?a=1&b=2', { b: null, c: '3' })).toBe('?a=1&c=3');
    expect(nextSearch('?a=1', { a: null })).toBe('');
    expect(nextSearch('?a=1&b=2', { c: '3' }, { only: ['b'] })).toBe('?b=2&c=3');
  });
});

describe('useListParams (F19)', () => {
  it('reads the URL, writes filters without history entries and resets the page', () => {
    window.history.replaceState(null, '', '/admin/alumnos?estado=ALL&pagina=3&otro=x');
    const before = window.history.length;
    const { result } = renderHook(() => useListParams(SPEC));
    expect(result.current.values).toEqual({
      status: 'ALL',
      deleted: false,
      from: '',
      group: 'ALL',
    });
    expect(result.current.page).toBe(3);

    act(() => result.current.set({ deleted: true, group: GROUP }));
    expect(window.location.pathname).toBe('/admin/alumnos');
    expect(window.location.search).toBe(`?estado=ALL&otro=x&eliminados=1&grupo=${GROUP}`);
    expect(result.current.page).toBe(1);
    expect(result.current.values.deleted).toBe(true);

    act(() => result.current.setPage(2));
    expect(window.location.search).toContain('pagina=2');
    act(() => result.current.set({ status: 'ACTIVE' }));
    expect(window.location.search).toBe(`?otro=x&eliminados=1&grupo=${GROUP}`);
    expect(window.history.length).toBe(before);
  });

  it('follows "Atrás"/"Adelante" (popstate)', () => {
    const { result } = renderHook(() => useListParams(SPEC));
    expect(result.current.page).toBe(1);
    act(() => {
      window.history.replaceState(null, '', '/?pagina=4');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(result.current.page).toBe(4);
  });

  it('useClampPage jumps from a page past the end to the last one', () => {
    window.history.replaceState(null, '', '/?pagina=9');
    renderHook(() => {
      const params = useListParams(SPEC);
      useClampPage(params.page, 60, 25, params.setPage);
      return params;
    });
    expect(window.location.search).toBe('?pagina=3');
  });
});

function Box({ name }: { name: string }) {
  const [value, setValue] = useSessionText(name);
  return <input aria-label={name} value={value} onChange={(e) => setValue(e.target.value)} />;
}

describe('useSessionText (F19)', () => {
  it('keeps the search text in this tab only, never in the URL', () => {
    render(<Box name="alumnos" />);
    fireEvent.input(screen.getByLabelText('alumnos'), { target: { value: 'Quispe 71234567' } });
    expect(window.sessionStorage.getItem('alq-q:alumnos')).toBe('Quispe 71234567');
    expect(window.location.href).not.toContain('71234567');
    cleanup();

    render(<Box name="alumnos" />);
    expect((screen.getByLabelText('alumnos') as HTMLInputElement).value).toBe('Quispe 71234567');
    render(<Box name="grupos" />);
    expect((screen.getByLabelText('grupos') as HTMLInputElement).value).toBe('');
  });
});

describe('useListHref (F19)', () => {
  it("the record's back link returns to the page and filters the list was left on", () => {
    window.history.replaceState(null, '', '/admin/alumnos/?estado=ALL&pagina=2');
    const list = renderHook(() => useListParams(SPEC));
    list.unmount();
    window.history.replaceState(null, '', '/admin/alumnos/ficha?id=x');
    const { result } = renderHook(() => useListHref('/admin/alumnos'));
    expect(result.current).toBe('/admin/alumnos?estado=ALL&pagina=2');
  });

  it('a list opened without filters forgets the old ones; a tampered value is ignored', () => {
    window.history.replaceState(null, '', '/admin/grupos?pagina=3');
    renderHook(() => useListParams(SPEC)).unmount();
    window.history.replaceState(null, '', '/admin/grupos');
    renderHook(() => useListParams(SPEC)).unmount();
    expect(renderHook(() => useListHref('/admin/grupos')).result.current).toBe('/admin/grupos');

    window.sessionStorage.setItem('alq-list:/admin/grupos', '//evil.example/x');
    expect(renderHook(() => useListHref('/admin/grupos')).result.current).toBe('/admin/grupos');
  });
});
