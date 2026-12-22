import type { Metadata } from 'next';

import HistoryList from '@/components/history/HistoryList';
import Navbar from '@/components/Navbar';
import QueryProvider from '@/providers/QueryProvider';

export const metadata: Metadata = { title: 'Histórico' };

/** Admin-only (proxy.ts). Who changed what, newest first. */
export default function HistoryPage() {
  return (
    <QueryProvider>
      <main className="flex min-h-full flex-col bg-slate-50">
        <Navbar eyebrow="Auditoria">Histórico de alterações</Navbar>
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 pt-4 pb-10 sm:px-6 sm:pt-6">
          <HistoryList />
        </div>
      </main>
    </QueryProvider>
  );
}
