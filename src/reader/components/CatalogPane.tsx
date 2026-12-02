import { Check, Search } from "lucide-react";

import { t } from "../i18n";
import { cn } from "../../lib/utils";
import { itemLabel, formatSize, HINTS } from "../lib/catalog";
import { paperStyle } from "../paper";
import { useReader } from "../store";

export function CatalogPane() {
  const catalog = useReader((state) => state.catalog);
  const query = useReader((state) => state.query);
  const shown = useReader((state) => state.shown);
  const openItem = useReader((state) => state.openItem);
  const catalogError = useReader((state) => state.catalogError);
  const paper = useReader((state) => state.paper);
  const setQuery = useReader((state) => state.setQuery);
  const openChapter = useReader((state) => state.openChapter);

  return (
    <div className="flex h-full min-h-0 flex-col" style={paperStyle(paper)}>
      <div className="space-y-2 border-b px-4 py-3">
        <p className="text-[13px] font-medium">{t("章节目录")}</p>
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
        <p className="text-xs leading-relaxed opacity-70">
          {catalogError ?? t(HINTS.novel)}
        </p>
        {catalog?.truncated ? (
          <p className="text-xs leading-relaxed text-ember-dark">
            {t("先列出 {n} 个。用搜索把范围缩小。", { n: shown.length })}
          </p>
        ) : null}
      </div>
      <div className="plaza-scroll min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-2 py-2">
        {shown.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs opacity-70">
            {t("这个主题里还没有可以展示的文件。")}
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
                    onClick={() => void openChapter(item)}
                    type="button"
                  >
                    <span
                      aria-hidden="true"
                      className="w-7 shrink-0 text-right text-[10px] tabular-nums opacity-50"
                    >
                      {ordinal}
                    </span>
                    <span className="min-w-0 flex-1 truncate" title={item.title}>
                      {itemLabel(item, 30)}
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
    </div>
  );
}
