import { localizeBackendText, t, useI18n } from "./i18n";
import {
  ArrowDownToLine,
  Footprints,
  Languages,
  MessageCircle,
  Plus,
  Search,
  Share2,
  Star,
  Store,
  Ticket,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useKept } from "./lib/memory";
import { usePlatform } from "./lib/platform";
import { PlazaView } from "./components/directory/PlazaView";
import { ToolsDesk } from "./components/tools/ToolsDesk";
import { DownloadsPanel } from "./components/tools/DownloadsPanel";
import { CodeDialog } from "./components/studio/CodeDialog";
import { HelperDesk } from "./components/studio/HelperDesk";
import { HostPanel } from "./components/studio/HostPanel";
import { MyStallCard } from "./components/studio/MyStallCard";
import { RouteBanner } from "./components/studio/RouteBanner";
import { StageView } from "./components/studio/StageView";
import { StatusCapsule } from "./components/studio/StatusCapsule";
import { TalkRoom } from "./components/talk/TalkRoom";
import { ToastHost } from "./components/ui/toast";
import { AppShell } from "./components/shell/AppShell";
import {
  OpeningSplash,
  shouldShowOpeningSplash,
} from "./components/splash/OpeningSplash";
import { usePlazaStore, startPlaza } from "./stores/plaza";
import { startRoute } from "./stores/route";
import { startTalk, useTalkStore } from "./stores/talk";
import { restoreHelperFromPref } from "./lib/helperPref";
import { startAndroidStageBridge, useSession } from "./stores/session";
import { useDownloadsStore } from "./stores/downloads";
import { cn } from "./lib/utils";

type Desk = "market" | "kept" | "trail" | "talk" | "help" | "tools" | "downloads" | "stall";
type NavDesk = Exclude<Desk, "stall">;

export default function App() {
  const error = useSession((state) => state.error);
  const stage = useSession((state) => state.stage);
  const host = useSession((state) => state.host);
  const { mode, setMode, locale } = useI18n();
  const platform = usePlatform();
  const isDesktop = platform === "desktop";
  const [desk, setDesk] = useState<Desk>("market");
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [codeOpen, setCodeOpen] = useState(false);
  const [splash, setSplash] = useState(() => shouldShowOpeningSplash());
  const composing = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => startPlaza(), []);
  useEffect(() => startRoute(), []);
  useEffect(() => startTalk(), []);
  useEffect(() => startAndroidStageBridge(), []);
  useEffect(() => { void useDownloadsStore.getState().startListening(); }, []);
  useEffect(() => {
    void restoreHelperFromPref();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      if (
        event.key === "/" &&
        isDesktop &&
        !typing &&
        !codeOpen &&
        desk !== "stall" &&
        desk !== "talk" &&
        desk !== "help" &&
        desk !== "tools" &&
        desk !== "downloads"
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [codeOpen, desk, isDesktop]);

  const browsing = desk === "market" || desk === "kept" || desk === "trail";

  const navigation = (
    <>
      <NavButton
        active={desk === "market"}
        icon={<Store className="size-4" strokeWidth={1.5} />}
        label={t("广场")}
        onClick={() => setDesk("market")}
      />
      <NavButton
        active={desk === "kept"}
        icon={<Star className="size-4" strokeWidth={1.5} />}
        label={t("常去")}
        count={<KeptBadge />}
        onClick={() => setDesk("kept")}
      />
      <NavButton
        active={desk === "trail"}
        icon={<Footprints className="size-4" strokeWidth={1.5} />}
        label={t("足迹")}
        count={<TrailBadge />}
        onClick={() => setDesk("trail")}
      />
      <NavButton
        active={desk === "talk"}
        icon={<MessageCircle className="size-4" strokeWidth={1.5} />}
        label={t("夜谈")}
        count={<TalkBadge active={desk === "talk"} />}
        onClick={() => setDesk("talk")}
      />
      <NavButton
        active={desk === "help"}
        icon={<Share2 className="size-4" strokeWidth={1.5} />}
        label={t("互助")}
        onClick={() => setDesk("help")}
      />
      <NavButton
        active={desk === "tools"}
        icon={<Wrench className="size-4" strokeWidth={1.5} />}
        label={t("工具")}
        onClick={() => setDesk("tools")}
      />
      <NavButton
        active={desk === "downloads"}
        icon={<ArrowDownToLine className="size-4" strokeWidth={1.5} />}
        label={t("下载")}
        count={<DownloadBadge active={desk === "downloads"} />}
        onClick={() => setDesk("downloads")}
      />
    </>
  );

  const bottomNavigation = (
    <div className="grid grid-cols-7 gap-0.5 px-1.5 pt-1.5 pb-1">
      <MobileNavButton
        active={desk === "market"}
        icon={<Store className="size-5" strokeWidth={1.5} />}
        label={t("广场")}
        onClick={() => setDesk("market")}
      />
      <MobileNavButton
        active={desk === "kept"}
        icon={<Star className="size-5" strokeWidth={1.5} />}
        label={t("常去")}
        count={<KeptBadge compact />}
        onClick={() => setDesk("kept")}
      />
      <MobileNavButton
        active={desk === "trail"}
        icon={<Footprints className="size-5" strokeWidth={1.5} />}
        label={t("足迹")}
        count={<TrailBadge compact />}
        onClick={() => setDesk("trail")}
      />
      <MobileNavButton
        active={desk === "talk"}
        icon={<MessageCircle className="size-5" strokeWidth={1.5} />}
        label={t("夜谈")}
        count={<TalkBadge active={desk === "talk"} compact />}
        onClick={() => setDesk("talk")}
      />
      <MobileNavButton
        active={desk === "help"}
        icon={<Share2 className="size-5" strokeWidth={1.5} />}
        label={t("互助")}
        onClick={() => setDesk("help")}
      />
      <MobileNavButton
        active={desk === "tools"}
        icon={<Wrench className="size-5" strokeWidth={1.5} />}
        label={t("工具")}
        onClick={() => setDesk("tools")}
      />
      <MobileNavButton
        active={desk === "downloads"}
        icon={<ArrowDownToLine className="size-5" strokeWidth={1.5} />}
        label={t("下载")}
        count={<DownloadBadge active={desk === "downloads"} compact />}
        onClick={() => setDesk("downloads")}
      />
    </div>
  );

  const sidebarFooter = (
    <>
      <MyStallCard active={desk === "stall"} onOpen={() => setDesk("stall")} />
      <button
        type="button"
        onClick={() => setCodeOpen(true)}
        className="focus-ring min-touch inline-flex items-center gap-2 rounded-xl px-2.5 py-2 text-[12px] text-muted transition hover:bg-card hover:text-ink"
      >
        <Ticket className="size-3.5" strokeWidth={1.5} />
        {t("有分享码")}
      </button>
    </>
  );

  const header = (
    <div className="flex min-h-14 flex-wrap items-center gap-2 px-3 py-2 sm:flex-nowrap sm:px-5 sm:py-0">
      <div className="flex shrink-0 items-center gap-2.5">
        <span className="grid size-8 place-items-center rounded-xl border border-line bg-sidebar text-[13px] font-semibold tracking-tight text-ember">
          {t("摊")}
        </span>
        <h1 className="text-[15px] font-semibold tracking-tight">{t("闪摊")}</h1>
      </div>

      {browsing ? (
        <label className="relative order-3 w-full min-w-0 sm:order-none sm:mx-auto sm:w-full sm:max-w-md xl:max-w-xl 2xl:max-w-2xl">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-soft" strokeWidth={1.75} />
          <input
            ref={searchRef}
            value={draft}
            onChange={(event) => {
              const value = event.target.value;
              setDraft(value);
              if (!composing.current) {
                setQuery(value);
              }
            }}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={(event) => {
              composing.current = false;
              setQuery(event.currentTarget.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setDraft("");
                setQuery("");
                event.currentTarget.blur();
              }
            }}
            placeholder={t("搜索摊名、一句话或标签")}
            aria-label={t("搜索摊名、一句话或标签")}
            className="focus-ring min-touch w-full rounded-full border border-line bg-sidebar py-2 pr-12 pl-10 text-[13px] outline-none transition placeholder:text-soft focus:border-line-strong focus:bg-card"
          />
          {draft ? (
            <button
              type="button"
              aria-label={t("清空搜索")}
              onClick={() => {
                setDraft("");
                setQuery("");
                searchRef.current?.focus();
              }}
              className="focus-ring min-touch absolute top-1/2 right-1.5 grid -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-card"
            >
              <X className="size-4" strokeWidth={1.75} />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded-md border border-line bg-card px-1.5 font-mono text-[10px] text-soft sm:inline">
              /
            </kbd>
          )}
        </label>
      ) : (
        <p className="mx-auto min-w-0 truncate text-center text-[15px] font-medium text-muted">
          {desk === "stall" ? t("摆摊") : desk === "talk" ? t("夜谈") : desk === "tools" ? t("工具") : desk === "downloads" ? t("下载") : t("互助")}
        </p>
      )}

      <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => setMode(mode === "auto" ? "zh" : mode === "zh" ? "en" : "auto")}
          title={t(mode === "auto" ? "语言：跟随系统" : mode === "zh" ? "语言：中文" : "语言：English")}
          aria-label={t(mode === "auto" ? "语言：跟随系统" : mode === "zh" ? "语言：中文" : "语言：English")}
          className="focus-ring min-touch grid shrink-0 place-items-center rounded-full text-muted transition hover:bg-card hover:text-ink"
        >
          <Languages className="size-4" strokeWidth={1.75} />
          <span className="sr-only">{mode === "auto" ? locale.toUpperCase() : mode.toUpperCase()}</span>
        </button>
        <div className="min-w-0 shrink-0">
          <StatusCapsule />
        </div>
        <button
          type="button"
          onClick={() => setDesk("stall")}
          className="focus-ring min-touch inline-flex items-center gap-1.5 rounded-full bg-ember px-3 text-[12px] font-medium text-white shadow-[0_8px_18px_rgba(180,83,9,0.2)] transition hover:bg-ember-dark"
        >
          <Plus className="size-4" strokeWidth={2} />
          <span className="hidden sm:inline">{t("我要摆摊")}</span>
          <span className="sm:hidden">{t("摆摊")}</span>
        </button>
      </div>
    </div>
  );

  const banner = (
    <>
      {platform === "browser" ? (
        <p className="px-4 py-2 text-[13px] leading-6 text-ember-dark sm:px-5">
          {t("这是浏览器预览。选文件夹和真正串门，请在闪摊窗口里操作。")}
        </p>
      ) : null}
      {error ? (
        <p className="px-4 py-2 text-[13px] leading-6 text-ember-dark sm:px-5">{localizeBackendText(error)}</p>
      ) : null}
      {stage ? null : <RouteBanner />}
      <div className="flex items-center gap-2 border-t border-line px-3 py-2 sm:hidden">
        <button
          type="button"
          onClick={() => setDesk("stall")}
          className="focus-ring min-touch flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-sidebar px-3 text-left"
        >
          <Store className="size-4 shrink-0 text-ember" strokeWidth={1.5} />
          <span className="min-w-0">
            <span className="block truncate text-[12px] font-medium text-ink">
              {host ? stallName(host.root) : t("我的摊位")}
            </span>
            <span className="block truncate text-[11px] text-muted">
              {host ? (host.locked ? t("私密营业") : t("营业中")) : t("今晚还没摆摊")}
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => setCodeOpen(true)}
          className="focus-ring min-touch inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-[12px] text-muted"
        >
          <Ticket className="size-4" strokeWidth={1.5} />
          {t("有分享码")}
        </button>
      </div>
    </>
  );

  const body =
    desk === "stall" ? (
      <div className="plaza-scroll min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain bg-paper px-4 py-4 sm:px-6 sm:py-6 xl:px-10 xl:py-8">
        <div className="mx-auto w-full max-w-3xl 2xl:max-w-5xl">
          <HostPanel />
        </div>
      </div>
    ) : desk === "talk" ? (
      <TalkRoom />
    ) : desk === "help" ? (
      <HelperDesk />
    ) : desk === "tools" ? (
      <ToolsDesk />
    ) : desk === "downloads" ? (
      <DownloadsPanel />
    ) : (
      <PlazaView desk={desk} query={query} onOpenStall={() => setDesk("stall")} />
    );

  return (
    <>
      {splash ? <OpeningSplash onDone={() => setSplash(false)} /> : null}
      <div className={cn(!splash && "shell-rise", "h-full min-h-0")}>
        <AppShell
          header={header}
          sidebar={
            <div className="flex min-h-0 flex-col">
              <nav className="flex shrink-0 flex-col gap-0.5 px-3 pt-3 pb-2 xl:px-3">{navigation}</nav>
              <div className="mt-auto flex flex-col gap-1 px-3 pt-4 pb-4 xl:px-3">{sidebarFooter}</div>
            </div>
          }
          mobileNav={bottomNavigation}
          banner={banner}
          overlay={
            <>
              {stage ? <StageView /> : null}
              {codeOpen ? <CodeDialog onClose={() => setCodeOpen(false)} /> : null}
              <ToastHost />
            </>
          }
        >
          {body}
        </AppShell>
      </div>
    </>
  );
}

function NavButton({
  active,
  icon,
  label,
  count,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  count?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(
        "focus-ring min-touch flex h-9 shrink-0 items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] transition",
        active
          ? "bg-card font-medium text-ink shadow-[0_1px_2px_rgba(28,25,23,0.06)] ring-1 ring-line"
          : "text-muted hover:bg-card/70 hover:text-ink",
      )}
    >
      <span className={cn(active ? "text-ember" : "text-soft")}>{icon}</span>
      <span>{label}</span>
      {count ? <span className="ml-auto">{count}</span> : null}
    </button>
  );
}

function MobileNavButton({
  active,
  icon,
  label,
  count,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  count?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(
        "focus-ring no-select relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[11px] transition",
        active ? "bg-card font-medium text-ink ring-1 ring-line" : "text-muted",
      )}
    >
      <span className={cn("relative", active ? "text-ember" : "text-soft")}>
        {icon}
        {count ? <span className="absolute -top-1 -right-1.5">{count}</span> : null}
      </span>
      <span>{label}</span>
    </button>
  );
}

function KeptBadge({ compact = false }: { compact?: boolean }) {
  const kept = useKept();
  const stalls = usePlazaStore((state) => state.stalls);
  const pinned = kept.filter((row) => row.pinned);
  if (pinned.length === 0) {
    return null;
  }
  const live = new Set(stalls.map((stall) => stall.endpointId));
  const open = pinned.filter((row) => live.has(row.endpointId)).length;
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-mono text-[11px] text-muted tabular-nums", compact && "size-1.5")}>
      {open > 0 ? <span className="size-1.5 rounded-full bg-pine" /> : null}
      {compact ? null : pinned.length}
    </span>
  );
}

function TrailBadge({ compact = false }: { compact?: boolean }) {
  const kept = useKept();
  const count = kept.filter((row) => row.visits > 0).length;
  if (count === 0) {
    return null;
  }
  return (
    <span className={cn("font-mono text-[11px] text-muted tabular-nums", compact && "size-1.5 rounded-full bg-soft")}>
      {compact ? null : count}
    </span>
  );
}

function TalkBadge({ active, compact = false }: { active: boolean; compact?: boolean }) {
  const count = useTalkStore((state) => state.lines.length);
  const seen = useRef(0);
  if (active) {
    seen.current = count;
  }
  if (active || count <= seen.current) {
    return null;
  }
  return <span className={cn("size-1.5 rounded-full bg-ember", compact && "size-2 ring-2 ring-card")} />;
}

function DownloadBadge({ active, compact = false }: { active: boolean; compact?: boolean }) {
  const count = useDownloadsStore((s) => s.items.filter((it) => it.status === "running" || it.status === "queued" || it.status === "waiting_stall").length);
  if (count === 0) return null;
  if (compact) {
    return <span className="absolute -top-0.5 -right-0.5 grid min-w-[1rem] place-items-center rounded-full bg-clay px-1 text-[9px] font-medium leading-4 text-ember-dark tabular-nums">{count > 99 ? "99+" : count}</span>;
  }
  return (
    <span className={cn("min-w-[1.1rem] rounded-full px-1.5 text-[10px] font-medium leading-[1.15rem] tabular-nums", active ? "bg-ember text-paper" : "bg-clay text-ember-dark")}
      aria-label={t("{n} 个进行中").replace("{n}", String(count))}>
      {count > 99 ? "99+" : count}
    </span>
  );
}

function stallName(root: string) {
  const parts = root.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] || root;
}

export type { Desk, NavDesk };
