import {
  MdDeleteOutline,
  MdDoneAll,
  MdEdit,
  MdHistory,
  MdNotes,
  MdPlaylistAdd,
  MdRestartAlt,
  MdToggleOn,
} from 'react-icons/md';

import type { HistoryAction, HistoryEntry } from '@/interfaces/history';

/** Shared by the history page and the dashboard's "Atividade recente". */
export const ACTION_STYLE: Record<HistoryAction, { icon: typeof MdHistory; className: string }> = {
  Status: { icon: MdToggleOn, className: 'bg-emerald-50 text-emerald-700' },
  'Status em lote': { icon: MdDoneAll, className: 'bg-emerald-50 text-emerald-700' },
  'Zerar temporada': { icon: MdRestartAlt, className: 'bg-red-50 text-red-700' },
  Observação: { icon: MdNotes, className: 'bg-sky-50 text-sky-700' },
  Inclusão: { icon: MdPlaylistAdd, className: 'bg-violet-50 text-violet-700' },
  Exclusão: { icon: MdDeleteOutline, className: 'bg-red-50 text-red-700' },
  Edição: { icon: MdEdit, className: 'bg-amber-50 text-amber-700' },
};

/** Entries are stored as Brasília wall-clock time ('YYYY-MM-DD HH:mm:ss'). */
export function toTimestamp(at: string): number {
  const parsed = Date.parse(`${at.replace(' ', 'T')}-03:00`);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** One readable sentence per change: who did what to whom. */
export function describeHistoryEntry(entry: HistoryEntry) {
  switch (entry.action) {
    case 'Zerar temporada':
      return (
        <>
          zerou a temporada <span className="text-slate-500">({entry.name})</span>
        </>
      );
    case 'Inclusão':
      return (
        <>
          incluiu <strong className="font-semibold text-slate-900">{entry.name || '—'}</strong>{' '}
          <span className="text-slate-500">({entry.after.toLowerCase()})</span>
        </>
      );
    case 'Edição':
      return (
        <>
          corrigiu <strong className="font-semibold text-slate-900">{entry.name || '—'}</strong>{' '}
          <span className="text-slate-500">
            ({entry.before} → {entry.after})
          </span>
        </>
      );
    case 'Exclusão':
      return (
        <>
          excluiu <strong className="font-semibold text-slate-900">{entry.name || '—'}</strong>
          {entry.before && (
            <span className="text-slate-500"> (estava {entry.before.toLowerCase()})</span>
          )}
        </>
      );
    case 'Observação':
      return (
        <>
          {entry.after ? 'editou a observação de' : 'removeu a observação de'}{' '}
          <strong className="font-semibold text-slate-900">{entry.name || '—'}</strong>
        </>
      );
    default:
      return (
        <>
          marcou <strong className="font-semibold text-slate-900">{entry.name || '—'}</strong> como{' '}
          <span
            className={`font-semibold ${
              entry.after === entry.before
                ? 'text-slate-700'
                : /^N[ÃA]O /i.test(entry.after)
                  ? 'text-amber-700'
                  : 'text-emerald-700'
            }`}>
            {entry.after.toLowerCase()}
          </span>
          {entry.action === 'Status em lote' && <span className="text-slate-500"> (em lote)</span>}
        </>
      );
  }
}
