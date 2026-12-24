'use client';

import Link from 'next/link';
import { useContext, useMemo } from 'react';
import { MdErrorOutline, MdEvent, MdWarningAmber } from 'react-icons/md';

import { AuthContext } from '@/contexts/useAuthContext';
import { SheetContext } from '@/contexts/useSheetContext';
import { computeDeadlineStatus, formatIsoDate, type DeadlineLevel } from '@/helpers/delivery-pace';
import { useSeasonDeadline } from '@/hooks/useSeasonDeadline';

const PILL: Record<DeadlineLevel, string> = {
  calm: 'bg-slate-100 text-slate-700',
  soon: 'bg-amber-50 text-amber-800',
  urgent: 'bg-red-50 text-red-700',
  overdue: 'bg-red-50 text-red-700',
  done: 'bg-emerald-50 text-emerald-700',
};

function daysLabel(days: number): string {
  if (days === 0) return 'vence hoje';
  if (days === 1) return 'falta 1 dia';
  if (days > 0) return `faltam ${days} dias`;
  return days === -1 ? 'venceu há 1 dia' : `venceu há ${-days} dias`;
}

/**
 * Countdown to the season deadline (set on /arquivo, or
 * NEXT_PUBLIC_SEASON_DEADLINE), with an alert line once it is close, passed,
 * or out of reach at the current pace. Renders nothing when no deadline is
 * configured.
 */
export default function DeadlineNotice() {
  const { stats, deliveryPace, isLoading } = useContext(SheetContext);
  const { isAdmin } = useContext(AuthContext);
  const deadline = useSeasonDeadline();

  const status = useMemo(
    () => (deadline ? computeDeadlineStatus(deadline, stats.pending, deliveryPace) : null),
    [deadline, stats.pending, deliveryPace]
  );
  if (!status || isLoading) return null;

  const pending = stats.pending.toLocaleString('pt-BR');
  let alert: { text: string; tone: 'amber' | 'red' } | null = null;
  if (status.level === 'overdue') {
    alert = { text: `O prazo passou com ${pending} pendentes.`, tone: 'red' };
  } else if (status.level === 'urgent' || (status.level === 'soon' && status.behindPace)) {
    const needed = status.neededPerWeek?.toLocaleString('pt-BR');
    alert = {
      text: status.behindPace
        ? `No ritmo atual não fecha a tempo: são ${needed} entregas por semana para zerar os ${pending} pendentes.`
        : `Reta final: ${pending} pendentes, cerca de ${needed} por semana.`,
      tone: status.level === 'urgent' ? 'red' : 'amber',
    };
  }

  const Icon = alert?.tone === 'red' ? MdErrorOutline : MdWarningAmber;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <p
          className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${PILL[status.level]}`}>
          <MdEvent aria-hidden className="text-sm" />
          <span>
            Prazo {formatIsoDate(status.deadline)} ·{' '}
            {status.level === 'done' ? 'tudo entregue' : daysLabel(status.daysLeft)}
          </span>
        </p>
        {isAdmin && (
          <Link
            href="/arquivo#prazo"
            className="rounded text-xs font-medium text-slate-500 underline-offset-2 focus-ring hover:text-slate-800 hover:underline">
            Alterar prazo
          </Link>
        )}
      </div>
      {alert && (
        <p
          role="status"
          className={`flex items-start gap-2 rounded-xl px-3 py-2 text-xs leading-snug ${
            alert.tone === 'red'
              ? 'border border-red-200 bg-red-50 text-red-800'
              : 'border border-amber-200 bg-amber-50 text-amber-900'
          }`}>
          <Icon aria-hidden className="mt-px shrink-0 text-base" />
          {alert.text}
        </p>
      )}
    </div>
  );
}
