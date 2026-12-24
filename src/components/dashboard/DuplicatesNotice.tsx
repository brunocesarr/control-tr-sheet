'use client';

import { useContext } from 'react';
import { MdContentCopy } from 'react-icons/md';

import { SheetContext } from '@/contexts/useSheetContext';

/**
 * One line under the summary when the sheet has duplicated records, with a
 * shortcut to the review (?status=duplicados). Hidden when there are none and
 * while the review itself is open.
 */
export default function DuplicatesNotice() {
  const { duplicateGroups, filter, setStatusFilter, isLoading } = useContext(SheetContext);
  if (isLoading || duplicateGroups.length === 0 || filter.status === 'duplicates') return null;

  const count = duplicateGroups.length;
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
      <MdContentCopy aria-hidden className="shrink-0 text-base" />
      <p className="min-w-0 flex-1 leading-snug">
        <span className="font-semibold tabular-nums">{count}</span>{' '}
        {count === 1 ? 'registro aparece' : 'registros aparecem'} mais de uma vez na planilha.
      </p>
      <button
        type="button"
        onClick={() => setStatusFilter('duplicates')}
        className="inline-flex h-9 shrink-0 items-center rounded-xl bg-surface px-3 text-sm font-semibold text-amber-900 shadow-card focus-ring transition-colors hover:bg-amber-100">
        Revisar
      </button>
    </div>
  );
}
