import { Check, ChevronLeft, ChevronRight, Download, Minus, Plus } from "lucide-react";
import { useEffect, useRef } from "react";

import { Button } from "../../components/ui/button";
import { t } from "../i18n";
import { cn } from "../../lib/utils";
import { itemLabel } from "../lib/catalog";
import type { PaperMode } from "../lib/persist";
import { paperStyle } from "../paper";
import { useReader } from "../store";
import { NovelArticle } from "./NovelReader";

const PAPER_MODES: readonly PaperMode[] = ["day", "green", "night"];

const SWATCHES: Record<PaperMode, { color: string; label: string }> = {
  day: { color: "#faf8f5", label: "日间" },
  green: { color: "#e9efe6", label: "浅绿" },
  night: { color: "#17140f", label: "夜间" },
};

export function ReaderDetail() {
  const paper = useReader((state) => state.paper);
  const openItem = useReader((state) => state.openItem);
  const pages = useReader((state) => state.pages);
  const pageIndex = useReader((state) => state.pageIndex);
  const downloadBusy = useReader((state) => state.downloadBusy);
  const resizeFont = useReader((state) => state.resizeFont);
  const setPaper = useReader((state) => state.setPaper);
  const turnPage = useReader((state) => state.turnPage);
  const download = useReader((state) => state.download);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [pageIndex, openItem?.path]);

  const busy = openItem ? downloadBusy[openItem.path] === true : false;
  const chapter = openItem ? itemLabel(openItem, 40) : t("选一个章节。");
  const paged = pages.length > 1;

  return (
    <div className="flex h-full min-h-0 flex-col" style={paperStyle(paper)}>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <p className="min-w-0 flex-1 truncate text-xs opacity-70" title={openItem?.title}>
          {chapter}
        </p>
        {paged ? (
          <div className="flex items-center gap-1">
            <button
              aria-label={t("上一页")}
              className="focus-ring rounded-full border border-current/15 p-2 disabled:opacity-40"
              disabled={pageIndex === 0}
              onClick={() => turnPage(-1)}
              type="button"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="min-w-[5.5rem] text-center text-xs tabular-nums opacity-80">
              {t("第 {n} / {m} 页", { n: pageIndex + 1, m: pages.length })}
            </span>
            <button
              aria-label={t("下一页")}
              className="focus-ring rounded-full border border-current/15 p-2 disabled:opacity-40"
              disabled={pageIndex === pages.length - 1}
              onClick={() => turnPage(1)}
              type="button"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        ) : null}
        <button
          aria-label={t("缩小字号")}
          className="focus-ring rounded-full border border-current/15 p-2"
          onClick={() => resizeFont(-1)}
          type="button"
        >
          <Minus className="size-4" />
        </button>
        <button
          aria-label={t("放大字号")}
          className="focus-ring rounded-full border border-current/15 p-2"
          onClick={() => resizeFont(1)}
          type="button"
        >
          <Plus className="size-4" />
        </button>
        {PAPER_MODES.map((mode) => (
          <button
            aria-label={SWATCHES[mode].label}
            aria-pressed={paper === mode}
            className={cn(
              "focus-ring size-7 rounded-full border-2 p-0",
              paper === mode ? "border-current" : "border-transparent",
            )}
            key={mode}
            onClick={() => setPaper(mode)}
            style={{ backgroundColor: SWATCHES[mode].color }}
            type="button"
          >
            {paper === mode ? <Check className="mx-auto size-3" /> : null}
          </button>
        ))}
        <Button
          disabled={!openItem || busy}
          onClick={() => {
            if (openItem) download(openItem);
          }}
          size="sm"
          variant="quiet"
        >
          <Download className="size-4" />
          {busy ? t("请再点一次") : t("下载")}
        </Button>
      </div>
      <div
        className="plaza-scroll min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-6 py-5"
        ref={scroller}
      >
        <NovelArticle />
      </div>
    </div>
  );
}
