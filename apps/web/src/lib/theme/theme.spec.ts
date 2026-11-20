// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseThemePreference,
  readThemePreference,
  resolveTheme,
  setThemePreference,
  THEME_CHANGE_EVENT,
  THEME_SCRIPT,
  THEME_STORAGE_KEY,
  watchTheme,
} from './theme';

type Listener = () => void;

function mockSystem(dark: boolean) {
  const listeners = new Set<Listener>();
  const media = {
    matches: dark,
    addEventListener: (_: string, fn: Listener) => listeners.add(fn),
    removeEventListener: (_: string, fn: Listener) => listeners.delete(fn),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => media),
  );
  return {
    set(value: boolean) {
      media.matches = value;
      for (const fn of listeners) fn();
    },
    listeners,
  };
}

function runScript() {
  // the constant inline script under test, run as the browser would (global scope)
  new Function(THEME_SCRIPT)();
}

const theme = () => document.documentElement.dataset.theme;

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('theme preference', () => {
  it('only light and dark are stored values; anything else follows the system', () => {
    expect(parseThemePreference('dark')).toBe('dark');
    expect(parseThemePreference('light')).toBe('light');
    expect(parseThemePreference('DARK')).toBe('system');
    expect(parseThemePreference(null)).toBe('system');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('blocked storage falls back to the system', () => {
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError');
      },
    };
    vi.spyOn(window, 'localStorage', 'get').mockReturnValue(blocked as unknown as Storage);
    expect(readThemePreference()).toBe('system');
  });

  it('setThemePreference stores, applies and notifies; "system" removes the key', () => {
    mockSystem(true);
    const onChange = vi.fn();
    window.addEventListener(THEME_CHANGE_EVENT, onChange);
    setThemePreference('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(theme()).toBe('light');
    setThemePreference('system');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(theme()).toBe('dark');
    expect(onChange).toHaveBeenCalledTimes(2);
    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
  });

  it('watchTheme follows the system only while the preference is "system"', () => {
    const system = mockSystem(false);
    const stop = watchTheme(() => undefined);
    system.set(true);
    expect(theme()).toBe('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    system.set(true);
    expect(theme()).toBe('light');
    stop();
    expect(system.listeners.size).toBe(0);
  });
});

describe('THEME_SCRIPT (before the first paint)', () => {
  it('uses the stored preference, else the system', () => {
    mockSystem(true);
    runScript();
    expect(theme()).toBe('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    runScript();
    expect(theme()).toBe('light');
  });

  it('ignores unexpected stored values', () => {
    mockSystem(false);
    localStorage.setItem(THEME_STORAGE_KEY, '"><script>');
    runScript();
    expect(theme()).toBe('light');
  });

  it('prints in the light theme and restores the theme afterwards', () => {
    mockSystem(false);
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    runScript();
    window.dispatchEvent(new Event('beforeprint'));
    expect(theme()).toBe('light');
    window.dispatchEvent(new Event('afterprint'));
    expect(theme()).toBe('dark');
  });

  it('is a self-contained constant with no template holes left', () => {
    expect(THEME_SCRIPT).not.toMatch(/\$\{/);
    expect(THEME_SCRIPT.startsWith('(function(){')).toBe(true);
  });
});
