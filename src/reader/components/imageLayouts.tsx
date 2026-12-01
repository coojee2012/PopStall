import { useEffect, useMemo, useRef, useState } from "react";

import FadeIn from "../../components/bits/FadeIn";
import { cn } from "../../lib/utils";
import type { CatalogItem } from "../lib/catalog";
import { displayName } from "../lib/catalog";

export type ImageLayoutId = "masonry" | "accordion" | "rail";

const LAYOUTS: readonly ImageLayoutId[] = ["masonry", "accordion", "rail"];

export function pickImageLayout(seed: string): ImageLayoutId {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return LAYOUTS[Math.abs(hash) % LAYOUTS.length] ?? "masonry";
}

export function layoutHint(layout: ImageLayoutId): string {
  if (layout === "accordion") return "点开展开，再点看原图；也可下载。";
  if (layout === "rail") return "左右横滑浏览，点开看原图；也可下载。";
  return "瀑布错落排布，点开看原图；可缩放拖拽，也可下载。";
}

type GalleryProps = {
  items: CatalogItem[];
  srcOf: (item: CatalogItem) => string;
  onOpen: (item: CatalogItem, index: number) => void;
  onThumbError: (path: string) => void;
};

function useCoarsePointer(): boolean {
  return useMemo(
    () =>
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(pointer: coarse)").matches),
    [],
  );
}

function Caption({ title }: { title: string }) {
  return (
    <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/35 to-transparent px-2.5 pb-2 pt-8 text-left text-[11px] text-white">
      <span className="block truncate font-medium tracking-tight">{displayName(title, 28)}</span>
    </span>
  );
}

/** React Bits Masonry vibe — CSS columns, natural image heights. */
export function MasonryGallery({ items, srcOf, onOpen, onThumbError }: GalleryProps) {
  const coarse = useCoarsePointer();
  return (
    <div className="plaza-scroll h-full overflow-y-auto overscroll-y-contain p-3 md:p-4">
      <div
        className="columns-2 gap-2.5 sm:columns-3 md:columns-4 lg:columns-5 xl:columns-6"
        role="list"
      >
        {items.map((item, index) => (
          <FadeIn
            as="div"
            blur={!coarse}
            className="mb-2.5 break-inside-avoid"
            delayMs={coarse ? 0 : Math.min(index, 18) * 22}
            key={item.path}
          >
            <button
              aria-label={displayName(item.title, 40)}
              className={cn(
                "focus-ring group relative block w-full overflow-hidden rounded-2xl border border-current/10 bg-black/[0.03] text-left shadow-[0_10px_28px_rgba(36,25,16,0.06)]",
                !coarse &&
                  "transition duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:-translate-y-1 hover:shadow-[0_18px_36px_rgba(36,25,16,0.12)]",
              )}
              onClick={() => onOpen(item, index)}
              role="listitem"
              type="button"
            >
              <img
                alt={displayName(item.title, 40)}
                className={cn(
                  "block w-full object-cover",
                  !coarse && "transition duration-700 ease-out group-hover:scale-[1.05]",
                )}
                decoding="async"
                loading="lazy"
                onError={() => onThumbError(item.path)}
                src={srcOf(item)}
              />
              <Caption title={item.title} />
            </button>
          </FadeIn>
        ))}
      </div>
    </div>
  );
}

/** React Bits Accordion Gallery vibe — CSS flex, no GSAP. */
export function AccordionGallery({ items, srcOf, onOpen, onThumbError }: GalleryProps) {
  const coarse = useCoarsePointer();
  const [active, setActive] = useState(Math.min(2, Math.max(0, items.length - 1)));

  useEffect(() => {
    if (active >= items.length) {
      setActive(Math.max(0, items.length - 1));
    }
  }, [active, items.length]);

  if (items.length === 0) return null;

  return (
    <div className="plaza-scroll flex h-full min-h-0 flex-col overflow-y-auto overscroll-y-contain p-3 md:p-4">
      <div
        className={cn(
          "flex min-h-[18rem] flex-1 gap-2 md:min-h-0",
          coarse ? "flex-col" : "flex-row",
        )}
        role="list"
      >
        {items.map((item, index) => {
          const expanded = index === active;
          return (
            <button
              aria-expanded={expanded}
              aria-label={displayName(item.title, 40)}
              className={cn(
                "focus-ring group relative min-h-0 overflow-hidden rounded-2xl border border-current/10 bg-black/[0.04] text-left transition-[flex-grow,filter,box-shadow] duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
                coarse ? "min-h-[4.5rem]" : "min-w-[3.25rem]",
                expanded
                  ? "flex-[3.2] shadow-[0_18px_40px_rgba(36,25,16,0.12)]"
                  : "flex-1 opacity-90",
                !coarse && !expanded && "hover:opacity-100",
              )}
              key={item.path}
              onClick={() => {
                if (expanded) {
                  onOpen(item, index);
                  return;
                }
                setActive(index);
                if (!coarse) onOpen(item, index);
              }}
              onFocus={() => {
                if (!coarse) setActive(index);
              }}
              onMouseEnter={() => {
                if (!coarse) setActive(index);
              }}
              role="listitem"
              type="button"
            >
              <img
                alt={displayName(item.title, 40)}
                className={cn(
                  "absolute left-1/2 top-1/2 min-h-full min-w-full -translate-x-1/2 -translate-y-1/2 object-cover transition-[filter,transform] duration-500",
                  expanded ? "scale-100 grayscale-0" : "scale-105 grayscale",
                )}
                decoding="async"
                loading="lazy"
                onError={() => onThumbError(item.path)}
                src={srcOf(item)}
              />
              <span
                className={cn(
                  "absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent transition-opacity duration-500",
                  expanded ? "opacity-100" : "opacity-60",
                )}
              />
              <span
                className={cn(
                  "absolute inset-x-0 bottom-0 p-3 text-white transition duration-500",
                  expanded ? "translate-y-0 opacity-100" : "translate-y-1 opacity-80",
                )}
              >
                <span className="block truncate text-[12px] font-semibold tracking-tight md:text-[13px]">
                  {displayName(item.title, 36)}
                </span>
                {expanded && coarse ? (
                  <span className="mt-0.5 block text-[10px] opacity-75">再点一次看原图</span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** React Bits Circular Gallery vibe — horizontal snap rail, no WebGL. */
export function RailGallery({ items, srcOf, onOpen, onThumbError }: GalleryProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(0);

  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const onScroll = () => {
      const kids = Array.from(node.children) as HTMLElement[];
      if (kids.length === 0) return;
      const mid = node.scrollLeft + node.clientWidth / 2;
      let best = 0;
      let bestDist = Number.POSITIVE_INFINITY;
      kids.forEach((child, index) => {
        const center = child.offsetLeft + child.offsetWidth / 2;
        const dist = Math.abs(center - mid);
        if (dist < bestDist) {
          bestDist = dist;
          best = index;
        }
      });
      setFocus(best);
    };
    onScroll();
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => node.removeEventListener("scroll", onScroll);
  }, [items.length]);

  return (
    <div className="flex h-full min-h-0 flex-col justify-center py-4">
      <div
        className="touch-pan-x scrollbar-none flex h-full max-h-[34rem] snap-x snap-mandatory items-center gap-3 overflow-x-auto overscroll-x-contain px-[12%] md:gap-4 md:px-[18%]"
        ref={scroller}
        role="list"
      >
        {items.map((item, index) => {
          const active = index === focus;
          return (
            <button
              aria-current={active ? "true" : undefined}
              aria-label={displayName(item.title, 40)}
              className={cn(
                "focus-ring group relative aspect-[3/4] w-[min(58vw,16rem)] shrink-0 snap-center overflow-hidden rounded-[1.35rem] border border-current/10 bg-black/[0.04] text-left shadow-[0_16px_40px_rgba(36,25,16,0.1)] transition duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)] md:w-[min(32vw,18rem)]",
                active ? "z-[1] scale-100 opacity-100" : "scale-[0.86] opacity-55",
              )}
              key={item.path}
              onClick={() => onOpen(item, index)}
              role="listitem"
              type="button"
            >
              <img
                alt={displayName(item.title, 40)}
                className="size-full object-cover transition duration-700 group-hover:scale-[1.04]"
                decoding="async"
                loading="lazy"
                onError={() => onThumbError(item.path)}
                src={srcOf(item)}
              />
              <Caption title={item.title} />
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-center text-[11px] tabular-nums opacity-55">
        {items.length === 0 ? null : `${focus + 1} / ${items.length}`}
      </p>
    </div>
  );
}
