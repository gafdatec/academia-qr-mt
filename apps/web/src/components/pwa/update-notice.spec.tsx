// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = () => void;

/** Minimal stand-in for `@serwist/window` Serwist: events, update() and messageSkipWaiting(). */
class FakeSerwist {
  listeners = new Map<string, Set<Listener>>();
  update = vi.fn(() => Promise.resolve());
  messageSkipWaiting = vi.fn();
  addEventListener(type: string, fn: Listener) {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(fn);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, fn: Listener) {
    this.listeners.get(type)?.delete(fn);
  }
  emit(type: string) {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }
}

let serwist: FakeSerwist | null = null;
vi.mock('@serwist/turbopack/react', () => ({ useSerwist: () => ({ serwist }) }));
const { UpdateNotice, UPDATE_CHECK_INTERVAL_MS } = await import('./update-notice');

const reload = vi.fn();

beforeEach(() => {
  serwist = new FakeSerwist();
  vi.stubGlobal('location', { ...window.location, reload });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  reload.mockReset();
});

describe('UpdateNotice (F13)', () => {
  it('shows nothing until a new version is waiting', () => {
    render(<UpdateNotice />);
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.queryByText(/versión nueva/)).toBeNull();
  });

  it('never renders without a service worker (development, unsupported browser)', () => {
    serwist = null;
    render(<UpdateNotice />);
    expect(screen.queryByText(/versión nueva/)).toBeNull();
  });

  it('"Actualizar" activates the waiting worker and reloads only once it controls the page', () => {
    render(<UpdateNotice />);
    act(() => serwist?.emit('waiting'));
    expect(screen.getByRole('region', { name: 'Hay una versión nueva del sistema' })).toBeTruthy();
    expect(screen.getByText(/registros guardados sin conexión se conservan/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    expect(serwist?.messageSkipWaiting).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Actualizando/ })).toHaveProperty('disabled', true);

    act(() => serwist?.emit('controlling'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('"Más tarde" hides it without touching the worker (no automatic reload, ever)', () => {
    render(<UpdateNotice />);
    act(() => serwist?.emit('waiting'));
    fireEvent.click(screen.getByRole('button', { name: 'Más tarde' }));
    expect(screen.queryByText(/versión nueva/)).toBeNull();
    expect(serwist?.messageSkipWaiting).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('checks for a new version every hour and when the app comes back to the screen', () => {
    vi.useFakeTimers();
    render(<UpdateNotice />);
    expect(serwist?.update).not.toHaveBeenCalled();
    vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS);
    expect(serwist?.update).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(serwist?.update).toHaveBeenCalledTimes(2);
  });

  it('stops listening when unmounted', () => {
    const { unmount } = render(<UpdateNotice />);
    unmount();
    expect(serwist?.listeners.get('waiting')?.size ?? 0).toBe(0);
  });
});
