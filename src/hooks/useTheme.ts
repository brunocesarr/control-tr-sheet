'use client';

import { useCallback, useSyncExternalStore } from 'react';

import {
  readPreference,
  resolveTheme,
  savePreference,
  subscribeToTheme,
  systemPrefersDark,
  type ResolvedTheme,
  type ThemePreference,
} from '@/helpers/theme';

/**
 * The theme preference and what it resolves to. The server snapshot is
 * 'system' / 'light'; the real values arrive on hydration, and the inline
 * script has already painted the right theme, so nothing flashes.
 */
export function useTheme(): {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
} {
  const preference = useSyncExternalStore<ThemePreference>(
    subscribeToTheme,
    readPreference,
    () => 'system'
  );
  const systemDark = useSyncExternalStore(subscribeToTheme, systemPrefersDark, () => false);
  const setPreference = useCallback((next: ThemePreference) => savePreference(next), []);
  return { preference, resolved: resolveTheme(preference, systemDark), setPreference };
}
