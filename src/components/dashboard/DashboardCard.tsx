import type { ReactNode } from 'react';

interface DashboardCardProps {
  title: string;
  /** id of the heading; the section is labelled by it. */
  titleId: string;
  subtitle?: ReactNode;
  /** Controls on the right of the title (tabs, a link). */
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** The shell every overview panel shares: a titled, labelled section. */
export default function DashboardCard({
  title,
  titleId,
  subtitle,
  action,
  className = '',
  children,
}: DashboardCardProps) {
  return (
    <section
      aria-labelledby={titleId}
      className={`flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-surface p-4 shadow-card sm:p-5 ${className}`}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 id={titleId} className="text-sm font-semibold text-slate-900">
            {title}
          </h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
