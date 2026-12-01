import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect } from "react";

import { t } from "../i18n";
import { isTypingTarget } from "../lib/download";
import { paperStyle } from "../paper";
import { useReader } from "../store";

export function NovelPager() {
  const pages = useReader((state) => state.pages);
  const pageIndex = useReader((state) => state.pageIndex);
  const paper = useReader((state) => state.paper);
  const tocOpen = useReader((state) => state.tocOpen);
  const settingsOpen = useReader((state) => state.settingsOpen);
  const turnPage = useReader((state) => state.turnPage);

  useEffect(() => {
    if (pages.length < 2 || tocOpen || settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event)) return;
      // Desktop toolbar buttons own their own clicks; still allow arrows while focused there.
      if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
        if (event.key === " " && event.target instanceof HTMLButtonElement) return;
        event.preventDefault();
        turnPage(1);
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        turnPage(-1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pages.length, tocOpen, settingsOpen, turnPage]);

  if (pages.length < 2) {
    return null;
  }

  return (
    <nav
      aria-label={t("第 {n} / {m} 页", { n: pageIndex + 1, m: pages.length })}
      className="fixed inset-x-0 z-30 flex items-center justify-between gap-2 px-3 md:hidden"
      style={{ ...paperStyle(paper), bottom: "calc(env(safe-area-inset-bottom, 0px) + 3.75rem)" }}
    >
      <button
        aria-label={t("上一页")}
        className="focus-ring min-touch flex items-center gap-1 rounded-full border border-current/15 px-3 py-2 text-xs disabled:opacity-40"
        disabled={pageIndex === 0}
        onClick={() => turnPage(-1)}
        type="button"
      >
        <ChevronLeft className="size-4" />
        {t("上一页")}
      </button>
      <span className="text-xs tabular-nums opacity-80">
        {t("第 {n} / {m} 页", { n: pageIndex + 1, m: pages.length })}
      </span>
      <button
        aria-label={t("下一页")}
        className="focus-ring min-touch flex items-center gap-1 rounded-full border border-current/15 px-3 py-2 text-xs disabled:opacity-40"
        disabled={pageIndex === pages.length - 1}
        onClick={() => turnPage(1)}
        type="button"
      >
        {t("下一页")}
        <ChevronRight className="size-4" />
      </button>
    </nav>
  );
}
