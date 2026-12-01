import { ChevronLeft, ChevronRight, Download, Maximize, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import FadeIn from "../../components/bits/FadeIn";
import SpotlightCard from "../../components/bits/SpotlightCard";
import { Button } from "../../components/ui/button";
import { cn } from "../../lib/utils";
import { t } from "../i18n";
import { displayName, formatSize, thumbPath } from "../lib/catalog";
import { isTypingTarget } from "../lib/download";
import { paperStyle } from "../paper";
import { useReader } from "../store";

type Point = { x: number; y: number };

export function ImageGrid() {
  const query = useReader((state) => state.query);
  const shown = useReader((state) => state.shown);
  const paper = useReader((state) => state.paper);
  const lightbox = useReader((state) => state.lightbox);
  const downloadBusy = useReader((state) => state.downloadBusy);
  const setQuery = useReader((state) => state.setQuery);
  const setLightbox = useReader((state) => state.setLightbox);
  const download = useReader((state) => state.download);

  const [failedThumbs, setFailedThumbs] = useState<Set<string>>(() => new Set());
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragFrom = useRef<Point>({ x: 0, y: 0 });
  const imageRef = useRef<HTMLImageElement | null>(null);

  const active = lightbox ? shown[lightbox.index] ?? lightbox.item : null;

  const resetView = () => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const step = (delta: number) => {
    if (!lightbox || shown.length === 0) return;
    const index = (lightbox.index + delta + shown.length) % shown.length;
    setLightbox({ item: shown[index] ?? lightbox.item, index });
    resetView();
  };

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLightbox(null);
        return;
      }
      if (isTypingTarget(event)) return;
      if (event.key === "ArrowLeft") step(-1);
      if (event.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox, shown, setLightbox]);

  const onPointerDown = (event: ReactPointerEvent<HTMLImageElement>) => {
    if (!active) return;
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

  return (
    <div className="relative flex h-full min-h-0 flex-col" style={paperStyle(paper)}>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-80"
      >
        <div className="absolute left-[-10%] top-[-15%] h-[40%] w-[50%] rounded-full bg-[radial-gradient(circle,rgba(180,83,9,0.12),transparent_70%)] blur-2xl" />
      </div>
      <div className="relative z-10 border-b border-current/10 px-4 py-3 backdrop-blur-[2px]">
        <label className="flex items-center gap-2 rounded-full border border-current/12 bg-white/40 px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]">
          <input
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:opacity-50"
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("找文件名")}
            value={query}
          />
        </label>
        <p className="mt-2 text-[11px] leading-relaxed opacity-65">{t("点开看原图，可缩放拖拽，也可下载。")}</p>
      </div>
      <div className="relative z-10 min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {shown.map((item, index) => (
            <FadeIn
              as="div"
              blur
              delayMs={Math.min(index, 20) * 24}
              key={item.path}
            >
              <SpotlightCard
                className="rounded-2xl border border-current/10 bg-black/[0.03] shadow-[0_10px_28px_rgba(36,25,16,0.06)]"
                size={180}
                spotlightColor="rgba(180, 83, 9, 0.2)"
              >
                <button
                  aria-label={displayName(item.title, 40)}
                  className="focus-ring group relative aspect-square w-full overflow-hidden rounded-2xl"
                  onClick={() => {
                    setLightbox({ item, index });
                    resetView();
                  }}
                  type="button"
                >
                  <img
                    alt={displayName(item.title, 40)}
                    className="size-full object-cover transition duration-500 ease-out group-hover:scale-[1.04]"
                    loading="lazy"
                    onError={() => {
                      setFailedThumbs((previous) => new Set(previous).add(item.path));
                    }}
                    src={failedThumbs.has(item.path) ? item.path : thumbPath(item.path)}
                  />
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/35 to-transparent px-2.5 pb-2 pt-8 text-left text-[11px] text-white">
                    <span className="block truncate font-medium tracking-tight">
                      {displayName(item.title, 28)}
                    </span>
                  </span>
                </button>
              </SpotlightCard>
            </FadeIn>
          ))}
        </div>
      </div>

      {active ? (
        <div
          aria-label={t("关闭")}
          aria-modal="true"
          className="fixed inset-0 z-50 flex flex-col bg-black/92 text-white backdrop-blur-sm"
          role="dialog"
        >
          <header className="safe-top flex items-center gap-2 px-3 py-2">
            <p className="min-w-0 flex-1 truncate text-[13px]">
              {displayName(active.title, 48)} · {formatSize(active.size)}
            </p>
            <button
              aria-label={t("上一张")}
              className="focus-ring min-touch rounded-full p-2"
              onClick={() => step(-1)}
              type="button"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              aria-label={t("下一张")}
              className="focus-ring min-touch rounded-full p-2"
              onClick={() => step(1)}
              type="button"
            >
              <ChevronRight className="size-5" />
            </button>
            <button
              aria-label={t("关闭")}
              className="focus-ring min-touch rounded-full p-2"
              onClick={() => {
                setLightbox(null);
                resetView();
              }}
              type="button"
            >
              <X className="size-5" />
            </button>
          </header>
          <div
            className="flex min-h-0 flex-1 items-center justify-center overflow-hidden px-3"
            onWheel={(event) => {
              if (!event.ctrlKey && !event.metaKey) return;
              event.preventDefault();
              setScale((value) => Math.max(0.25, Math.min(6, value * (event.deltaY < 0 ? 1.1 : 0.9))));
            }}
          >
            <img
              alt={displayName(active.title, 48)}
              className="max-h-[76vh] max-w-[92vw] select-none"
              draggable={false}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              ref={imageRef}
              src={active.path}
              style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
            />
          </div>
          <footer className="safe-bottom flex items-center justify-center gap-2 px-3 py-3">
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
              disabled={downloadBusy[active.path] === true}
              onClick={() => download(active)}
              size="sm"
              variant="quiet"
            >
              <Download className="size-4" />
              {downloadBusy[active.path] === true ? t("请再点一次") : t("下载")}
            </Button>
          </footer>
        </div>
      ) : null}
    </div>
  );
}
