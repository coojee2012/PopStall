import { Download, Film, SkipBack, SkipForward } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import SpotlightCard from "../../components/bits/SpotlightCard";
import { Button } from "../../components/ui/button";
import { cn } from "../../lib/utils";
import { t } from "../i18n";
import { displayName, formatSize } from "../lib/catalog";
import { isTypingTarget } from "../lib/download";
import { isAndroidWebView, mediaMimeFromPath, playElement, warmMediaCache } from "../lib/playback";
import { useReader } from "../store";
import { MediaRow, MediaShell } from "./MediaShell";

const BLOB_THRESHOLD = 64 * 1024 * 1024;

export function VideoList() {
  const query = useReader((state) => state.query);
  const shown = useReader((state) => state.shown);
  const paper = useReader((state) => state.paper);
  const lightbox = useReader((state) => state.lightbox);
  const downloadBusy = useReader((state) => state.downloadBusy);
  const setQuery = useReader((state) => state.setQuery);
  const setMediaUrl = useReader((state) => state.setMediaUrl);
  const download = useReader((state) => state.download);

  const [selectedPath, setSelectedPath] = useState("");
  const [source, setSource] = useState<string | null>(null);
  const [status, setStatus] = useState(() => t("点左侧一集再播"));
  const [live, setLive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const tokenRef = useRef(0);

  useEffect(() => {
    setMediaUrl(source);
  }, [source, setMediaUrl]);

  useEffect(() => {
    return () => {
      tokenRef.current += 1;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      setMediaUrl(null);
    };
  }, [setMediaUrl]);

  const index = shown.findIndex((item) => item.path === selectedPath);
  const selected = index >= 0 ? shown[index] : null;

  async function bufferFallback(item: (typeof shown)[number], token: number): Promise<void> {
    if (item.size > BLOB_THRESHOLD) {
      setStatus(t("播不了"));
      return;
    }
    setStatus(t("直连播不了，改缓冲整段…"));
    try {
      const warmed = await warmMediaCache(item.path);
      if (token !== tokenRef.current) return;
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
      if (isAndroidWebView()) {
        setSource(null);
        await new Promise<void>((resolve) => {
          window.requestAnimationFrame(() => resolve());
        });
        if (token !== tokenRef.current) return;
        setSource(item.path);
        setStatus(t("正在接通"));
        return;
      }
      const mime = mediaMimeFromPath(item.path, warmed.mime);
      const blob = new Blob([warmed.buffer], { type: mime });
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      setSource(url);
      setStatus(t("正在接通"));
      window.requestAnimationFrame(() => {
        const video = videoRef.current;
        if (!video || token !== tokenRef.current) return;
        void playElement(video).catch(() => setStatus(t("播不了")));
      });
    } catch (error) {
      if (token !== tokenRef.current) return;
      const detail = error instanceof Error && error.message ? error.message : "";
      setStatus(detail ? `${t("播不了")} · ${detail}` : t("播不了"));
    }
  }

  async function open(item: (typeof shown)[number]): Promise<void> {
    tokenRef.current += 1;
    setSelectedPath(item.path);
    setLive(false);
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    setSource(item.path);
    setStatus(t("正在接通"));
  }

  const step = (delta: number) => {
    if (shown.length === 0) return;
    const next = index < 0 ? 0 : (index + delta + shown.length) % shown.length;
    const item = shown[next];
    if (item) void open(item);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (lightbox || isTypingTarget(event) || event.code !== "Space") return;
      const video = videoRef.current;
      if (!video) return;
      event.preventDefault();
      if (video.paused) {
        void video.play().catch(() => setStatus(t("播不了")));
      } else {
        video.pause();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox]);

  return (
    <MediaShell
      hint={t("点一集再播；下载会弹出系统保存位置。")}
      icon={<Film className="size-4 shrink-0 opacity-70" />}
      list={
        <ul className="space-y-1">
          {shown.map((item, row) => (
            <MediaRow
              active={selectedPath === item.path}
              index={row}
              key={item.path}
              meta={formatSize(item.size)}
              onClick={() => void open(item)}
              title={displayName(item.title, 36)}
            />
          ))}
        </ul>
      }
      onQuery={setQuery}
      paper={paper}
      placeholder={t("找剧集 / 文件")}
      playing={live}
      query={query}
      stage={
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4 md:p-6">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-[0.16em] opacity-45">{t("影院模式")}</p>
              <p className="mt-1 truncate font-serif text-[1.05rem] font-medium tracking-tight">
                {selected ? displayName(selected.title, 48) : t("点左侧一集再播")}
              </p>
              <p className="truncate text-xs opacity-60">{status}</p>
            </div>
          </div>

          <SpotlightCard
            className={cn(
              "relative flex min-h-[14rem] flex-1 items-center justify-center overflow-hidden rounded-[1.5rem] border border-black/40 bg-[#0c0a08] shadow-[0_28px_70px_rgba(0,0,0,0.35)]",
              live && "ring-1 ring-ember/35",
            )}
            size={320}
            spotlightColor="rgba(251, 191, 36, 0.16)"
          >
            {source ? (
              <video
                className="max-h-full min-h-[12rem] w-full max-w-full object-contain"
                controls
                onError={() => {
                  if (selected && !source.startsWith("blob:")) {
                    void bufferFallback(selected, tokenRef.current);
                  } else if (tokenRef.current > 0) {
                    setStatus(t("播不了"));
                  }
                }}
                onPause={() => setLive(false)}
                onPlaying={() => {
                  setLive(true);
                  setStatus(t("正在播"));
                }}
                playsInline
                preload="metadata"
                ref={videoRef}
                src={source}
              />
            ) : (
              <p className="px-6 text-center text-sm text-white/55">{t("点左侧一集再播")}</p>
            )}
          </SpotlightCard>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button disabled={index <= 0} onClick={() => step(-1)} size="sm" variant="quiet">
              <SkipBack className="size-4" />
              {t("上一首")}
            </Button>
            <Button
              disabled={index < 0 || index >= shown.length - 1}
              onClick={() => step(1)}
              size="sm"
              variant="quiet"
            >
              <SkipForward className="size-4" />
              {t("下一首")}
            </Button>
            <Button
              disabled={!selected || downloadBusy[selected.path] === true}
              onClick={() => {
                if (selected) download(selected);
              }}
              size="sm"
              variant="quiet"
            >
              <Download className="size-4" />
              {selected && downloadBusy[selected.path] === true ? t("请再点一次") : t("下载")}
            </Button>
          </div>
        </div>
      }
    />
  );
}
