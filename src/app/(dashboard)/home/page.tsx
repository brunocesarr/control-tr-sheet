import type { Metadata } from 'next';

import StatsOverview from '@/components/dashboard/StatsOverview';
import DashboardActions from '@/components/dashboard/DashboardActions';
import DuplicatesNotice from '@/components/dashboard/DuplicatesNotice';
import ProducerBanner from '@/components/dashboard/ProducerBanner';
import RecordsView from '@/components/dashboard/RecordsView';
import SelectionBar from '@/components/dashboard/SelectionBar';
import FilterSection from '@/components/FilterSection';
import Navbar from '@/components/Navbar';
import SheetProvider from '@/contexts/useSheetContext';
import QueryProvider from '@/providers/QueryProvider';

export const metadata: Metadata = { title: 'Dashboard' };

/**
 * Server Component. The admin check lives in proxy.ts, which removes the flash
 * of dashboard content non-admins previously saw.
 *
 * Providers wrap the whole page so Navbar's SyncIndicator can read the query
 * state alongside the table.
 */
export default function HomePage() {
  return (
    <QueryProvider>
      <SheetProvider>
        <main className="flex min-h-full flex-col bg-slate-50">
          <Navbar eyebrow="Temporada atual" actions={<DashboardActions />}>
            Controle de ITR&apos;s
          </Navbar>

          {/* Bottom padding on phones clears the floating selection bar. */}
          <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 px-4 pt-4 pb-24 sm:px-6 sm:pt-6 lg:pb-6">
            <StatsOverview />
            <DuplicatesNotice />
            <FilterSection />
            <ProducerBanner />
            <SelectionBar />
            <RecordsView />
          </div>
        </main>
      </SheetProvider>
    </QueryProvider>
  );
}
