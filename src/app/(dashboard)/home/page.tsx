import type { Metadata } from 'next';

import DashboardOverview from '@/components/dashboard/DashboardOverview';
import SeasonComparisonCard from '@/components/dashboard/SeasonComparisonCard';
import SheetRevisionWatcher from '@/components/dashboard/SheetRevisionWatcher';
import SyncIndicator from '@/components/dashboard/SyncIndicator';
import Navbar from '@/components/Navbar';
import SheetProvider from '@/contexts/useSheetContext';
import QueryProvider from '@/providers/QueryProvider';

export const metadata: Metadata = { title: 'Visão geral' };

/**
 * The season at a glance: headline numbers, progress, deliveries over time,
 * who to call first, the latest changes and (admins) the comparison with the
 * last closed season. The list itself is /registros; every number here links
 * into it, already filtered.
 *
 * Admins and operators (proxy.ts).
 */
export default function HomePage() {
  return (
    <QueryProvider>
      <SheetProvider>
        <SheetRevisionWatcher />
        <main className="flex min-h-full flex-col bg-slate-50">
          <Navbar eyebrow="Temporada atual" actions={<SyncIndicator />}>
            Visão geral
          </Navbar>
          <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 px-4 pt-4 pb-8 sm:px-6 sm:pt-6">
            <DashboardOverview />
            <SeasonComparisonCard />
          </div>
        </main>
      </SheetProvider>
    </QueryProvider>
  );
}
