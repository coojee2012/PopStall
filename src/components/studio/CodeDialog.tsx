import { t } from "../../i18n";
import { X } from "lucide-react";
import { useEffect } from "react";
import { GuestPanel } from "./GuestPanel";

export function CodeDialog({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-ink/30 backdrop-blur-[2px] sm:items-start sm:pt-[12vh]"
      onClick={onClose}
    >
      <div className="w-full max-w-lg p-3 safe-bottom sm:p-0" onClick={(event) => event.stopPropagation()}>
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-code-title"
          className="surface-raised max-h-[85dvh] w-full overflow-y-auto px-5 py-5 sm:rounded-3xl sm:px-6 sm:py-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="share-code-title" className="font-serif text-2xl">
                {t("用分享码找人")}
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted">{t("广场上找不到的时候，贴上对方单独给你的码。")}</p>
            </div>
            <button
              type="button"
              aria-label={t("关闭")}
              onClick={onClose}
              className="focus-ring min-touch grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-sidebar"
            >
              <X className="size-4" />
            </button>
          </div>
          <GuestPanel embedded onOpened={onClose} />
        </div>
      </div>
    </div>
  );
}
