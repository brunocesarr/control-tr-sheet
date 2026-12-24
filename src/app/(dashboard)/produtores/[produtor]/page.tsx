import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import SheetRevisionWatcher from '@/components/dashboard/SheetRevisionWatcher';
import Navbar from '@/components/Navbar';
import ProducerDetail from '@/components/producers/ProducerDetail';
import { PRODUCER_SLUG_PATTERN } from '@/helpers/producer-slug';
import QueryProvider from '@/providers/QueryProvider';

export const metadata: Metadata = { title: 'Produtor' };

/**
 * One producer: every property, its status and history. Admins and
 * operators (proxy.ts). The address carries a hash of the document
 * (helpers/producer-slug.ts), never the CPF/CNPJ itself.
 */
export default async function ProducerPage({ params }: { params: Promise<{ produtor: string }> }) {
  const { produtor } = await params;
  if (!PRODUCER_SLUG_PATTERN.test(produtor)) notFound();

  return (
    <QueryProvider>
      <SheetRevisionWatcher />
      <main className="flex min-h-full flex-col bg-slate-50">
        <Navbar eyebrow="Registros">Produtor</Navbar>
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 pt-4 pb-10 sm:px-6 sm:pt-6">
          <ProducerDetail slug={produtor} />
        </div>
      </main>
    </QueryProvider>
  );
}
