/**
 * Light / dark theme (F12). The preference lives in this browser only (`localStorage`, not
 * personal data, never sent to the API): `light`, `dark` or nothing = follow the system.
 * The theme in use is the `data-theme` attribute of <html>, set before the first paint by
 * `THEME_SCRIPT` (no flash) and kept in sync by `ThemeSync` and `setThemePreference`.
 */

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'alq-theme';
export const THEME_CHANGE_EVENT = 'alq-theme-change';
const DARK_QUERY = '(prefers-color-scheme: dark)';

export const THEME_OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'Según el dispositivo' },
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
];

export function parseThemePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean): ResolvedTheme {
  if (preference === 'system') return systemDark ? 'dark' : 'light';
  return preference;
}

/** Storage can throw (private mode, blocked cookies): the theme then follows the system. */
export function readThemePreference(): ThemePreference {
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

export function systemPrefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

export function applyTheme(theme: ResolvedTheme): void {
  document.documentElement.dataset.theme = theme;
}

export function applyThemePreference(preference: ThemePreference): ResolvedTheme {
  const theme = resolveTheme(preference, systemPrefersDark());
  applyTheme(theme);
  return theme;
}

export function setThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // not persisted (storage blocked): still applied to this page
  }
  applyThemePreference(preference);
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: preference }));
}

/** Keeps the page in sync with the system theme, other tabs and printing. Returns cleanup. */
export function watchTheme(onChange: () => void): () => void {
  const media = typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
  const refresh = () => {
    applyThemePreference(readThemePreference());
    onChange();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) refresh();
  };
  media?.addEventListener('change', refresh);
  window.addEventListener('storage', onStorage);
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  return () => {
    media?.removeEventListener('change', refresh);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
  };
}

/**
 * Inline script of the root layout: runs before the first paint (no flash of the wrong
 * theme) and prints in the light theme (receipts are paper: `beforeprint` / `afterprint`).
 * A constant with no data from the request or the user.
 */
export const THEME_SCRIPT = `(function(){var k=${JSON.stringify(THEME_STORAGE_KEY)},d=document.documentElement;function p(){try{var v=localStorage.getItem(k);return v==="light"||v==="dark"?v:null}catch(e){return null}}function a(){var v=p();d.dataset.theme=v||(window.matchMedia&&window.matchMedia(${JSON.stringify(DARK_QUERY)}).matches?"dark":"light")}a();window.addEventListener("beforeprint",function(){d.dataset.theme="light"});window.addEventListener("afterprint",a)})();`;
