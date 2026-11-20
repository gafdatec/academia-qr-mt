'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  applyThemePreference,
  readThemePreference,
  setThemePreference,
  type ThemePreference,
  watchTheme,
} from './theme';

/** Server render and first hydration pass: the inline script already set the real theme. */
const serverPreference = (): ThemePreference => 'system';

/** The stored preference (re-renders when it changes here, in another tab or in the system). */
export function useThemePreference(): [ThemePreference, (value: ThemePreference) => void] {
  const preference = useSyncExternalStore(watchTheme, readThemePreference, serverPreference);
  const set = useCallback((value: ThemePreference) => setThemePreference(value), []);
  return [preference, set];
}

/** Mounted once (providers): applies the theme and follows system changes on every screen. */
export function ThemeSync(): null {
  useEffect(() => {
    applyThemePreference(readThemePreference());
    return watchTheme(() => undefined);
  }, []);
  return null;
}
