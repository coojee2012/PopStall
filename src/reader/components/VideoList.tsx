import { Download, Film, SkipBack, SkipForward } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "../../components/ui/button";
import { cn } from "../../lib/utils";
import { t } from "../i18n";
import { displayName, formatSize } from "../lib/catalog";
import { isTypingTarget } from "../lib/download";
import { paperStyle } from "../paper";
import { useReader } from "../store";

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

  async function bufferWhole(item: (typeof shown)[number], token: number): Promise<void> {
    setStatus(t("直连播不了，改缓冲整段…"));
    try {
      const response = await fetch(item.path);
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      if (token !== tokenRef.current) return;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      setSource(url);
      setStatus(t("正在接通"));
      window.requestAnimationFrame(() => {
        const video = videoRef.current;
        if (!video || token !== tokenRef.current) return;
        void video.play().catch(() => setStatus(t("播不了")));
      });
    } catch {
      if (token === tokenRef.current) setStatus(t("播不了"));
    }
  }

  async function open(item: (typeof shown)[number]): Promise<void> {
    const token = ++tokenRef.current;
    setSelectedPath(item.path);
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    if (item.size > BLOB_THRESHOLD) {
      setSource(null);
      await bufferWhole(item, token);
      return;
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
    <div className="flex h-full min-h-0 flex-col md:flex-row" style={paperStyle(paper)}>
      <aside className="flex min-h-0 w-full flex-col border-b md:w-[20rem] md:shrink-0 md:border-b-0 md:border-r">
        <div className="space-y-2 border-b px-4 py-3">
          <label className="flex items-center gap-2 rounded-full border border-current/15 px-3 py-2">
            <Film className="size-4 shrink-0 opacity-70" />
            <input
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("找剧集 / 文件")}
              value={query}
            />
          </label>
          <p className="text-xs opacity-70">{t("点一集再播；下载会弹出系统保存位置。")}</p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          <ul className="space-y-1">
            {shown.map((item) => (
              <li key={item.path}>
                <button
                  aria-current={selectedPath === item.path ? "true" : undefined}
                  className={cn(
                    "focus-ring min-touch flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[13px]",
                    selectedPath === item.path ? "bg-current/10 font-medium" : "hover:bg-current/5",
                  )}
                  onClick={() => void open(item)}
                  type="button"
                >
                  <span className="min-w-0 flex-1 truncate">{displayName(item.title, 36)}</span>
                  <span className="shrink-0 text-[10px] opacity-60">{formatSize(item.size)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <section className="flex min-h-0 flex-1 flex-col gap-3 p-4 md:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[13px] font-medium">{t("影院模式")}</p>
            <p className="truncate text-xs opacity-70">{status}</p>
          </div>
          <p className="min-w-0 truncate text-xs opacity-70">
            {selected ? displayName(selected.title, 48) : t("点左侧一集再播")}
          </p>
        </div>
        <div className="flex min-h-0 flex-1 items-center justify-center bg-black">
          {source ? (
            <video
              className="max-h-full max-w-full"
              controls
              onError={() => {
                if (selected && !source.startsWith("blob:")) void bufferWhole(selected, tokenRef.current);
              }}
              onPlaying={() => setStatus(t("正在播"))}
              playsInline
              preload="metadata"
              ref={videoRef}
              src={source}
            />
          ) : (
            <p className="px-6 text-center text-sm text-white/70">{t("点左侧一集再播")}</p>
          )}
        </div>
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
        <p className="text-center text-[11px] opacity-60">{t("最后一集看完了")}</p>
      </section>
    </div>
  );
}
