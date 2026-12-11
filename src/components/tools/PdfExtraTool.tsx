import { openPath } from "@tauri-apps/plugin-opener";
import { Droplets, ExternalLink, FileImage, LoaderCircle, PenLine, Type } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, toolPdfCompress, toolPdfMark, toolPdfRender } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { PdfCompressResult, PdfMarkResult, PdfRenderResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

type Mode = "render" | "compress" | "mark";

export function PdfExtraTool() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [mode, setMode] = useState<Mode>("render");
  const [input, setInput] = useState("");
  const [format, setFormat] = useState<"jpg" | "png">("jpg");
  const [scale, setScale] = useState("1.5");
  const [quality, setQuality] = useState("60");
  const [markMode, setMarkMode] = useState<"watermark" | "page">("watermark");
  const [markText, setMarkText] = useState("CONFIDENTIAL");
  const [markSize, setMarkSize] = useState("36");
  const [result, setResult] = useState<PdfRenderResult | PdfCompressResult | PdfMarkResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const chooseFile = async () => {
    try {
      const picked = await pickFile(t("选择 PDF 文件"), ["pdf"]);
      if (!picked) return;
      setInput(picked);
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const run = async () => {
    if (!input) {
      setError(t("先选择 PDF 文件。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (mode === "render") {
        const parsed = Number(scale);
        const next = await toolPdfRender(
          input,
          Number.isFinite(parsed) && parsed > 0 ? parsed : 1.5,
          format,
        );
        setResult(next);
        toast(t("导出了 {n} 页图片", { n: next.pages }), "ok");
      } else if (mode === "compress") {
        const parsed = Number(quality);
        const next = await toolPdfCompress(
          input,
          Number.isFinite(parsed) && parsed > 0 ? parsed : 60,
        );
        setResult(next);
        toast(
          t("压缩后 {size}", {
            size: `${(next.afterBytes / 1024 / 1024).toFixed(1)} MB`,
          }),
          "ok",
        );
      } else {
        const parsed = Number(markSize);
        const next = await toolPdfMark(
          input,
          markMode,
          markText,
          Number.isFinite(parsed) && parsed > 0 ? parsed : 36,
        );
        setResult(next);
        toast(t("为 {n} 页添加了标记", { n: next.pages }), "ok");
      }
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const outputPath = result ? result.output : "";

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("PDF 页面工具")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("把 PDF 每页导出成图片、给扫描件瘦身，或加页码与水印。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("全部在本机完成。加密或带密码的 PDF 无法转成图片。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。处理 PDF 请在闪摊应用里操作。")}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {([
          { id: "render" as Mode, label: t("导出图片"), icon: FileImage },
          { id: "compress" as Mode, label: t("扫描件瘦身"), icon: Droplets },
          { id: "mark" as Mode, label: t("页码与水印"), icon: PenLine },
        ]).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              disabled={busy}
              onClick={() => {
                setMode(item.id);
                setResult(null);
                setError("");
              }}
              className={[
                "focus-ring min-touch inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] transition",
                mode === item.id
                  ? "border-ember/30 bg-clay text-ember-dark"
                  : "border-line bg-card text-muted hover:text-ink",
              ].join(" ")}
            >
              <Icon className="size-3.5" strokeWidth={1.75} />
              {item.label}
            </button>
          );
        })}
      </div>

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择 PDF")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFile()}>
            <FileImage className="size-3.5" strokeWidth={1.75} />
            {t("选择 PDF 文件")}
          </Button>
          <Button size="sm" disabled={!canRun || !input || busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Type className="size-3.5" />}
            {busy ? t("正在处理…") : t("开始处理")}
          </Button>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {mode === "render" ? (
            <>
              <label className="block text-[11px] text-muted">
                {t("图片格式")}
                <select
                  value={format}
                  disabled={!canRun || busy}
                  onChange={(event) => setFormat(event.target.value as "jpg" | "png")}
                  className="focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
                >
                  <option value="jpg">JPG</option>
                  <option value="png">PNG</option>
                </select>
              </label>
              <label className="block text-[11px] text-muted">
                {t("清晰度（0.5 - 3）")}
                <input
                  value={scale}
                  inputMode="decimal"
                  disabled={!canRun || busy}
                  onChange={(event) => setScale(event.target.value)}
                  className="focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
                />
              </label>
            </>
          ) : null}
          {mode === "compress" ? (
            <label className="block text-[11px] text-muted">
              {t("JPG 质量（30-95）")}
              <input
                value={quality}
                inputMode="numeric"
                disabled={!canRun || busy}
                onChange={(event) => setQuality(event.target.value)}
                className="focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
              />
            </label>
          ) : null}
          {mode === "mark" ? (
            <>
              <label className="block text-[11px] text-muted">
                {t("标记方式")}
                <select
                  value={markMode}
                  disabled={!canRun || busy}
                  onChange={(event) => setMarkMode(event.target.value as "watermark" | "page")}
                  className="focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
                >
                  <option value="watermark">{t("文字水印")}</option>
                  <option value="page">{t("页码")}</option>
                </select>
              </label>
              <label className="block text-[11px] text-muted">
                {markMode === "page" ? t("字号") : t("水印文字（英文 / 数字）")}
                <input
                  value={markMode === "page" ? markSize : markText}
                  disabled={!canRun || busy}
                  onChange={(event) =>
                    markMode === "page"
                      ? setMarkSize(event.target.value)
                      : setMarkText(event.target.value)
                  }
                  className="focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
                />
              </label>
            </>
          ) : null}
        </div>

        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>{input}</p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">
            {mode === "compress"
              ? t("把每页转成图片再生成 PDF，可显著缩小扫描件；文字将不再可选中或搜索。")
              : mode === "mark"
                ? t("水印仅支持英文和数字；用系统标准字体绘制，不嵌入中文字体。")
                : t("每页一张图片，最多 300 页；原文件保持不变。")}
          </p>
        )}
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
              {"pages" in result ? t("{n} 页", { n: result.pages }) : ""}
            </p>
          </div>
          {"beforeBytes" in result && "afterBytes" in result ? (
            <p className="mt-3 text-[11px] leading-5 text-muted">
              {t("原文件 {before} → 压缩后 {after}", {
                before: `${(result.beforeBytes / 1024 / 1024).toFixed(1)} MB`,
                after: `${(result.afterBytes / 1024 / 1024).toFixed(1)} MB`,
              })}
            </p>
          ) : null}
          {"errors" in result && result.errors.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-1 text-[11px] leading-5 text-ember-dark">
              {result.errors.map((item) => (
                <li key={item} className="break-all">{localizeBackendText(item)}</li>
              ))}
            </ul>
          ) : null}
          <p className="mt-3 break-all text-[11px] leading-5 text-muted">{outputPath}</p>
          <div className="mt-3">
            <Button variant="quiet" size="sm" onClick={() => void openPath(outputPath)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开输出位置")}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
