import MotionRoot from '@/components/motion/MotionRoot';
import SessionExpiryListener from '@/components/SessionExpiryListener';
import Sidebar from '@/components/Sidebar';
import SidebarProvider from '@/components/sidebar/SidebarProvider';

/** Still a Server Component — every client boundary is declared by a child. */
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  // MotionRoot lives here, not in the root layout: the auth pages have no
  // animations, so they should not download the motion runtime.
  return (
    <MotionRoot>
      <SidebarProvider>
        {/* First focusable element: keyboard users jump past the sidebar. */}
        <a
          href="#conteudo"
          className="sr-only z-[60] rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">
          Pular para o conteúdo
        </a>
        <div className="flex min-h-dvh bg-slate-50">
          <SessionExpiryListener />
          <Sidebar />
          <div id="conteudo" tabIndex={-1} className="flex min-w-0 grow flex-col outline-none">
            {children}
          </div>
        </div>
      </SidebarProvider>
    </MotionRoot>
  );
}
