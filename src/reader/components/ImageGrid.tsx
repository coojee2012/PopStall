import { useMemo, useState } from "react";

import { t } from "../i18n";
import { thumbPath } from "../lib/catalog";
import { paperStyle } from "../paper";
import { useReader } from "../store";
import { ImageLightbox } from "./ImageLightbox";
import {
  AccordionGallery,
  MasonryGallery,
  RailGallery,
  layoutHint,
  pickImageLayout,
} from "./imageLayouts";

export function ImageGrid() {
  const query = useReader((state) => state.query);
  const shown = useReader((state) => state.shown);
  const paper = useReader((state) => state.paper);
  const lightbox = useReader((state) => state.lightbox);
  const downloadBusy = useReader((state) => state.downloadBusy);
  const setQuery = useReader((state) => state.setQuery);
  const setLightbox = useReader((state) => state.setLightbox);
  const download = useReader((state) => state.download);
  const stallTitle = useReader((state) => state.stallTitle);

  const [failedThumbs, setFailedThumbs] = useState<Set<string>>(() => new Set());

  const layout = useMemo(
    () => pickImageLayout(`${stallTitle ?? ""}:${shown.length}`),
    [stallTitle, shown.length],
  );

  const active = lightbox ? shown[lightbox.index] ?? lightbox.item : null;

  const srcOf = (item: (typeof shown)[number]) =>
    failedThumbs.has(item.path) ? item.path : thumbPath(item.path);

  const onThumbError = (path: string) => {
    setFailedThumbs((previous) => new Set(previous).add(path));
  };

  const openAt = (item: (typeof shown)[number], index: number) => {
    setLightbox({ item, index });
  };

  const step = (delta: number) => {
    if (!lightbox || shown.length === 0) return;
    const index = (lightbox.index + delta + shown.length) % shown.length;
    setLightbox({ item: shown[index] ?? lightbox.item, index });
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col" style={paperStyle(paper)}>
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-80">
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
        <p className="mt-2 text-[11px] leading-relaxed opacity-65">{t(layoutHint(layout))}</p>
      </div>
      <div className="relative z-10 min-h-0 flex-1">
        {layout === "masonry" ? (
          <MasonryGallery items={shown} onOpen={openAt} onThumbError={onThumbError} srcOf={srcOf} />
        ) : null}
        {layout === "accordion" ? (
          <AccordionGallery items={shown} onOpen={openAt} onThumbError={onThumbError} srcOf={srcOf} />
        ) : null}
        {layout === "rail" ? (
          <RailGallery items={shown} onOpen={openAt} onThumbError={onThumbError} srcOf={srcOf} />
        ) : null}
      </div>

      {active && lightbox ? (
        <ImageLightbox
          downloadBusy={downloadBusy[active.path] === true}
          index={lightbox.index}
          item={active}
          items={shown}
          onClose={() => setLightbox(null)}
          onDownload={() => download(active)}
          onStep={step}
        />
      ) : null}
    </div>
  );
}
