import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

/**
 * Global viewport shell: one scroll owner, no stacked chrome leaks.
 * Phones keep primary navigation at the bottom; desktop keeps the sidebar.
 */
export function AppShell({
  header,
  sidebar,
  mobileNav,
  children,
  overlay,
  banner,
}: {
  header: ReactNode;
  sidebar?: ReactNode;
  mobileNav?: ReactNode;
  children: ReactNode;
  overlay?: ReactNode;
  banner?: ReactNode;
}) {
  return (
    <div className="safe-inline flex h-full min-h-0 w-full flex-col overflow-hidden bg-paper text-ink">
      <header className="relative z-10 shrink-0 border-b border-line bg-card/90 backdrop-blur-md">
        <div className="safe-top">{header}</div>
      </header>
      {banner ? <div className="shrink-0">{banner}</div> : null}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {sidebar ? (
          <aside className="plaza-scroll hidden min-h-0 shrink-0 overflow-y-auto border-r border-line bg-sidebar sm:block sm:w-[15.5rem] xl:w-[17.5rem] 2xl:w-72">
            {sidebar}
          </aside>
        ) : null}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</div>
      </div>
      {mobileNav ? (
        <nav className="shrink-0 border-t border-line bg-card/95 sm:hidden" aria-label="主导航">
          <div className="safe-bottom">{mobileNav}</div>
        </nav>
      ) : null}
      {overlay}
    </div>
  );
}

/** Desk swap without nesting scroll parents. */
export function DeskPane({
  active,
  children,
  className,
}: {
  active: boolean;
  children: ReactNode;
  className?: string;
}) {
  if (!active) {
    return null;
  }
  return <div className={cn("flex h-full min-h-0 min-w-0 flex-col overflow-hidden", className)}>{children}</div>;
}
