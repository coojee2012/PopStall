import { Download, Music2, Repeat, SkipBack, SkipForward } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "../../components/ui/button";
import { cn } from "../../lib/utils";
import { t } from "../i18n";
import { displayName, formatSize } from "../lib/catalog";
import { isTypingTarget } from "../lib/download";
import { paperStyle } from "../paper";
import { useReader } from "../store";

export function MusicList() {
  const query = useReader((state) => state.query);
  const shown = useReader((state) => state.shown);
  const paper = useReader((state) => state.paper);
  const lightbox = useReader((state) => state.lightbox);
  const downloadBusy = useReader((state) => state.downloadBusy);
  const setQuery = useReader((state) => state.setQuery);
  const download = useReader((state) => state.download);

  const [selectedPath, setSelectedPath] = useState("");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [status, setStatus] = useState(() => t("点曲目开始听 · 不会自动出声"));
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const tokenRef = useRef(0);

  useEffect(() => {
    return () => {
      tokenRef.current += 1;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const index = shown.findIndex((item) => item.path === selectedPath);

  const step = (delta: number) => {
    if (shown.length === 0) return;
    const next = index < 0 ? 0 : (index + delta + shown.length) % shown.length;
    const item = shown[next];
    if (item) void open(item);
  };

  async function open(item: (typeof shown)[number]): Promise<void> {
    const token = ++tokenRef.current;
    setSelectedPath(item.path);
    setAudioUrl(null);
    setPlaying(false);
    setStatus(t("正在打开"));
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    try {
      const response = await fetch(item.path);
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      if (token !== tokenRef.current) return;
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      setAudioUrl(url);
      setStatus(t("准备好了"));
      window.requestAnimationFrame(() => {
        const audio = audioRef.current;
        if (!audio || token !== tokenRef.current) return;
        void audio.play().then(() => setStatus(t("正在听"))).catch(() => {
          setStatus(t("点曲目开始听 · 不会自动出声"));
        });
      });
    } catch {
      if (token === tokenRef.current) setStatus(t("播不了"));
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (lightbox || isTypingTarget(event) || event.code !== "Space") return;
      const audio = audioRef.current;
      if (!audio) return;
      event.preventDefault();
      if (audio.paused) {
        void audio.play().then(() => setStatus(t("正在听"))).catch(() => setStatus(t("播不了")));
      } else {
        audio.pause();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox]);

  const selected = index >= 0 ? shown[index] : null;

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row" style={paperStyle(paper)}>
      <aside className="flex min-h-0 w-full flex-col border-b md:w-[20rem] md:shrink-0 md:border-b-0 md:border-r">
        <div className="space-y-2 border-b px-4 py-3">
          <label className="flex items-center gap-2 rounded-full border border-current/15 px-3 py-2">
            <Music2 className="size-4 shrink-0 opacity-70" />
            <input
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("找曲目")}
              value={query}
            />
          </label>
          <p className="text-xs opacity-70">{t("点一首听；下载会弹出系统保存位置。")}</p>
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

      <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6">
        <div className="w-full max-w-xl">
          <p className="text-center text-xs opacity-70">{status}</p>
          <p className="mt-1 truncate text-center text-sm font-medium">
            {selected ? displayName(selected.title, 48) : t("选一首")}
          </p>
          <audio
            className="mt-4 w-full"
            controls
            loop={loop}
            onEnded={() => {
              if (!loop) setStatus(t("最后一首听完了"));
            }}
            onPause={() => setPlaying(false)}
            onPlay={() => {
              setPlaying(true);
              setStatus(t("正在听"));
            }}
            ref={audioRef}
            src={audioUrl ?? undefined}
          />
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <Button disabled={index <= 0} onClick={() => step(-1)} size="sm" variant="quiet">
              <SkipBack className="size-4" />
              {t("上一首")}
            </Button>
            <Button
              aria-pressed={loop}
              onClick={() => setLoop(!loop)}
              size="sm"
              variant={loop ? "soft" : "quiet"}
            >
              <Repeat className="size-4" />
              {loop ? t("循环·开") : t("循环")}
            </Button>
            <Button disabled={index < 0 || index >= shown.length - 1} onClick={() => step(1)} size="sm" variant="quiet">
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
          <p className="mt-3 text-center text-[11px] opacity-60">
            {playing ? t("正在听") : t("已暂停")}
          </p>
        </div>
      </section>
    </div>
  );
}
