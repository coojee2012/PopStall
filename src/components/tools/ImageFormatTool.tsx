import { openPath } from "@tauri-apps/plugin-opener";
import { CalendarDays, ExternalLink, FolderOpen, ImageIcon, LoaderCircle, RefreshCw } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, pickFolder, toolImageFormat } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { ImageFormatResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

type Mode = "format" | "date";
type Format = "jpg" | "png" | "webp";

export function ImageFormatTool() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [mode, setMode] = useState<Mode>("format");
  const [format, setFormat] = useState<Format>("jpg");
  const [quality, setQuality] = useState("85");
  const [useFileTime, setUseFileTime] = useState(false);
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [result, setResult] = useState<ImageFormatResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择图片文件夹"));
      if (!picked) return;
      setInput(picked.path);
      setLabel(picked.label);
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const chooseFile = async () => {
    try {
      const picked = await pickFile(t("选择图片"), ["jpg", "jpeg", "png", "webp", "bmp", "gif"]);
      if (!picked) return;
      setInput(picked);
      setLabel(picked.split(/[/\\]/).filter(Boolean).pop() ?? picked);
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const run = async () => {
    if (!input) {
      setError(t("先选择图片文件或文件夹。"));
      return;
    }
    const parsed = Number(quality);
    setBusy(true);
    setError("");
    try {
      const next = await toolImageFormat(input, {
        mode,
        format,
        quality: Number.isFinite(parsed) ? parsed : 85,
        useFileTime,
      });
      setResult(next);
      toast(
        next.errors.length > 0
          ? t("处理了 {n} 张，{failed} 张失败", { n: next.files, failed: next.errors.length })
          : t("处理了 {n} 张图片", { n: next.files }),
        next.errors.length > 0 ? "warn" : "ok",
      );
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("图片格式与日期")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("批量转换 JPG / PNG / WEBP，或按照片拍摄时间重新命名。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("原图不动，结果写到新文件夹；同名的文件会自动加序号。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。处理图片请在闪摊应用里操作。")}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {([
          { id: "format" as Mode, label: t("格式转换"), icon: RefreshCw },
          { id: "date" as Mode, label: t("按拍摄日期命名"), icon: CalendarDays },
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
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择图片")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择文件夹")}
          </Button>
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFile()}>
            <ImageIcon className="size-3.5" strokeWidth={1.75} />
            {t("选择图片")}
          </Button>
          <Button size="sm" disabled={!canRun || !input || busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            {busy ? t("正在处理…") : t("开始处理")}
          </Button>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {mode === "format" ? (
            <>
              <label className="block text-[11px] text-muted">
                {t("目标格式")}
                <select
                  value={format}
                  disabled={!canRun || busy}
                  onChange={(event) => setFormat(event.target.value as Format)}
                  className="focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
                >
                  <option value="jpg">JPG</option>
                  <option value="png">PNG</option>
                  <option value="webp">WEBP</option>
                </select>
              </label>
              <label className="block text-[11px] text-muted">
                {t("JPG 质量（1-100）")}
                <input
                  value={quality}
                  inputMode="numeric"
                  disabled={!canRun || busy}
                  onChange={(event) => setQuality(event.target.value)}
                  className="focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
                />
              </label>
            </>
          ) : (
            <label className="mt-1 flex items-center gap-2 text-[12px] text-muted">
              <input
                type="checkbox"
                checked={useFileTime}
                disabled={!canRun || busy}
                onChange={(event) => setUseFileTime(event.target.checked)}
                className="size-4 accent-[var(--ember)]"
              />
              {t("没有 EXIF 时用文件修改时间")}
            </label>
          )}
        </div>

        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
          </p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">
            {mode === "format"
              ? t("支持 jpg、png、webp、bmp、gif；PNG 和 WEBP 为无损输出。")
              : t("优先使用 EXIF 拍摄时间，命名格式为 20240102_030405。")}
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
              {mode === "date"
                ? t("重命名 {n} 张", { n: result.renamed })
                : t("转换 {n} 张", { n: result.files })}
            </p>
          </div>
          <p className="mt-3 break-all text-[11px] leading-5 text-muted">{result.output}</p>
          {result.errors.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-1 text-[11px] leading-5 text-ember-dark">
              {result.errors.map((item) => (
                <li key={item} className="break-all">{localizeBackendText(item)}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3">
            <Button variant="quiet" size="sm" onClick={() => void openPath(result.output)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开输出目录")}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
