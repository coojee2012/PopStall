import { listen } from "@tauri-apps/api/event";
import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, FileText, FolderOpen, Image as ImageIcon, LoaderCircle, ScanText } from "lucide-react";
import { useEffect, useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, pickFolder, toolOcrImages } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { OcrToolProgress, OcrToolResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

export function OcrImages() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [format, setFormat] = useState<"txt" | "md">("txt");
  const [result, setResult] = useState<OcrToolResult | null>(null);
  const [progress, setProgress] = useState<OcrToolProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<OcrToolProgress>("ocr-tool-progress", (event) => {
      if (active) setProgress(event.payload);
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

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
      const picked = await pickFile(t("选择图片"), ["jpg", "jpeg", "png", "webp", "bmp"]);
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
    setBusy(true);
    setError("");
    setResult(null);
    setProgress(null);
    try {
      const next = await toolOcrImages(input, format);
      setResult(next);
      toast(
        next.errors.length > 0
          ? t("识别了 {n} 张图片，{failed} 张失败", { n: next.files, failed: next.errors.length })
          : t("识别了 {n} 张图片，共 {chars} 字", { n: next.files, chars: next.chars }),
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
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("图片文字识别")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("用系统自带的 OCR 引擎识别截图和照片里的文字，输出可复制的文本。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("Windows 需要中文语言包；识别完全在本机完成，不上传图片。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。识别图片请在闪摊应用里操作。")}
        </p>
      ) : null}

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
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <ScanText className="size-3.5" />}
            {busy ? t("正在识别…") : t("开始识别")}
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {(["txt", "md"] as const).map((value) => (
            <button
              key={value}
              type="button"
              disabled={busy}
              onClick={() => setFormat(value)}
              className={[
                "focus-ring min-touch rounded-full border px-3 py-1.5 text-[12px] transition",
                format === value
                  ? "border-ember/30 bg-clay text-ember-dark"
                  : "border-line bg-card text-muted hover:text-ink",
              ].join(" ")}
            >
              {value === "txt" ? "TXT" : "Markdown"}
            </button>
          ))}
        </div>
        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
          </p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">
            {t("支持 jpg、png、webp、bmp；每张图片单独输出，并附一份汇总文件。")}
          </p>
        )}
        {busy && progress && progress.total > 0 ? (
          <p className="mt-3 text-[11px] text-muted">
            {t("正在识别 {done} / {total}：{name}", {
              done: progress.done,
              total: progress.total,
              name: progress.name,
            })}
          </p>
        ) : null}
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
          {localizeBackendText(error)}
        </p>
      ) : null}

      {result ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("识别结果")}</p>
            <p className="text-[12px] text-pine">{result.engine}</p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("{n} 张图片", { n: result.files })}
            </span>
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("{n} 个字符", { n: result.chars })}
            </span>
          </div>
          {result.errors.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-1 text-[11px] leading-5 text-ember-dark">
              {result.errors.map((item) => (
                <li key={item} className="break-all">{localizeBackendText(item)}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="quiet" size="sm" onClick={() => void openPath(result.output)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开输出目录")}
            </Button>
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-soft">
            <FileText className="size-3" strokeWidth={1.75} />
            {t("每张图片一个文本文件，另有一份 OCR汇总。")}
          </p>
        </section>
      ) : null}
    </div>
  );
}
