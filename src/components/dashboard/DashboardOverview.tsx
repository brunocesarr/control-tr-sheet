'use client';

import Link from 'next/link';
import { useContext } from 'react';
import { MdArrowForward } from 'react-icons/md';

import DeliveriesChart from '@/components/dashboard/DeliveriesChart';
import KpiCards from '@/components/dashboard/KpiCards';
import PendingProducers from '@/components/dashboard/PendingProducers';
import RecentActivity from '@/components/dashboard/RecentActivity';
import SeasonProgressCard from '@/components/dashboard/SeasonProgressCard';
import Skeleton from '@/components/Skeleton';
import { SheetContext } from '@/contexts/useSheetContext';

/**
 * The overview page: headline numbers (each one opens the list filtered),
 * then the charts. The list itself lives at /registros.
 */
export default function DashboardOverview() {
  const { isLoading } = useContext(SheetContext);

  return (
    <div className="flex flex-col gap-4">
      <KpiCards mode="link" />

      {isLoading ? (
        <div className="grid gap-4 lg:grid-cols-3" aria-hidden>
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-72 rounded-2xl lg:col-span-2" />
        </div>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <SeasonProgressCard />
            <DeliveriesChart />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <PendingProducers />
            <RecentActivity />
          </div>
        </>
      )}

      <Link
        href="/registros"
        className="inline-flex items-center justify-center gap-2 self-center rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm focus-ring transition-colors hover:bg-emerald-500 sm:self-end">
        Abrir registros
        <MdArrowForward aria-hidden />
      </Link>
    </div>
  );
}
