import type { Metadata } from 'next';

import Navbar from '@/components/Navbar';
import UsersManager from '@/components/users/UsersManager';
import QueryProvider from '@/providers/QueryProvider';

export const metadata: Metadata = { title: 'Usuários' };

/** Admin-only (proxy.ts). Who may sign in, with which role and password. */
export default function UsersPage() {
  return (
    <QueryProvider>
      <main className="flex min-h-full flex-col bg-slate-50">
        <Navbar eyebrow="Administração">Usuários</Navbar>
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 pt-4 pb-10 sm:px-6 sm:pt-6">
          <UsersManager />
        </div>
      </main>
    </QueryProvider>
  );
}
