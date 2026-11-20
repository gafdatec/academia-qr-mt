// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockViewport } from '@/test/viewport';
import { screenWidthOf, useMediaQuery, useScreenWidth, WIDE_QUERY } from './media-query';
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_STORAGE_KEY,
  parsePageSize,
  readPageSize,
  resetPageSizeMemory,
  setPageSize,
} from './page-size';
import {
  parseSidebarCollapsed,
  readSidebarCollapsed,
  resetSidebarMemory,
  SIDEBAR_STORAGE_KEY,
  setSidebarCollapsed,
  useSidebarCollapsed,
} from './sidebar';

function WidthProbe() {
  return <output data-testid="width">{useScreenWidth()}</output>;
}

function ToggleProbe() {
  const [collapsed, set] = useSidebarCollapsed();
  return (
    <button type="button" onClick={() => set(!collapsed)}>
      {collapsed ? 'plegado' : 'desplegado'}
    </button>
  );
}

function CollapsedProbe() {
  return <output data-testid="s">{String(useSidebarCollapsed()[0])}</output>;
}

function WideProbe() {
  return <output data-testid="wide">{String(useMediaQuery(WIDE_QUERY))}</output>;
}

beforeEach(() => {
  localStorage.clear();
  resetSidebarMemory();
  resetPageSizeMemory();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('screen width', () => {
  it('maps the two breakpoints to narrow / wide / xwide', () => {
    expect(screenWidthOf(false, false)).toBe('narrow');
    expect(screenWidthOf(true, false)).toBe('wide');
    expect(screenWidthOf(true, true)).toBe('xwide');
  });

  it('follows the viewport: phone, 1366 laptop, 1920 monitor and back', () => {
    const viewport = mockViewport(390);
    render(<WidthProbe />);
    expect(screen.getByTestId('width').textContent).toBe('narrow');
    act(() => viewport.resize(1366));
    expect(screen.getByTestId('width').textContent).toBe('wide');
    act(() => viewport.resize(1920));
    expect(screen.getByTestId('width').textContent).toBe('xwide');
    act(() => viewport.resize(1279));
    expect(screen.getByTestId('width').textContent).toBe('narrow');
  });

  it('is narrow without matchMedia and stops listening on unmount', () => {
    vi.stubGlobal('matchMedia', undefined);
    render(<WideProbe />);
    expect(screen.getByTestId('wide').textContent).toBe('false');
    cleanup();
    const viewport = mockViewport(1600);
    const view = render(<WideProbe />);
    expect(screen.getByTestId('wide').textContent).toBe('true');
    view.unmount();
    expect(viewport.listeners.size).toBe(0);
  });
});

describe('sidebar fold', () => {
  it('only "collapsed" folds it; the choice is remembered in this browser', () => {
    expect(parseSidebarCollapsed('collapsed')).toBe(true);
    expect(parseSidebarCollapsed('true')).toBe(false);
    expect(parseSidebarCollapsed(null)).toBe(false);
    setSidebarCollapsed(true);
    expect(localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('collapsed');
    resetSidebarMemory();
    expect(readSidebarCollapsed()).toBe(true);
    setSidebarCollapsed(false);
    expect(localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBeNull();
  });

  it('still works when storage throws (private mode)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readSidebarCollapsed()).toBe(false);
    render(<ToggleProbe />);
    act(() => screen.getByRole('button').click());
    expect(screen.getByRole('button').textContent).toBe('plegado');
  });

  it('follows another tab', () => {
    render(<CollapsedProbe />);
    expect(screen.getByTestId('s').textContent).toBe('false');
    localStorage.setItem(SIDEBAR_STORAGE_KEY, 'collapsed');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: SIDEBAR_STORAGE_KEY }));
    });
    expect(screen.getByTestId('s').textContent).toBe('true');
  });
});

describe('rows per page', () => {
  it('accepts only 25, 50 and 100 (the API caps pageSize at 100)', () => {
    expect(parsePageSize('50')).toBe(50);
    expect(parsePageSize(100)).toBe(100);
    expect(parsePageSize('101')).toBe(DEFAULT_PAGE_SIZE);
    expect(parsePageSize('1e2')).toBe(100);
    expect(parsePageSize('abc')).toBe(DEFAULT_PAGE_SIZE);
    expect(parsePageSize(null)).toBe(DEFAULT_PAGE_SIZE);
  });

  it('remembers a non-default size and ignores tampered storage', () => {
    setPageSize(100);
    expect(localStorage.getItem(PAGE_SIZE_STORAGE_KEY)).toBe('100');
    resetPageSizeMemory();
    expect(readPageSize()).toBe(100);
    setPageSize(DEFAULT_PAGE_SIZE);
    expect(localStorage.getItem(PAGE_SIZE_STORAGE_KEY)).toBeNull();
    localStorage.setItem(PAGE_SIZE_STORAGE_KEY, '5000');
    resetPageSizeMemory();
    expect(readPageSize()).toBe(DEFAULT_PAGE_SIZE);
  });
});
