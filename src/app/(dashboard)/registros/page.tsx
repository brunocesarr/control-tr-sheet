import type { Metadata } from 'next';

import DashboardActions from '@/components/dashboard/DashboardActions';
import DuplicatesNotice from '@/components/dashboard/DuplicatesNotice';
import KpiCards from '@/components/dashboard/KpiCards';
import ProducerBanner from '@/components/dashboard/ProducerBanner';
import RecordsView from '@/components/dashboard/RecordsView';
import SelectionBar from '@/components/dashboard/SelectionBar';
import SheetRevisionWatcher from '@/components/dashboard/SheetRevisionWatcher';
import FilterSection from '@/components/FilterSection';
import Navbar from '@/components/Navbar';
import SheetProvider from '@/contexts/useSheetContext';
import QueryProvider from '@/providers/QueryProvider';

export const metadata: Metadata = { title: 'Registros' };

/**
 * The working list: search, status filter, the table and bulk actions.
 * Admin-only (proxy.ts). The filter lives in the URL (/registros?status=…).
 */
export default function RecordsPage() {
  return (
    <QueryProvider>
      <SheetProvider>
        <SheetRevisionWatcher />
        <main className="flex min-h-full flex-col bg-slate-50">
          <Navbar eyebrow="Temporada atual" actions={<DashboardActions />}>
            Registros
          </Navbar>

          {/* Bottom padding on phones clears the floating selection bar. */}
          <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 px-4 pt-4 pb-24 sm:px-6 sm:pt-6 lg:pb-6">
            <KpiCards mode="filter" />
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
