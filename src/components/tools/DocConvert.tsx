import { save } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import {
  ArrowRight,
  ExternalLink,
  FileDown,
  FileText,
  FolderOpen,
  LoaderCircle,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { localizeBackendText, t } from "../../i18n";
import {
  pickDocFile,
  pickFolder,
  toolConvertPdfToWord,
  toolConvertWordToPdf,
} from "../../lib/api";
import { usePlatform } from "../../lib/platform";
import { cn } from "../../lib/utils";
import type { ConvertDirection, ConvertResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

export function DocConvert() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [direction, setDirection] = useState<ConvertDirection>("pdf-to-word");
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [isFolder, setIsFolder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ConvertResult | null>(null);
  const [error, setError] = useState("");

  const reset = () => {
    setResult(null);
    setError("");
  };

  const changeDirection = (next: ConvertDirection) => {
    if (next === direction) {
      return;
    }
    setDirection(next);
    setInput("");
    setLabel("");
    setIsFolder(false);
    reset();
  };

  const chooseFile = async () => {
    try {
      const path = await pickDocFile(direction);
      if (!path) {
        return;
      }
      setInput(path);
      setLabel(lastSegment(path));
      setIsFolder(false);
      reset();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择包含文档的文件夹"));
      if (!picked) {
        return;
      }
      setInput(picked.path);
      setLabel(picked.label);
      setIsFolder(true);
      reset();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const run = async () => {
    if (!input) {
      setError(t("先选择文件或文件夹。"));
      return;
    }
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const pdfToWord = direction === "pdf-to-word";
      let output = "";
      if (platform === "desktop" && !isFolder) {
        const chosen = await save({
          defaultPath: `${stripExtension(label) || "converted"}.${pdfToWord ? "docx" : "pdf"}`,
          filters: [
            {
              name: pdfToWord ? t("Word 文档") : t("PDF 文件"),
              extensions: [pdfToWord ? "docx" : "pdf"],
            },
          ],
        });
        if (!chosen) {
          return;
        }
        output = chosen;
      }
      const next = pdfToWord
        ? await toolConvertPdfToWord(input, output || undefined)
        : await toolConvertWordToPdf(input, output || undefined);
      setResult(next);
      toast(t("转换完成"));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const openResult = async (path: string) => {
    try {
      await openPath(path);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const pdfToWord = direction === "pdf-to-word";

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("文档转换")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("PDF 与 Word 互转，全部在本机完成，文件不会上传。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。选择文件和转换请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("第一步 · 选方向")}</p>
        <div className="mt-3 inline-flex max-w-full flex-wrap gap-1 rounded-full border border-line bg-sidebar p-1">
          <DirectionButton active={pdfToWord} onClick={() => changeDirection("pdf-to-word")}>
            {t("PDF 转 Word")}
          </DirectionButton>
          <DirectionButton active={!pdfToWord} onClick={() => changeDirection("word-to-pdf")}>
            {t("Word 转 PDF")}
          </DirectionButton>
        </div>
        <p className="mt-2 text-[11px] leading-5 text-soft">
          {pdfToWord
            ? t("从 PDF 提取文字，按页生成可编辑的 .docx；扫描版 PDF 需要先 OCR。")
            : t("把 .docx 排版渲染成 PDF；旧版 .doc 请先另存为 .docx。")}
        </p>
      </section>

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("第二步 · 选来源")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择文件夹")}
          </Button>
          {platform !== "android" ? (
            <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFile()}>
              <FileText className="size-3.5" strokeWidth={1.75} />
              {pdfToWord ? t("选择 PDF 文件") : t("选择 Word 文档")}
            </Button>
          ) : null}
        </div>
        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label || t("已选")}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
            {isFolder ? <span className="ml-2 text-soft">{t("整个文件夹")}</span> : null}
          </p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">
            {platform === "android"
              ? t("手机上请选择文件夹，里面符合条件的文件会一起转换。")
              : t("可以选单个文件，也可以选一个文件夹批量转换。")}
          </p>
        )}
      </section>

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("第三步 · 开始转换")}</p>
        <p className="mt-2 text-[11px] leading-5 text-soft">
          {isFolder || platform !== "desktop"
            ? t("结果会写到新的 converted 子文件夹或应用数据目录，完成后可在下方打开。")
            : t("会先让你选择保存位置，再开始转换。")}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={!canRun || !input || busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileDown className="size-3.5" />}
            {busy ? t("正在转换…") : t("开始转换")}
          </Button>
          {input ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-soft">
              <ArrowRight className="size-3" strokeWidth={1.75} />
              {pdfToWord ? t(".docx") : t(".pdf")}
            </span>
          ) : null}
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
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("转换结果")}</p>
            <p className="text-[12px] text-pine">
              {t("已生成 {n} 个文件", { n: result.count })}
              {pdfToWord && result.pages > 0 ? ` · ${t("共 {n} 页", { n: result.pages })}` : ""}
            </p>
          </div>
          <ul className="mt-3 flex flex-col divide-y divide-line">
            {result.outputs.map((item) => (
              <li key={item.output} className="flex min-w-0 items-center gap-3 py-2">
                <span className="min-w-0 flex-1 truncate text-[12px] text-ink" title={item.output}>
                  {item.name}
                </span>
                <button
                  type="button"
                  onClick={() => void openResult(item.output)}
                  className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-full border border-line px-2.5 py-1 text-[11px] text-muted transition hover:text-ink"
                >
                  <ExternalLink className="size-3" strokeWidth={1.75} />
                  {t("打开")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function DirectionButton({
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

function lastSegment(path: string): string {
  return path.split(/[/\\]/).filter(Boolean).pop() ?? path;
}

function stripExtension(name: string): string {
  return name.replace(/\.[^.]+$/, "");
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
