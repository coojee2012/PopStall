import { openPath } from "@tauri-apps/plugin-opener";
import {
  ExternalLink,
  FileStack,
  FolderOpen,
  Images,
  ListOrdered,
  LoaderCircle,
  Scissors,
} from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import {
  pickFile,
  pickFolder,
  toolPdfImages,
  toolPdfMerge,
  toolPdfOrganize,
  toolPdfSplit,
} from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type {
  PdfImagesResult,
  PdfMergeResult,
  PdfOrganizeResult,
  PdfSplitResult,
} from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

type Mode = "merge" | "split" | "organize" | "images";

const MODES: { id: Mode; label: string; icon: typeof FileStack }[] = [
  { id: "merge", label: "合并 PDF", icon: FileStack },
  { id: "split", label: "按页拆分", icon: Scissors },
  { id: "organize", label: "整理页面", icon: ListOrdered },
  { id: "images", label: "图片转 PDF", icon: Images },
];

export function PdfToolbox() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [mode, setMode] = useState<Mode>("merge");
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [ranges, setRanges] = useState("");
  const [organizePages, setOrganizePages] = useState("");
  const [rotate, setRotate] = useState(0);
  const [mergeResult, setMergeResult] = useState<PdfMergeResult | null>(null);
  const [splitResult, setSplitResult] = useState<PdfSplitResult | null>(null);
  const [organizeResult, setOrganizeResult] = useState<PdfOrganizeResult | null>(null);
  const [imagesResult, setImagesResult] = useState<PdfImagesResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const clearResult = () => {
    setMergeResult(null);
    setSplitResult(null);
    setOrganizeResult(null);
    setImagesResult(null);
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    setError("");
    clearResult();
  };

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(
        mode === "images" ? t("选择图片文件夹") : t("选择包含 PDF 的文件夹"),
      );
      if (!picked) {
        return;
      }
      setInput(picked.path);
      setLabel(picked.label);
      clearResult();
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const choosePdf = async () => {
    try {
      const picked = await pickFile(t("选择 PDF 文件"), ["pdf"]);
      if (!picked) {
        return;
      }
      setInput(picked);
      setLabel(picked.split(/[/\\]/).filter(Boolean).pop() ?? picked);
      clearResult();
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const run = async () => {
    if (!input) {
      setError(
        mode === "split" || mode === "organize"
          ? t("先选择一个 PDF 文件。")
          : t("先选择一个文件夹。"),
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (mode === "merge") {
        const next = await toolPdfMerge([input]);
        setMergeResult(next);
        toast(t("已合并 {n} 个 PDF，共 {p} 页", { n: next.inputs, p: next.pages }), "ok");
      } else if (mode === "split") {
        const next = await toolPdfSplit(input, ranges);
        setSplitResult(next);
        toast(t("已拆成 {n} 个文件，共 {p} 页", { n: next.outputs.length, p: next.pages }), "ok");
      } else if (mode === "organize") {
        const next = await toolPdfOrganize(input, organizePages, rotate);
        setOrganizeResult(next);
        toast(t("已整理为 {p}/{s} 页", { p: next.pages, s: next.sourcePages }), "ok");
      } else {
        const next = await toolPdfImages([input]);
        setImagesResult(next);
        toast(
          next.skipped > 0
            ? t("已生成 {p} 页，跳过 {n} 张", { p: next.pages, n: next.skipped })
            : t("已生成 {p} 页 PDF", { p: next.pages }),
          next.skipped > 0 ? "warn" : "ok",
        );
      }
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const open = async (path: string) => {
    try {
      await openPath(path);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("PDF 工具箱")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("合并 PDF、按页拆成多个文件，或把图片做成 PDF。全部在本机处理，文件不会上传。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("默认输出到源文件夹旁的「整理」文件夹；不可写时退回应用数据目录。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。选择文件和处理 PDF 请在闪摊应用里操作。")}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {MODES.map((item) => {
          const Icon = item.icon;
          const selected = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={busy}
              onClick={() => switchMode(item.id)}
              className={[
                "focus-ring min-touch inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] transition",
                selected
                  ? "border-ember/30 bg-clay text-ember-dark"
                  : "border-line bg-card text-muted hover:text-ink",
              ].join(" ")}
            >
              <Icon className="size-3.5" strokeWidth={1.75} />
              {t(item.label)}
            </button>
          );
        })}
      </div>

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择来源")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {mode === "split" || mode === "organize" ? (
            <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void choosePdf()}>
              <FolderOpen className="size-3.5" strokeWidth={1.75} />
              {t("选择 PDF 文件")}
            </Button>
          ) : (
            <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
              <FolderOpen className="size-3.5" strokeWidth={1.75} />
              {t("选择文件夹")}
            </Button>
          )}
          <Button size="sm" disabled={!canRun || !input || busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileStack className="size-3.5" />}
            {busy ? t("正在处理…") : t("开始处理")}
          </Button>
        </div>

        {mode === "split" ? (
          <label className="mt-3 block text-[11px] text-muted">
            {t("页码范围（留空表示每页一个文件）")}
            <input
              value={ranges}
              disabled={!canRun || busy}
              onChange={(event) => setRanges(event.target.value)}
              placeholder="1-3,5,8-10"
              className="focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink placeholder:text-soft"
            />
          </label>
        ) : null}

        {mode === "organize" ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
            <label className="block text-[11px] text-muted">
              {t("页面顺序（留空保留全部）")}
              <input
                value={organizePages}
                disabled={!canRun || busy}
                onChange={(event) => setOrganizePages(event.target.value)}
                placeholder="3,1,2,5-7"
                className="focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink placeholder:text-soft"
              />
            </label>
            <label className="block text-[11px] text-muted">
              {t("旋转")}
              <select
                value={rotate}
                disabled={!canRun || busy}
                onChange={(event) => setRotate(Number(event.target.value))}
                className="focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink sm:w-36"
              >
                <option value={0}>{t("不旋转")}</option>
                <option value={90}>{t("顺时针 90°")}</option>
                <option value={180}>{t("旋转 180°")}</option>
                <option value={270}>{t("顺时针 270°")}</option>
              </select>
            </label>
          </div>
        ) : null}

        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label || t("已选")}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
          </p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">
            {mode === "merge"
              ? t("文件夹里至少要有两个 PDF；会按文件名顺序合并。")
              : mode === "split"
                ? t("支持按 1-3,5,8-10 这样的页码范围拆分。")
                : mode === "organize"
                  ? t("按填写顺序重排；没写的页面会被删除；可同时旋转保留的页面。")
                  : t("支持 jpg、png、webp；图片会按原始像素尺寸成页。")}
          </p>
        )}
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
          {localizeBackendText(error)}
        </p>
      ) : null}

      {mergeResult ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[11px] font-medium tracking-wide text-ember">{t("合并结果")}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("合并 {n} 个文件", { n: mergeResult.inputs })}
            </span>
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("共 {n} 页", { n: mergeResult.pages })}
            </span>
          </div>
          <p className="mt-3 break-all text-[11px] leading-5 text-muted">{mergeResult.output}</p>
          <div className="mt-3">
            <Button variant="quiet" size="sm" onClick={() => void open(mergeResult.output)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开合并结果")}
            </Button>
          </div>
        </section>
      ) : null}

      {splitResult ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("拆分结果")}</p>
            <p className="text-[12px] text-pine">{t("共 {n} 页", { n: splitResult.pages })}</p>
          </div>
          <ul className="mt-3 flex flex-col gap-1 text-[11px] leading-5 text-muted">
            {splitResult.outputs.map((item) => (
              <li key={item.output} className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 break-all">{item.name}</span>
                <span className="shrink-0 text-soft">{t("{n} 页", { n: item.pages })}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3">
            <Button variant="quiet" size="sm" onClick={() => void open(splitResult.output)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开输出目录")}
            </Button>
          </div>
        </section>
      ) : null}

      {organizeResult ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("整理结果")}</p>
            <p className="text-[12px] text-pine">
              {t("保留 {p}/{s} 页", { p: organizeResult.pages, s: organizeResult.sourcePages })}
            </p>
          </div>
          <p className="mt-3 break-all text-[11px] leading-5 text-muted">{organizeResult.output}</p>
          <div className="mt-3">
            <Button variant="quiet" size="sm" onClick={() => void open(organizeResult.output)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开整理后的 PDF")}
            </Button>
          </div>
        </section>
      ) : null}

      {imagesResult ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("图片转 PDF 结果")}</p>
            <p className="text-[12px] text-pine">{t("共 {n} 页", { n: imagesResult.pages })}</p>
          </div>
          {imagesResult.skipped > 0 ? (
            <p className="mt-2 rounded-xl bg-clay px-3 py-2 text-[11px] leading-5 text-ember-dark">
              {t("跳过 {n} 张无法读取的图片。", { n: imagesResult.skipped })}
            </p>
          ) : null}
          <p className="mt-3 break-all text-[11px] leading-5 text-muted">{imagesResult.output}</p>
          {imagesResult.errors.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-1 text-[11px] leading-5 text-ember-dark">
              {imagesResult.errors.map((item) => (
                <li key={item} className="break-all">{localizeBackendText(item)}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3">
            <Button variant="quiet" size="sm" onClick={() => void open(imagesResult.output)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开 PDF")}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
