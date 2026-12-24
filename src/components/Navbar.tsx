import SidebarTrigger from '@/components/sidebar/SidebarTrigger';
import ThemeToggle from '@/components/ui/ThemeToggle';

interface INavbarProps {
  /** Page title. */
  children: React.ReactNode;
  /** Small label above the title — section name. */
  eyebrow?: string;
  actions?: React.ReactNode;
}

/**
 * Page header.
 *
 * Light, not slate-900: the sidebar is already the dark brand surface, and a
 * dark header plus a dark table header made three heavy blocks compete for
 * attention. The workspace now reads as one light surface framed by the rail.
 *
 * Fixed heights (56px on phones, 64px from `sm`) so sticky elements below it
 * (the dashboard toolbar) can offset by a known amount: see HEADER_OFFSET.
 *
 * Server component: only SidebarTrigger and the actions are interactive.
 */
export default function Navbar({ children, eyebrow, actions }: INavbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-surface/90 backdrop-blur-md">
      <div className="flex h-14 items-center gap-2 px-4 sm:h-16 sm:gap-3 sm:px-6">
        <SidebarTrigger />

        <div className="min-w-0 flex-1">
          {eyebrow && (
            <span className="block truncate text-[11px] leading-none font-semibold tracking-[0.12em] text-emerald-700 uppercase">
              {eyebrow}
            </span>
          )}
          <h1 className="truncate text-base font-semibold text-slate-900 sm:text-lg">{children}</h1>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {actions}
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
