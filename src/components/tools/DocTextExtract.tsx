import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, FileText, FolderOpen, LoaderCircle, Type } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, pickFolder, toolDocTextExtract } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { DocTextResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

type Format = "txt" | "md";

export function DocTextExtract() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [format, setFormat] = useState<Format>("txt");
  const [result, setResult] = useState<DocTextResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择包含 PDF 或 Word 的文件夹"));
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

  const chooseFile = async () => {
    try {
      const picked = await pickFile(t("选择 PDF 或 Word 文件"), ["pdf", "docx"]);
      if (!picked) {
        return;
      }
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
      setError(t("先选择文件或文件夹。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolDocTextExtract(input, format);
      setResult(next);
      toast(
        next.skipped > 0
          ? t("提取了 {n} 个文件，跳过 {skipped} 个", { n: next.count, skipped: next.skipped })
          : t("提取了 {n} 个文件", { n: next.count }),
        next.skipped > 0 ? "warn" : "ok",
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

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("文档提取文字")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("把 PDF 或 Word 里的文字提取成 TXT 或 Markdown，方便复制、检索和二次整理。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("扫描版 PDF 需要先 OCR；这里只读取已经存在的文字层。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。选择文件和处理文档请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择来源和格式")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择文件夹")}
          </Button>
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFile()}>
            <FileText className="size-3.5" strokeWidth={1.75} />
            {t("选择文件")}
          </Button>
          <label className="flex items-center gap-1.5 text-[11px] text-muted">
            {t("输出格式")}
            <select
              value={format}
              disabled={!canRun || busy}
              onChange={(event) => setFormat(event.target.value as Format)}
              className="focus-ring min-touch rounded-full border border-line bg-card px-2.5 py-1.5 text-[11px] text-ink"
            >
              <option value="txt">TXT</option>
              <option value="md">Markdown</option>
            </select>
          </label>
          <Button size="sm" disabled={!canRun || !input || busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Type className="size-3.5" />}
            {busy ? t("正在提取…") : t("开始提取")}
          </Button>
        </div>

        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label || t("已选")}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
          </p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">
            {t("支持单个 PDF / DOCX，也支持包含它们的文件夹；输出会保留原来的子目录结构。")}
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
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("提取结果")}</p>
            <p className="text-[12px] text-pine">{t("共 {n} 个文件", { n: result.count })}</p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("共 {n} 页", { n: result.pages })}
            </span>
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("{n} 个字符", { n: result.chars })}
            </span>
            {result.skipped > 0 ? (
              <span className="rounded-full bg-clay px-2.5 py-1 text-ember-dark">
                {t("跳过 {n} 个", { n: result.skipped })}
              </span>
            ) : null}
          </div>
          <ul className="mt-3 flex max-h-56 flex-col gap-1 overflow-y-auto text-[11px] leading-5 text-muted">
            {result.outputs.map((item) => (
              <li key={item.output} className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 break-all">{item.name}</span>
                <span className="shrink-0 text-soft">{t("{n} 字", { n: item.chars })}</span>
              </li>
            ))}
          </ul>
          {result.truncated ? (
            <p className="mt-2 rounded-xl bg-clay px-3 py-2 text-[11px] leading-5 text-ember-dark">
              {t("文件太多，只处理了前 500 个。")}
            </p>
          ) : null}
          {result.errors.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-1 text-[11px] leading-5 text-ember-dark">
              {result.errors.map((item) => (
                <li key={item} className="break-all">{localizeBackendText(item)}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3">
            <Button variant="quiet" size="sm" onClick={() => void open()}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开输出目录")}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
