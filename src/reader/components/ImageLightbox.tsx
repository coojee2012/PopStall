import { ChevronLeft, ChevronRight, Download, Maximize, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { Button } from "../../components/ui/button";
import { cn } from "../../lib/utils";
import { t } from "../i18n";
import { displayName, formatSize, type CatalogItem } from "../lib/catalog";
import { isTypingTarget } from "../lib/download";

type Point = { x: number; y: number };

type Props = {
  items: CatalogItem[];
  index: number;
  item: CatalogItem;
  downloadBusy: boolean;
  onClose: () => void;
  onStep: (delta: number) => void;
  onDownload: () => void;
};

export function ImageLightbox({
  items,
  index,
  item,
  downloadBusy,
  onClose,
  onStep,
  onDownload,
}: Props) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [entered, setEntered] = useState(false);
  const dragFrom = useRef<Point>({ x: 0, y: 0 });
  const imageRef = useRef<HTMLImageElement | null>(null);

  const resetView = () => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  useEffect(() => {
    resetView();
    setEntered(false);
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, [item.path, index]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (isTypingTarget(event)) return;
      if (event.key === "ArrowLeft") onStep(-1);
      if (event.key === "ArrowRight") onStep(1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, onStep]);

  const onPointerDown = (event: ReactPointerEvent<HTMLImageElement>) => {
    setDragging(true);
    dragFrom.current = { x: event.clientX - offset.x, y: event.clientY - offset.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLImageElement>) => {
    if (!dragging) return;
    setOffset({
      x: event.clientX - dragFrom.current.x,
      y: event.clientY - dragFrom.current.y,
    });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLImageElement>) => {
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const actualSize = () => {
    const image = imageRef.current;
    if (!image || image.naturalWidth === 0 || image.clientWidth === 0) return;
    setScale(Math.max(0.25, Math.min(6, image.naturalWidth / image.clientWidth)));
    setOffset({ x: 0, y: 0 });
  };

  const canStep = items.length > 1;

  return (
    <div
      aria-label={t("关闭")}
      aria-modal="true"
      className={cn(
        "fixed inset-0 z-50 flex flex-col bg-black/92 text-white backdrop-blur-sm transition-opacity duration-300 ease-out",
        entered ? "opacity-100" : "opacity-0",
      )}
      role="dialog"
    >
      <header className="safe-top relative z-20 flex items-center gap-2 px-3 py-2">
        <p className="min-w-0 flex-1 truncate text-[13px]">
          {displayName(item.title, 48)} · {formatSize(item.size)}
          {items.length > 0 ? (
            <span className="ml-2 tabular-nums opacity-60">
              {index + 1}/{items.length}
            </span>
          ) : null}
        </p>
        <button
          aria-label={t("上一张")}
          className="focus-ring min-touch rounded-full p-2 md:hidden"
          disabled={!canStep}
          onClick={() => onStep(-1)}
          type="button"
        >
          <ChevronLeft className="size-5" />
        </button>
        <button
          aria-label={t("下一张")}
          className="focus-ring min-touch rounded-full p-2 md:hidden"
          disabled={!canStep}
          onClick={() => onStep(1)}
          type="button"
        >
          <ChevronRight className="size-5" />
        </button>
        <button
          aria-label={t("关闭")}
          className="focus-ring min-touch rounded-full p-2"
          onClick={onClose}
          type="button"
        >
          <X className="size-5" />
        </button>
      </header>

      {canStep ? (
        <>
          <button
            aria-label={t("上一张")}
            className="focus-ring absolute left-2 top-1/2 z-20 hidden min-h-14 min-w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 md:flex"
            onClick={() => onStep(-1)}
            type="button"
          >
            <ChevronLeft className="size-7" />
          </button>
          <button
            aria-label={t("下一张")}
            className="focus-ring absolute right-2 top-1/2 z-20 hidden min-h-14 min-w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 md:flex"
            onClick={() => onStep(1)}
            type="button"
          >
            <ChevronRight className="size-7" />
          </button>
        </>
      ) : null}

      <div
        className="relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-hidden px-3 md:px-16"
        onWheel={(event) => {
          if (!event.ctrlKey && !event.metaKey) return;
          event.preventDefault();
          setScale((value) => Math.max(0.25, Math.min(6, value * (event.deltaY < 0 ? 1.1 : 0.9))));
        }}
      >
        <img
          alt={displayName(item.title, 48)}
          className={cn(
            "max-h-[76vh] max-w-[92vw] select-none transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
            entered ? "opacity-100" : "opacity-0",
            dragging ? "cursor-grabbing" : "cursor-grab",
          )}
          draggable={false}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          ref={imageRef}
          src={item.path}
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${entered ? scale : scale * 0.94})`,
          }}
        />
      </div>

      <footer className="safe-bottom relative z-20 flex items-center justify-center gap-2 px-3 py-3">
        <button
          aria-label={t("缩小字号")}
          className="focus-ring min-touch rounded-full border border-white/25 p-2"
          onClick={() => setScale((value) => Math.max(0.25, value / 1.2))}
          type="button"
        >
          <ZoomOut className="size-5" />
        </button>
        <button
          aria-label={t("适应窗口")}
          className="focus-ring min-touch rounded-full border border-white/25 p-2"
          onClick={resetView}
          type="button"
        >
          <Maximize className="size-5" />
        </button>
        <button
          aria-label={t("实际大小")}
          className="focus-ring min-touch rounded-full border border-white/25 p-2"
          onClick={actualSize}
          type="button"
        >
          <ZoomIn className="size-5" />
        </button>
        <Button
          className={cn("min-touch")}
          disabled={downloadBusy}
          onClick={onDownload}
          size="sm"
          variant="quiet"
        >
          <Download className="size-4" />
          {downloadBusy ? t("请再点一次") : t("下载")}
        </Button>
      </footer>
    </div>
  );
}
