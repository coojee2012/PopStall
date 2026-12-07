import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, FolderOpen, ImageDown, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFolder, toolImageShrink } from "../../lib/api";
import { formatBytes, messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { ImageShrinkResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

const EDGES = [1280, 1600, 1920, 2560];
const QUALITIES = [80, 85, 90, 95];

export function ImageShrink() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [maxEdge, setMaxEdge] = useState(1600);
  const [quality, setQuality] = useState(85);
  const [result, setResult] = useState<ImageShrinkResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择要瘦身的图片文件夹"));
      if (!picked) {
        return;
      }
      setInput(picked.path);
      setLabel(picked.label);
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const run = async () => {
    if (!input) {
      setError(t("先选择文件夹。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolImageShrink(input, maxEdge, quality);
      setResult(next);
      toast(
        next.failed > 0
          ? t("处理了 {n} 张图片，{failed} 张失败", { n: next.scanned, failed: next.failed })
          : t("已处理 {n} 张图片", { n: next.scanned }),
        next.failed > 0 ? "warn" : "ok",
      );
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const open = async () => {
    if (!result) {
      return;
    }
    try {
      await openPath(result.output);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const saved = result ? Math.max(0, result.beforeBytes - result.afterBytes) : 0;

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("图片瘦身")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("批量缩小过大的图片并重新压缩，输出到新的文件夹，原图不会被覆盖。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("默认输出到源文件夹旁的「整理」文件夹；不可写时退回应用数据目录。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。选择文件夹和处理图片请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择文件夹和参数")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择文件夹")}
          </Button>
          <label className="flex items-center gap-1.5 text-[11px] text-muted">
            {t("最长边")}
            <select
              value={maxEdge}
              disabled={!canRun || busy}
              onChange={(event) => setMaxEdge(Number(event.target.value))}
              className="focus-ring min-touch rounded-full border border-line bg-card px-2.5 py-1.5 text-[11px] text-ink"
            >
              {EDGES.map((edge) => (
                <option key={edge} value={edge}>{edge} px</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-[11px] text-muted">
            {t("质量")}
            <select
              value={quality}
              disabled={!canRun || busy}
              onChange={(event) => setQuality(Number(event.target.value))}
              className="focus-ring min-touch rounded-full border border-line bg-card px-2.5 py-1.5 text-[11px] text-ink"
            >
              {QUALITIES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
        </div>
        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label || t("已选")}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
          </p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">
            {t("支持 jpg、png、webp；质量参数主要用于 jpg。")}
          </p>
        )}
        <div className="mt-4">
          <Button size="sm" disabled={!canRun || !input || busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <ImageDown className="size-3.5" />}
            {busy ? t("正在处理…") : t("开始瘦身")}
          </Button>
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
          {localizeBackendText(error)}
        </p>
      ) : null}

      {result ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("处理结果")}</p>
            <p className="text-[12px] text-pine">
              {t("省下 {size}", { size: formatBytes(saved) })}
            </p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("处理 {n} 张", { n: result.scanned })}
            </span>
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("缩小 {n} 张", { n: result.shrunk })}
            </span>
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("保留原样 {n} 张", { n: result.copied })}
            </span>
            {result.failed > 0 ? (
              <span className="rounded-full bg-clay px-2.5 py-1 text-ember-dark">
                {t("失败 {n} 张", { n: result.failed })}
              </span>
            ) : null}
          </div>
          <dl className="mt-3 grid gap-1 text-[11px] leading-5">
            <div className="flex min-w-0 gap-2">
              <dt className="shrink-0 text-soft">{t("处理前")}</dt>
              <dd className="text-muted">{formatBytes(result.beforeBytes)}</dd>
            </div>
            <div className="flex min-w-0 gap-2">
              <dt className="shrink-0 text-soft">{t("处理后")}</dt>
              <dd className="text-muted">{formatBytes(result.afterBytes)}</dd>
            </div>
            <div className="flex min-w-0 gap-2">
              <dt className="shrink-0 text-soft">{t("输出目录")}</dt>
              <dd className="min-w-0 flex-1 break-all text-muted">{result.output}</dd>
            </div>
          </dl>
          {result.truncated ? (
            <p className="mt-2 rounded-xl bg-clay px-3 py-2 text-[11px] leading-5 text-ember-dark">
              {t("图片太多，只处理了前 500 张。")}
            </p>
          ) : null}
          {result.errors.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-1 text-[11px] leading-5 text-ember-dark">
              {result.errors.map((item) => (
                <li key={item} className="break-all">{localizeBackendText(item)}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="quiet" size="sm" onClick={() => void open()}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开输出目录")}
            </Button>
            <span className="text-[10px] leading-5 text-soft">
              {t("如果压缩后反而更大，会保留原图副本。")}
            </span>
          </div>
        </section>
      ) : null}
    </div>
  );
}
