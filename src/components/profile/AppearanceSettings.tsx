'use client';

import * as m from 'motion/react-m';
import type { IconType } from 'react-icons';
import { MdCheckCircle, MdDarkMode, MdDesktopWindows, MdLightMode } from 'react-icons/md';

import type { ThemePreference } from '@/helpers/theme';
import { springPanel } from '@/helpers/motion';
import { useHydrated } from '@/hooks/useHydrated';
import { useTheme } from '@/hooks/useTheme';

const OPTIONS: {
  key: ThemePreference;
  label: string;
  hint: string;
  icon: IconType;
  /** Miniature of the app in that theme: page, sidebar, card. */
  preview: { page: string; rail: string; card: string; line: string };
}[] = [
  {
    key: 'system',
    label: 'Sistema',
    hint: 'Segue o claro ou escuro do aparelho',
    icon: MdDesktopWindows,
    preview: {
      page: 'bg-[linear-gradient(135deg,#f8fafc_50%,#0f1420_50%)]',
      rail: 'bg-[#0f172a]',
      card: 'bg-[linear-gradient(135deg,#ffffff_50%,#1a2130_50%)]',
      line: 'bg-[linear-gradient(90deg,#cbd5e1_50%,#334155_50%)]',
    },
  },
  {
    key: 'light',
    label: 'Claro',
    hint: 'Fundo branco',
    icon: MdLightMode,
    preview: { page: 'bg-[#f8fafc]', rail: 'bg-[#0f172a]', card: 'bg-white', line: 'bg-[#cbd5e1]' },
  },
  {
    key: 'dark',
    label: 'Escuro',
    hint: 'Menos brilho à noite',
    icon: MdDarkMode,
    preview: {
      page: 'bg-[#0f1420]',
      rail: 'bg-[#0b1020]',
      card: 'bg-[#1a2130]',
      line: 'bg-[#334155]',
    },
  },
];

/**
 * The three-way theme choice. The header button only flips light/dark; this
 * is where "follow the system" (the default) can be picked back.
 */
export default function AppearanceSettings() {
  const hydrated = useHydrated();
  const { preference, setPreference } = useTheme();
  const current = hydrated ? preference : 'system';

  return (
    <div role="radiogroup" aria-label="Tema" className="grid gap-3 sm:grid-cols-3">
      {OPTIONS.map((option) => {
        const checked = current === option.key;
        const Icon = option.icon;
        return (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => setPreference(option.key)}
            className={`relative flex flex-col gap-3 rounded-xl border p-3 text-left focus-ring transition-colors ${
              checked
                ? 'border-transparent bg-emerald-50/60'
                : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
            }`}>
            {checked && (
              <m.span
                layoutId="theme-choice"
                transition={springPanel}
                className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-emerald-500 ring-inset"
              />
            )}
            {/* theme-static: the miniature keeps its own colours in any theme. */}
            <span
              aria-hidden
              className={`theme-static flex h-16 overflow-hidden rounded-lg ring-1 ring-black/10 ${option.preview.page}`}>
              <span className={`w-5 shrink-0 ${option.preview.rail}`} />
              <span className="flex flex-1 flex-col gap-1.5 p-2">
                <span className={`h-1.5 w-1/2 rounded-full ${option.preview.line}`} />
                <span className={`flex-1 rounded-md ${option.preview.card}`} />
              </span>
            </span>
            <span className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-sm font-medium text-slate-900">
                  <Icon aria-hidden className="text-base text-slate-500" />
                  {option.label}
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">{option.hint}</span>
              </span>
              {checked && (
                <MdCheckCircle aria-hidden className="shrink-0 text-lg text-emerald-600" />
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
