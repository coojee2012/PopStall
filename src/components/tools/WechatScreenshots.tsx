import { convertFileSrc } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowUp,
  ExternalLink,
  FileText,
  FolderOpen,
  GripVertical,
  ImageOff,
  LoaderCircle,
  Play,
} from "lucide-react";
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { localizeBackendText, t } from "../../i18n";
import {
  pickFolder,
  pickImageFile,
  toolWechatBuild,
  toolWechatPlan,
} from "../../lib/api";
import { usePlatform } from "../../lib/platform";
import { cn } from "../../lib/utils";
import { recognizeChatTimes } from "../../lib/wechat-ocr";
import type { BuildResult, ScreenshotPlan } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

const PER_PAGE_OPTIONS = [1, 2, 4, 6, 9];

type Busy = "plan" | "build" | null;

export function WechatScreenshots() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [sortMode, setSortMode] = useState<"ocr" | "name">("ocr");
  const [perPage, setPerPage] = useState(4);
  const [plan, setPlan] = useState<ScreenshotPlan | null>(null);
  const [result, setResult] = useState<BuildResult | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [stage, setStage] = useState<"setup" | "preview">("setup");

  const reset = () => {
    setPlan(null);
    setResult(null);
    setError("");
    setStage("setup");
  };

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder();
      if (!picked) {
        return;
      }
      setInput(picked.path);
      setLabel(picked.label);
      reset();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const chooseFile = async () => {
    try {
      const path = await pickImageFile();
      if (!path) {
        return;
      }
      setInput(path);
      setLabel(path.split(/[/\\]/).filter(Boolean).pop() ?? path);
      reset();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const preview = async () => {
    if (!input) {
      setError(t("先选择图片文件夹或截图文件。"));
      return;
    }
    setBusy("plan");
    setError("");
    setProgress("");
    try {
      const next = await toolWechatPlan(input);
      if (sortMode === "ocr") {
        setProgress(t("正在识别聊天时间…"));
        const { results: times, engine } = await recognizeChatTimes(
          input,
          (done, total, name) => setProgress(t("正在识别 {done}/{total} · {name}", { done, total, name })),
        );
        const entries = next.entries
          .map((entry) => {
            const ocr = times.get(entry.path);
            return {
              ...entry,
              time: ocr?.time ?? null,
              ocrText: ocr?.text ?? "",
              ocrError: ocr?.error ?? "",
            };
          })
          .sort((a, b) => compareTime(a.time, b.time) || a.order - b.order)
          .map((entry, index) => ({ ...entry, order: index + 1 }));
        const recognized = entries.filter((entry) => entry.time).length;
        const withText = entries.filter((entry) => entry.ocrText).length;
        const failed = entries.filter((entry) => entry.ocrError);
        const diagnosis = failed.length > 0
          ? t("{n} 张读取失败：{detail}", { n: failed.length, detail: failed[0].ocrError })
          : recognized === 0 && withText > 0
            ? t("OCR 读到了 {n}/{total} 张的文字，但没匹配到聊天时间；点开卡片可看识别原文。", { n: withText, total: entries.length })
            : "";
        setPlan({
          ...next,
          entries,
          byTime: recognized > 0,
          note: (recognized > 0
            ? t("{engine} 已识别 {n}/{total} 张的时间，按时间升序；未识别的放在最后。同一张有多个时间时取最早的一条。", { engine, n: recognized, total: entries.length })
            : t("{engine} 没有识别到聊天时间，已按文件名自然序排列。", { engine })) + (diagnosis ? ` ${diagnosis}` : ""),
        });
      } else {
        setPlan(next);
      }
      setResult(null);
      setStage("preview");
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(null);
      setProgress("");
    }
  };

  const build = async () => {
    if (!input) {
      setError(t("先选择图片文件夹或截图文件。"));
      return;
    }
    setBusy("build");
    setError("");
    try {
      let output = "";
      if (platform === "desktop") {
        const chosen = await save({
          defaultPath: `${label || "微信截图"}-整理.docx`,
          filters: [{ name: t("Word 文档"), extensions: ["docx"] }],
        });
        if (!chosen) {
          setBusy(null);
          return;
        }
        output = chosen;
      }
      // Reuse the preview order so the generated Word matches what the user saw.
      const order = plan?.entries.map((entry) => entry.name);
      setResult(await toolWechatBuild(input, output, perPage, order));
      toast(t("Word 文档已生成"));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(null);
    }
  };

  const openResult = async () => {
    if (!result) {
      return;
    }
    try {
      await openPath(result.output);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const reorder = (from: number, to: number) => {
    setPlan((current) => {
      if (!current || from === to || from < 0 || to < 0 || from >= current.entries.length || to >= current.entries.length) {
        return current;
      }
      const entries = [...current.entries];
      const [moved] = entries.splice(from, 1);
      entries.splice(to, 0, moved);
      return {
        ...current,
        entries: entries.map((entry, index) => ({ ...entry, order: index + 1 })),
      };
    });
  };

  if (stage === "preview" && plan) {
    return (
      <PreviewStage
        plan={plan}
        onReorder={reorder}
        perPage={perPage}
        onPerPage={setPerPage}
        busy={busy}
        progress={progress}
        error={error}
        result={result}
        onBack={() => setStage("setup")}
        onBuild={() => void build()}
        onOpenResult={() => void openResult()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("微信截图整理")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("从文件夹或 Word 文档里取出截图，识别聊天时间排序，再排成每页多张的 Word。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。选文件、排序和生成 Word 请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("第一步 · 选来源")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy !== null} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择图片文件夹")}
          </Button>
          {platform !== "android" ? (
            <Button variant="quiet" size="sm" disabled={!canRun || busy !== null} onClick={() => void chooseFile()}>
              <FileText className="size-3.5" strokeWidth={1.75} />
              {t("选择 .doc / .docx / 图片")}
            </Button>
          ) : null}
        </div>
        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label || t("已选")}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
          </p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">
            {t("也可以先用原来的脚本导出 001.jpg、002.jpg，再改名插队调顺序。")}
          </p>
        )}
      </section>

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("第二步 · 排序与版式")}</p>
        <div className="mt-3 flex flex-col gap-4">
          <div>
            <p className="mb-2 text-[12px] text-muted">{t("排序方式")}</p>
            <div className="inline-flex max-w-full flex-wrap gap-1 rounded-full border border-line bg-sidebar p-1">
              <ModeButton active={sortMode === "ocr"} onClick={() => { setSortMode("ocr"); reset(); }}>
                {t("按聊天时间")}
              </ModeButton>
              <ModeButton active={sortMode === "name"} onClick={() => { setSortMode("name"); reset(); }}>
                {t("按文件名")}
              </ModeButton>
            </div>
            <p className="mt-2 text-[11px] leading-5 text-soft">
              {sortMode === "ocr"
                ? t("使用各平台原生 OCR 识别截图时间（macOS Vision / Windows OCR / Android ML Kit），无需下载模型。")
                : t("按 001 < 001a < 002 的自然顺序，适合已经手工调过序的目录。")}
            </p>
          </div>
          <div>
            <p className="mb-2 text-[12px] text-muted">{t("每页张数")}</p>
            <div className="flex flex-wrap gap-1.5">
              {PER_PAGE_OPTIONS.map((count) => (
                <PageButton key={count} count={count} active={perPage === count} onClick={() => setPerPage(count)} />
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={!canRun || !input || busy !== null} onClick={() => void preview()}>
              {busy === "plan" ? <LoaderCircle className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
              {busy === "plan" ? progress || t("正在识别") : t("预览排序")}
            </Button>
          </div>
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
          {localizeBackendText(error)}
        </p>
      ) : null}
    </div>
  );
}

type PreviewStageProps = {
  plan: ScreenshotPlan;
  onReorder: (from: number, to: number) => void;
  perPage: number;
  onPerPage: (count: number) => void;
  busy: Busy;
  progress: string;
  error: string;
  result: BuildResult | null;
  onBack: () => void;
  onBuild: () => void;
  onOpenResult: () => void;
};

type DragState = {
  index: number;
  startX: number;
  startY: number;
  active: boolean;
};

function PreviewStage({
  plan,
  onReorder,
  perPage,
  onPerPage,
  busy,
  progress,
  error,
  result,
  onBack,
  onBuild,
  onOpenResult,
}: PreviewStageProps) {
  const drag = useRef<DragState | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const moveDrag = (event: ReactPointerEvent<HTMLLIElement>) => {
    const state = drag.current;
    if (!state) return;
    if (!state.active) {
      if (Math.hypot(event.clientX - state.startX, event.clientY - state.startY) < 8) return;
      state.active = true;
      setDragging(state.index);
    }
    const target = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-card-index]");
    const next = target ? Number(target.dataset.cardIndex) : Number.NaN;
    if (Number.isInteger(next) && next !== state.index) {
      onReorder(state.index, next);
      state.index = next;
      setOver(next);
    } else {
      setOver(null);
    }
  };

  const endDrag = () => {
    drag.current = null;
    setDragging(null);
    setOver(null);
  };

  return (
    <section className="fixed inset-0 z-50 flex flex-col bg-paper">
      <header className="safe-top flex shrink-0 items-center gap-2 border-b border-line bg-card px-3 py-2 sm:px-5 sm:py-3">
        <button
          type="button"
          onClick={onBack}
          className="focus-ring min-touch inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs text-muted transition hover:text-ink"
        >
          <ArrowLeft className="size-3.5" strokeWidth={1.75} />
          {t("返回设置")}
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[13px] font-medium sm:text-[15px]">
            {t("排序预览")}
            <span className="ml-2 font-normal text-muted">{t("共 {n} 张", { n: plan.count })}</span>
          </h2>
          <p className="truncate text-[11px] text-soft">{t("拖动图片调整顺序，或点箭头微调")}</p>
        </div>
        {plan.byTime ? (
          <span className="hidden shrink-0 rounded-full bg-moss px-2.5 py-1 text-[11px] text-pine sm:inline">
            {t("已按时间排序")}
          </span>
        ) : null}
      </header>

      <div className="plaza-scroll min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-5 sm:py-4">
        <p className="mb-3 text-[12px] leading-5 text-muted">{localizeBackendText(plan.note)}</p>
        {error ? (
          <p role="alert" className="mb-3 rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
            {localizeBackendText(error)}
          </p>
        ) : null}
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {plan.entries.map((entry, index) => (
            <li
              key={entry.path}
              data-card-index={index}
              onPointerDown={(event) => {
                if (busy !== null) return;
                const fromHandle = !!(event.target as HTMLElement).closest("[data-drag-handle]");
                // Touch drags start only from the handle so the grid stays scrollable.
                if (event.pointerType === "touch" && !fromHandle) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = { index, startX: event.clientX, startY: event.clientY, active: false };
              }}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className={cn(
                "relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card touch-pan-y transition",
                dragging === index ? "z-10 border-ember opacity-80 shadow-lg" : "border-line",
                over === index && dragging !== index ? "border-ember/60" : "",
              )}
            >
              <div className="relative h-32 w-full overflow-hidden bg-sidebar sm:h-40">
                <Thumb path={entry.path} />
                <span className="absolute left-1.5 top-1.5 rounded-md bg-ink/75 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-white">
                  {entry.order}
                </span>
                <span
                  data-drag-handle
                  title={t("拖动排序")}
                  aria-label={t("拖动排序")}
                  className="absolute right-1.5 top-1.5 grid size-7 cursor-grab touch-none place-items-center rounded-md bg-ink/70 text-white active:cursor-grabbing"
                >
                  <GripVertical className="size-4" strokeWidth={1.75} />
                </span>
              </div>
              <div className="flex min-w-0 items-center gap-0.5 px-1.5 py-1">
                <span className="min-w-0 flex-1 truncate text-[11px] text-muted" title={entry.name}>
                  {entry.name}
                </span>
                <ArrowButton
                  label={t("上移")}
                  disabled={index === 0 || busy !== null}
                  onClick={() => onReorder(index, index - 1)}
                >
                  <ArrowUp className="size-3.5" strokeWidth={1.75} />
                </ArrowButton>
                <ArrowButton
                  label={t("下移")}
                  disabled={index === plan.entries.length - 1 || busy !== null}
                  onClick={() => onReorder(index, index + 1)}
                >
                  <ArrowDown className="size-3.5" strokeWidth={1.75} />
                </ArrowButton>
              </div>
              <div className="px-1.5 pb-1">
                <p className={cn("truncate text-[10px]", entry.time ? "text-pine" : "text-soft")}>
                  {entry.time ?? (entry.ocrError ? t("读取失败") : t("未识别"))}
                </p>
                {entry.ocrText ? (
                  <p className="truncate text-[10px] italic text-soft" title={entry.ocrText}>
                    {entry.ocrText}
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </div>

      <footer className="shrink-0 border-t border-line bg-card px-3 py-2.5 sm:px-5 sm:py-3">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-[11px] text-muted">{t("每页张数")}</span>
            <div className="flex flex-wrap gap-1">
              {PER_PAGE_OPTIONS.map((count) => (
                <PageButton key={count} count={count} active={perPage === count} onClick={() => onPerPage(count)} compact />
              ))}
            </div>
          </div>
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
            {result ? (
              <span className="min-w-0 truncate text-[11px] text-pine">
                {t("已生成 {n} 张 · 共 {p} 页", { n: result.count, p: result.pages })}
                <button type="button" onClick={onOpenResult} className="ml-2 inline-flex items-center gap-1 underline underline-offset-2">
                  <ExternalLink className="size-3" strokeWidth={1.75} />
                  {t("打开 Word 文档")}
                </button>
              </span>
            ) : null}
            <Button size="sm" disabled={busy !== null} onClick={onBuild}>
              {busy === "build" ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <ArrowDownToLine className="size-3.5" />
              )}
              {busy === "build" ? progress || t("正在生成") : t("生成 Word")}
            </Button>
          </div>
        </div>
      </footer>
    </section>
  );
}

function Thumb({ path }: { path: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="grid h-full w-full place-items-center text-soft">
        <ImageOff className="size-5" strokeWidth={1.5} />
      </div>
    );
  }
  return (
    <img
      src={convertFileSrc(path)}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
      className="h-full w-full object-contain"
    />
  );
}

function ArrowButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onClick}
      className="focus-ring grid size-6 shrink-0 place-items-center rounded-md text-soft transition hover:bg-sidebar hover:text-ink disabled:opacity-25"
    >
      {children}
    </button>
  );
}

function PageButton({
  count,
  active,
  onClick,
  compact = false,
}: {
  count: number;
  active: boolean;
  onClick: () => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "focus-ring min-touch rounded-full border px-3 py-1 text-[12px] transition",
        compact ? "px-2.5 py-0.5" : "",
        active
          ? "border-ember/40 bg-ember/10 font-medium text-ember-dark"
          : "border-line bg-card text-muted hover:text-ink",
      )}
    >
      {t("{n} 张图", { n: count })}
    </button>
  );
}

function ModeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "focus-ring min-touch rounded-full px-3 py-1 text-[12px] transition",
        active ? "bg-card font-medium text-ink shadow-[0_1px_2px_rgba(28,25,23,0.08)]" : "text-muted hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

function compareTime(a: string | null | undefined, b: string | null | undefined): number {
  if (a && b) return a.localeCompare(b);
  if (a) return -1;
  if (b) return 1;
  return 0;
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
