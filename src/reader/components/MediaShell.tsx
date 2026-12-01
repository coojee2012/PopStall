import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import type { PaperMode } from "../lib/persist";
import { paperStyle } from "../paper";

/** Shared chrome for music / video / document galleries. */
export function MediaShell({
  paper,
  icon,
  placeholder,
  hint,
  query,
  onQuery,
  list,
  stage,
  stageClassName,
  playing,
}: {
  paper: PaperMode;
  icon: ReactNode;
  placeholder: string;
  hint: string;
  query: string;
  onQuery: (value: string) => void;
  list: ReactNode;
  stage: ReactNode;
  stageClassName?: string;
  playing?: boolean;
}) {
  return (
    <div className="relative flex h-full min-h-0 flex-col md:flex-row" style={paperStyle(paper)}>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 transition-opacity duration-700",
          playing ? "opacity-100" : "opacity-70",
        )}
      >
        <div className="absolute -left-24 top-[-20%] h-[55%] w-[70%] rounded-full bg-[radial-gradient(circle_at_center,rgba(180,83,9,0.14),transparent_68%)] blur-2xl" />
        <div className="absolute bottom-[-10%] right-[-15%] h-[45%] w-[55%] rounded-full bg-[radial-gradient(circle_at_center,rgba(22,101,52,0.1),transparent_70%)] blur-2xl" />
      </div>

      <aside className="relative z-10 flex max-h-[42%] min-h-0 w-full flex-col border-b border-current/10 md:max-h-none md:w-[21rem] md:shrink-0 md:border-b-0 md:border-r">
        <div className="space-y-2 border-b border-current/10 px-4 py-3 backdrop-blur-[2px]">
          <label className="flex items-center gap-2 rounded-full border border-current/12 bg-white/40 px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]">
            {icon}
            <input
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:opacity-50"
              onChange={(event) => onQuery(event.target.value)}
              placeholder={placeholder}
              value={query}
            />
          </label>
          <p className="text-[11px] leading-relaxed opacity-65">{hint}</p>
        </div>
        <div className="plaza-scroll min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-2 py-2">
          {list}
        </div>
      </aside>

      <section className={cn("relative z-10 flex min-h-0 flex-1 flex-col", stageClassName)}>
        {stage}
      </section>
    </div>
  );
}

export function MediaRow({
  active,
  title,
  meta,
  index,
  onClick,
}: {
  active: boolean;
  title: string;
  meta: string;
  index: number;
  onClick: () => void;
}) {
  return (
    <li className="bits-stagger" style={{ animationDelay: `${Math.min(index, 18) * 28}ms` }}>
      <button
        aria-current={active ? "true" : undefined}
        className={cn(
          // Avoid bg-current/* — many Android WebViews drop color-mix and paint solid ink,
          // which hides the title on the selected row.
          "focus-ring group min-touch relative flex w-full items-center gap-3 overflow-hidden rounded-2xl px-3 py-2.5 text-left text-[13px] transition",
          active
            ? "bg-ember/15 font-medium text-inherit shadow-[inset_0_0_0_1px_rgba(180,83,9,0.28)]"
            : "hover:bg-black/[0.04]",
        )}
        onClick={onClick}
        type="button"
      >
        <span
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-full text-[10px] tabular-nums tracking-tight",
            active ? "bg-ember/20 text-ember" : "bg-black/[0.06] opacity-60",
          )}
        >
          {String(index + 1).padStart(2, "0")}
        </span>
        <span className="min-w-0 flex-1 truncate opacity-95">{title}</span>
        <span className="shrink-0 text-[10px] opacity-55">{meta}</span>
        {active ? (
          <span aria-hidden className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-ember/80" />
        ) : null}
      </button>
    </li>
  );
}
