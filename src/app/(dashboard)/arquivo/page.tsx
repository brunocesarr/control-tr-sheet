import type { Metadata } from 'next';
import { Suspense } from 'react';

import ArchiveManager from '@/components/archive/ArchiveManager';
import SeasonDeadlineCard from '@/components/archive/SeasonDeadlineCard';
import TrashCard from '@/components/archive/TrashCard';
import Navbar from '@/components/Navbar';
import QueryProvider from '@/providers/QueryProvider';

export const metadata: Metadata = { title: 'Temporadas e cópias' };

/**
 * Admin-only (proxy.ts). The season deadline, closed seasons and daily
 * backups of the sheet, and the trash of deleted records.
 */
export default function ArchivePage() {
  return (
    <QueryProvider>
      <main className="flex min-h-full flex-col bg-slate-50">
        <Navbar eyebrow="Administração">Temporadas e cópias</Navbar>
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 pt-4 pb-10 sm:px-6 sm:pt-6">
          <SeasonDeadlineCard />
          <Suspense>
            <ArchiveManager />
          </Suspense>
          <TrashCard />
        </div>
      </main>
    </QueryProvider>
  );
}
