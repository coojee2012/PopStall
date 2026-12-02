import { Check, Search, X } from "lucide-react";
import { useEffect } from "react";

import { itemLabel, formatSize } from "../lib/catalog";
import { t } from "../i18n";
import { cn } from "../../lib/utils";
import { paperStyle } from "../paper";
import { useReader } from "../store";

export function TocDrawer() {
  const tocOpen = useReader((state) => state.tocOpen);
  const paper = useReader((state) => state.paper);
  const query = useReader((state) => state.query);
  const shown = useReader((state) => state.shown);
  const catalog = useReader((state) => state.catalog);
  const openItem = useReader((state) => state.openItem);
  const catalogError = useReader((state) => state.catalogError);
  const setTocOpen = useReader((state) => state.setTocOpen);
  const setQuery = useReader((state) => state.setQuery);
  const openChapter = useReader((state) => state.openChapter);

  useEffect(() => {
    if (!tocOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTocOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tocOpen, setTocOpen]);

  if (!tocOpen) {
    return null;
  }

  return (
    <div
      aria-label={t("章节目录")}
      aria-modal="true"
      className="fixed inset-0 z-50 md:hidden"
      role="dialog"
    >
      <button
        aria-label={t("关闭")}
        className="absolute inset-0 bg-black/35"
        onClick={() => setTocOpen(false)}
        type="button"
      />
      <aside
        className="absolute inset-y-0 left-0 flex w-[min(86vw,22rem)] flex-col border-r shadow-2xl"
        style={paperStyle(paper)}
      >
        <header className="safe-top flex items-center justify-between gap-2 border-b px-3 py-2">
          <h2 className="text-[13px] font-medium">{t("章节目录")}</h2>
          <button
            aria-label={t("关闭")}
            className="focus-ring min-touch rounded-full p-2"
            onClick={() => setTocOpen(false)}
            type="button"
          >
            <X className="size-5" />
          </button>
        </header>
        <div className="px-3 py-2">
          <label className="flex items-center gap-2 rounded-full border border-current/15 px-3 py-2">
            <Search className="size-4 shrink-0 opacity-70" />
            <input
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("找章节")}
              value={query}
            />
          </label>
        </div>
        <div className="plaza-scroll min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-2 pb-4">
          {shown.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs opacity-70">
              {catalogError ?? t("这个主题里还没有可以展示的文件。")}
            </p>
          ) : (
            <ul className="space-y-1">
              {shown.map((item, index) => {
                const active = openItem?.path === item.path;
                const position = catalog?.items.indexOf(item) ?? -1;
                const ordinal = position >= 0 ? position + 1 : index + 1;
                return (
                  <li key={item.path}>
                    <button
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "focus-ring min-touch flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[13px]",
                        active ? "bg-current/10 font-medium" : "hover:bg-current/5",
                      )}
                      onClick={() => {
                        void openChapter(item);
                        setTocOpen(false);
                      }}
                      type="button"
                    >
                      <span
                        aria-hidden="true"
                        className="w-7 shrink-0 text-right text-[10px] tabular-nums opacity-50"
                      >
                        {ordinal}
                      </span>
                      <span className="line-clamp-2 min-w-0 flex-1 break-words" title={item.title}>
                        {itemLabel(item, 32)}
                      </span>
                      {active ? <Check className="size-4 shrink-0" /> : null}
                      <span className="shrink-0 text-[10px] opacity-60">{formatSize(item.size)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
