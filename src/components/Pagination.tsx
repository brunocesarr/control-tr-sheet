'use client';

import { useMemo } from 'react';
import { MdChevronLeft, MdChevronRight } from 'react-icons/md';

interface PaginationProps {
  page: number;
  pageSize: number;
  totalPages: number;
  totalItems: number;
  changePage: (page: number) => void;
}

const ELLIPSIS = '…' as const;
type PageToken = number | typeof ELLIPSIS;

/** Derives the visible page window instead of tracking min/max in state. */
function buildPageTokens(page: number, totalPages: number, window = 1): PageToken[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);

  const tokens: PageToken[] = [1];
  const start = Math.max(2, page - window);
  const end = Math.min(totalPages - 1, page + window);

  if (start > 2) tokens.push(ELLIPSIS);
  for (let current = start; current <= end; current += 1) tokens.push(current);
  if (end < totalPages - 1) tokens.push(ELLIPSIS);

  tokens.push(totalPages);
  return tokens;
}

export default function Pagination({
  page,
  pageSize,
  totalPages,
  totalItems,
  changePage,
}: PaginationProps) {
  const tokens = useMemo(() => buildPageTokens(page, totalPages), [page, totalPages]);

  const firstItem = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastItem = Math.min(page * pageSize, totalItems);

  /** Shared by prev/next: 40px targets on touch screens, 32px from `sm`. */
  const arrowClass =
    'grid size-10 place-items-center rounded-lg text-slate-600 focus-ring transition-colors hover:bg-slate-100 disabled:pointer-events-none disabled:opacity-40 sm:size-8';

  return (
    <nav
      aria-label="Paginação"
      className="flex flex-col items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-3 sm:flex-row">
      <p className="text-xs text-slate-600 tabular-nums">
        Mostrando <span className="font-medium text-slate-900">{firstItem}</span>–
        <span className="font-medium text-slate-900">{lastItem}</span> de{' '}
        <span className="font-medium text-slate-900">{totalItems}</span>
      </p>

      <div className="flex w-full items-center justify-between gap-1 sm:w-auto sm:justify-end">
        <button
          type="button"
          onClick={() => changePage(page - 1)}
          disabled={page <= 1}
          aria-label="Página anterior"
          className={arrowClass}>
          <MdChevronLeft aria-hidden className="text-lg" />
        </button>

        {/* Phones: up to 7 page buttons plus arrows needed ~330px and overflowed
            320–360px screens. A compact counter replaces them below `sm`. */}
        <span className="text-sm text-slate-600 tabular-nums sm:hidden" aria-live="polite">
          Página <span className="font-semibold text-slate-900">{page}</span> de {totalPages}
        </span>

        <div className="hidden items-center gap-1 sm:flex">
          {tokens.map((token, index) =>
            token === ELLIPSIS ? (
              <span key={`ellipsis-${index}`} aria-hidden className="px-1.5 text-slate-400">
                {ELLIPSIS}
              </span>
            ) : (
              <button
                key={token}
                type="button"
                onClick={() => changePage(token)}
                aria-label={`Página ${token}`}
                aria-current={token === page ? 'page' : undefined}
                className={`h-8 min-w-8 rounded-lg px-2 text-sm tabular-nums focus-ring transition-colors ${
                  token === page
                    ? 'bg-slate-900 font-medium text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}>
                {token}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          onClick={() => changePage(page + 1)}
          disabled={page >= totalPages}
          aria-label="Próxima página"
          className={arrowClass}>
          <MdChevronRight aria-hidden className="text-lg" />
        </button>
      </div>
    </nav>
  );
}
