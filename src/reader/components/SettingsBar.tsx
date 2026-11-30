import { Check, Download, Minus, Plus, SlidersHorizontal, X } from "lucide-react";
import { useEffect } from "react";

import { Button } from "../../components/ui/button";
import { t } from "../i18n";
import { cn } from "../../lib/utils";
import { paperStyle } from "../paper";
import { useReader } from "../store";
import type { PaperMode } from "../lib/persist";

const PAPER_MODES: readonly PaperMode[] = ["day", "green", "night"];

const SWATCHES: Record<PaperMode, { color: string; label: string }> = {
  day: { color: "#faf8f5", label: "日间" },
  green: { color: "#e9efe6", label: "浅绿" },
  night: { color: "#17140f", label: "夜间" },
};

export function SettingsBar() {
  const paper = useReader((state) => state.paper);
  const fontSize = useReader((state) => state.fontSize);
  const settingsOpen = useReader((state) => state.settingsOpen);
  const openItem = useReader((state) => state.openItem);
  const downloadBusy = useReader((state) => state.downloadBusy);
  const resizeFont = useReader((state) => state.resizeFont);
  const setPaper = useReader((state) => state.setPaper);
  const setSettingsOpen = useReader((state) => state.setSettingsOpen);
  const download = useReader((state) => state.download);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSettingsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen, setSettingsOpen]);

  const busy = openItem ? downloadBusy[openItem.path] === true : false;

  return (
    <section
      className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t md:hidden"
      style={paperStyle(paper)}
    >
      {settingsOpen ? (
        <div className="absolute inset-x-0 bottom-full border-t px-4 py-3" style={paperStyle(paper)}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-medium">{t("阅读设置")}</p>
              <p className="text-xs opacity-70">
                {t("字号")} {fontSize}px · {t("护眼纸色")}
              </p>
            </div>
            <button
              aria-label={t("关闭")}
              className="focus-ring min-touch rounded-full p-2"
              onClick={() => setSettingsOpen(false)}
              type="button"
            >
              <X className="size-5" />
            </button>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {PAPER_MODES.map((mode) => {
              const selected = paper === mode;
              return (
                <button
                  aria-label={SWATCHES[mode].label}
                  aria-pressed={selected}
                  className={cn(
                    "focus-ring min-touch flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs",
                    selected && "border-current",
                  )}
                  key={mode}
                  onClick={() => setPaper(mode)}
                  type="button"
                >
                  <span
                    className="size-4 rounded-full border border-black/10"
                    style={{ backgroundColor: SWATCHES[mode].color }}
                  />
                  {selected ? <Check className="size-4" /> : null}
                  {SWATCHES[mode].label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-1">
          <button
            aria-label={t("缩小字号")}
            className="focus-ring min-touch rounded-full border border-current/15 p-2"
            onClick={() => resizeFont(-1)}
            type="button"
          >
            <Minus className="size-4" />
          </button>
          <button
            aria-label={t("放大字号")}
            className="focus-ring min-touch rounded-full border border-current/15 p-2"
            onClick={() => resizeFont(1)}
            type="button"
          >
            <Plus className="size-4" />
          </button>
          <button
            aria-expanded={settingsOpen}
            aria-label={t("阅读设置")}
            className="focus-ring min-touch rounded-full border border-current/15 p-2"
            onClick={() => setSettingsOpen(!settingsOpen)}
            type="button"
          >
            <SlidersHorizontal className="size-4" />
          </button>
        </div>
        <div className="flex items-center gap-1">
          {PAPER_MODES.map((mode) => (
            <button
              aria-label={SWATCHES[mode].label}
              aria-pressed={paper === mode}
              className={cn(
                "focus-ring min-touch size-9 rounded-full border-2 p-0",
                paper === mode ? "border-current" : "border-transparent",
              )}
              key={mode}
              onClick={() => setPaper(mode)}
              style={{ backgroundColor: SWATCHES[mode].color }}
              type="button"
            />
          ))}
        </div>
        <Button
          className="min-touch"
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
    </section>
  );
}
