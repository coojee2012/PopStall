import { openPath } from "@tauri-apps/plugin-opener";
import { Eraser, ExternalLink, FileText, FolderOpen, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, pickFolder, toolDocMetadataClean } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { DocMetaResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

export function DocMetadata() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [result, setResult] = useState<DocMetaResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择包含 Word 文档的文件夹"));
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
      const picked = await pickFile(t("选择 Word 文档"), ["docx"]);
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
      const next = await toolDocMetadataClean(input);
      setResult(next);
      toast(
        next.failed > 0
          ? t("清洗了 {n} 个文档，{failed} 个失败", { n: next.cleaned, failed: next.failed })
          : t("清洗了 {n} 个文档", { n: next.cleaned }),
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

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("Word 元数据清洗")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("清掉 DOCX 里的作者、公司、修订人等文档属性，正文和排版保持不变。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("输出到新文件夹，原文件不会改动；旧版 .doc 请先另存为 .docx。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。选择文件和处理文档请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择来源")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择文件夹")}
          </Button>
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFile()}>
            <FileText className="size-3.5" strokeWidth={1.75} />
            {t("选择文件")}
          </Button>
          <Button size="sm" disabled={!canRun || !input || busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Eraser className="size-3.5" />}
            {busy ? t("正在清洗…") : t("开始清洗")}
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
            {t("支持单个 DOCX 或整个文件夹；文件名和子目录会保留。")}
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
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("清洗结果")}</p>
            <p className="text-[12px] text-pine">{t("处理 {n} 个文件", { n: result.scanned })}</p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("清洗 {n} 个文档", { n: result.cleaned })}
            </span>
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("原样复制 {n} 个", { n: result.copied })}
            </span>
            {result.failed > 0 ? (
              <span className="rounded-full bg-clay px-2.5 py-1 text-ember-dark">
                {t("失败 {n} 个", { n: result.failed })}
              </span>
            ) : null}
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
