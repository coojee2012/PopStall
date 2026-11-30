import { Menu, SlidersHorizontal } from "lucide-react";

import { displayName } from "../lib/catalog";
import { t } from "../i18n";
import { paperStyle } from "../paper";
import { useReader } from "../store";

export function ReaderTopBar() {
  const stallTitle = useReader((state) => state.stallTitle);
  const openItem = useReader((state) => state.openItem);
  const paper = useReader((state) => state.paper);
  const setTocOpen = useReader((state) => state.setTocOpen);
  const setSettingsOpen = useReader((state) => state.setSettingsOpen);

  const chapter = openItem ? displayName(openItem.title, 28) : t("选一个章节。");

  return (
    <header
      className="safe-top sticky top-0 z-30 flex items-center gap-2 border-b px-3 py-2 md:hidden"
      style={paperStyle(paper)}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium">{stallTitle || t("书摊 · 本地直连阅读")}</p>
        <p className="truncate text-xs opacity-70">{chapter}</p>
      </div>
      <button
        aria-label={t("章节目录")}
        className="focus-ring min-touch rounded-full border border-current/15 p-2"
        onClick={() => setTocOpen(true)}
        type="button"
      >
        <Menu className="size-5" />
      </button>
      <button
        aria-label={t("阅读设置")}
        className="focus-ring min-touch rounded-full border border-current/15 p-2"
        onClick={() => setSettingsOpen(true)}
        type="button"
      >
        <SlidersHorizontal className="size-5" />
      </button>
    </header>
  );
}
