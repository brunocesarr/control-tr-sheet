'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useCallback, useContext, useRef } from 'react';
import { MdClose, MdSearch } from 'react-icons/md';

import { springSnappy } from '@/configs/motion';
import { SheetContext, SheetSearchContext } from '@/contexts/useSheetContext';
import { pluralise } from '@/helpers/utils';
import { useKeyboardShortcut } from '@/hooks/useKeyboardShortcut';

/**
 * Search toolbar.
 *
 * Slimmed down in the redesign. The status filter now lives in the summary
 * tiles, page size in the pagination footer, and refresh / export / season
 * reset in the page header, so this card no longer took a whole phone screen.
 *
 * Sticky under the header below `lg`, where the list is long and the page
 * itself scrolls: search stays one thumb away. On desktop the table scrolls
 * inside its own container, so the toolbar can stay in the flow.
 */
export default function FilterSection() {
  const { resetFilter, hasActiveFilter, response, totalRows, isFiltering } =
    useContext(SheetContext);

  // The raw keyword updates at keystroke speed; only this input reads it.
  const { keyword, setKeyword } = useContext(SheetSearchContext);

  const searchRef = useRef<HTMLInputElement>(null);

  const focusSearch = useCallback((event: KeyboardEvent) => {
    event.preventDefault();
    searchRef.current?.focus();
  }, []);

  const clearOnEscape = useCallback(() => {
    if (hasActiveFilter) resetFilter();
    searchRef.current?.blur();
  }, [hasActiveFilter, resetFilter]);

  useKeyboardShortcut('/', focusSearch);
  useKeyboardShortcut('Escape', clearOnEscape, { allowInInput: true });

  const count = (
    <>
      <span className="font-semibold text-slate-900">
        {response.length.toLocaleString('pt-BR')}
      </span>{' '}
      {pluralise(response.length, 'registro', 'registros')}
      {hasActiveFilter && <> de {totalRows.toLocaleString('pt-BR')}</>}
    </>
  );

  return (
    // top-14 / sm:top-16 = Navbar height, so the toolbar docks right under it.
    <section
      aria-label="Busca"
      className="sticky top-14 z-20 -mx-4 bg-slate-50/90 px-4 py-2 backdrop-blur-md sm:top-16 sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
      <div className="flex items-center gap-2 sm:gap-3">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Buscar registros</span>
          <MdSearch
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-lg text-slate-400"
          />
          <input
            ref={searchRef}
            type="search"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="Buscar nome, CPF/CNPJ, CIB, imóvel…"
            enterKeyHint="search"
            className="h-11 w-full rounded-xl border border-slate-200 bg-surface pr-12 pl-10 text-sm text-slate-900 shadow-card transition outline-none placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 [&::-webkit-search-cancel-button]:hidden"
          />

          {keyword ? (
            <button
              type="button"
              onClick={() => {
                setKeyword('');
                searchRef.current?.focus();
              }}
              aria-label="Limpar busca"
              className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 focus-ring transition-colors hover:bg-slate-100 hover:text-slate-700">
              <MdClose aria-hidden />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 sm:block">
              /
            </kbd>
          )}
        </label>

        {/* Result count (from `sm`; phones show it under the field). */}
        <p
          aria-live="polite"
          className={`hidden shrink-0 text-xs text-slate-500 tabular-nums transition-opacity sm:block ${
            isFiltering ? 'opacity-50' : ''
          }`}>
          {count}
        </p>

        {/* Resets search AND status, whichever is active. */}
        <AnimatePresence initial={false}>
          {hasActiveFilter && (
            <m.button
              key="clear-filter"
              type="button"
              onClick={resetFilter}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={springSnappy}
              className="h-11 shrink-0 rounded-xl px-3 text-sm font-medium text-emerald-700 focus-ring transition-colors hover:bg-emerald-50">
              Limpar
            </m.button>
          )}
        </AnimatePresence>
      </div>

      <p aria-hidden className="mt-1.5 px-1 text-xs text-slate-500 tabular-nums sm:hidden">
        {count}
      </p>
    </section>
  );
}
