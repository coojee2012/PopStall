import { Download, Music2, Repeat, SkipBack, SkipForward } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import SpotlightCard from "../../components/bits/SpotlightCard";
import { Button } from "../../components/ui/button";
import { cn } from "../../lib/utils";
import { t } from "../i18n";
import { displayName, formatSize } from "../lib/catalog";
import { isTypingTarget } from "../lib/download";
import {
  isAbortError,
  isAndroidWebView,
  mediaMimeFromPath,
  playElement,
  playHttpSource,
  warmMediaCache,
} from "../lib/playback";
import { useReader } from "../store";
import { MediaRow, MediaShell } from "./MediaShell";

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
  const selected = index >= 0 ? shown[index] : null;

  const step = (delta: number) => {
    if (shown.length === 0) return;
    const next = index < 0 ? 0 : (index + delta + shown.length) % shown.length;
    const item = shown[next];
    if (item) void open(item);
  };

  async function open(item: (typeof shown)[number]): Promise<void> {
    const token = ++tokenRef.current;
    setSelectedPath(item.path);
    setPlaying(false);
    setStatus(t("正在打开"));
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }

    // Let React own `src` first; setting element.src and setAudioUrl in the same
    // tick aborts play() on desktop ("The operation was aborted").
    setAudioUrl(item.path);
    setStatus(t("正在接通"));
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
    });
    if (token !== tokenRef.current) return;
    const audio = audioRef.current;
    if (!audio) {
      setStatus(t("播不了"));
      return;
    }

    try {
      await playHttpSource(audio, item.path);
      if (token === tokenRef.current) setStatus(t("正在听"));
    } catch (first) {
      if (token !== tokenRef.current) return;
      // Abort after retry still means the resource is usually loaded; native controls work.
      if (isAbortError(first)) {
        setStatus(t("准备好了"));
        return;
      }
      setStatus(t("直连播不了，改缓冲整段…"));
      try {
        const warmed = await warmMediaCache(item.path);
        if (token !== tokenRef.current) return;
        if (isAndroidWebView()) {
          setAudioUrl(item.path);
          await playHttpSource(audio, item.path);
          if (token === tokenRef.current) setStatus(t("正在听"));
          return;
        }
        const mime = mediaMimeFromPath(item.path, warmed.mime);
        const blob = new Blob([warmed.buffer], { type: mime });
        const url = URL.createObjectURL(blob);
        urlRef.current = url;
        setAudioUrl(url);
        await new Promise<void>((resolve) => {
          window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
        });
        if (token !== tokenRef.current) return;
        const el = audioRef.current;
        if (!el) throw new Error("no audio element");
        await playElement(el);
        if (token === tokenRef.current) setStatus(t("正在听"));
      } catch (error) {
        if (token !== tokenRef.current) return;
        if (isAbortError(error)) {
          setStatus(t("准备好了"));
          return;
        }
        const detail =
          (error instanceof Error && error.message) ||
          (first instanceof Error && first.message) ||
          "";
        setStatus(detail ? `${t("播不了")} · ${detail}` : t("播不了"));
      }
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

  return (
    <MediaShell
      hint={t("点一首听；下载会弹出系统保存位置。")}
      icon={<Music2 className="size-4 shrink-0 opacity-70" />}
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
      placeholder={t("找曲目")}
      playing={playing}
      query={query}
      stage={
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-5 md:p-8">
          <SpotlightCard
            className="w-full max-w-xl rounded-[1.75rem] border border-current/10 bg-white/45 p-6 shadow-[0_24px_60px_rgba(36,25,16,0.08)] backdrop-blur-md"
            size={280}
            spotlightColor="rgba(180, 83, 9, 0.18)"
          >
            <div className="relative">
              <div
                aria-hidden
                className={cn(
                  "pointer-events-none absolute left-1/2 top-2 h-28 w-28 -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(180,83,9,0.2),transparent_70%)] blur-xl",
                  playing && "reader-playing-glow",
                )}
              />
              <p className="relative text-center text-[11px] tracking-wide opacity-55">{status}</p>
              <p className="relative mt-2 truncate text-center font-serif text-[1.35rem] font-medium tracking-tight">
                {selected ? displayName(selected.title, 48) : t("选一首")}
              </p>
              <p className="relative mt-1 text-center text-[11px] opacity-55">
                {selected ? formatSize(selected.size) : "—"}
              </p>
              <audio
                className="relative mt-5 w-full"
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
              <div className="relative mt-5 flex flex-wrap items-center justify-center gap-2">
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
              <p className="relative mt-4 text-center text-[11px] opacity-55">
                {playing ? t("正在听") : t("已暂停")}
              </p>
            </div>
          </SpotlightCard>
        </div>
      }
    />
  );
}
