'use client';

import { MdDarkMode, MdLightMode } from 'react-icons/md';

import { useHydrated } from '@/hooks/useHydrated';
import { useTheme } from '@/hooks/useTheme';

/**
 * One-click switch between light and dark. The three-way choice (including
 * "follow the system") lives in Perfil → Aparência.
 */
export default function ThemeToggle() {
  const hydrated = useHydrated();
  const { resolved, setPreference } = useTheme();
  const isDark = hydrated && resolved === 'dark';

  return (
    <button
      type="button"
      onClick={() => setPreference(isDark ? 'light' : 'dark')}
      aria-label={isDark ? 'Usar tema claro' : 'Usar tema escuro'}
      title={isDark ? 'Tema claro' : 'Tema escuro'}
      className="grid size-9 shrink-0 place-items-center rounded-xl border border-slate-200 bg-surface text-slate-600 focus-ring transition-colors hover:bg-slate-50 hover:text-slate-900">
      {isDark ? (
        <MdLightMode aria-hidden className="text-lg" />
      ) : (
        <MdDarkMode aria-hidden className="text-lg" />
      )}
    </button>
  );
}
