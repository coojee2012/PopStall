import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, FileText, FolderOpen, LoaderCircle, Upload } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, pickFolder, toolPptText } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { PptTextOptions, PptTextResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

export function PptText() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [format, setFormat] = useState<"txt" | "md">("md");
  const [result, setResult] = useState<PptTextResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const choose = async (folder: boolean) => {
    try {
      if (folder) {
        const picked = await pickFolder(t("选择 PPT 文件夹"));
        if (!picked) return;
        setInput(picked.path);
      } else {
        const picked = await pickFile(t("选择 PPTX 文件"), ["pptx"]);
        if (!picked) return;
        setInput(picked);
      }
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const run = async () => {
    if (!input) {
      setError(t("请先选择文件或文件夹。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const options: PptTextOptions = { format };
      const next = await toolPptText(input, options);
      setResult(next);
      toast(t("已提取 {n} 页", { n: next.slides }), "ok");
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("PPT 文字提取")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("按页提取 PPTX 里的文字，导出 TXT 或 Markdown，方便检索和二次整理。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("图片里的文字不会被提取；旧版 .ppt 需先另存为 .pptx。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。PPT 文字提取请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择来源")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button type="button" variant="quiet" disabled={busy || !canRun} onClick={() => choose(false)}>
            <Upload className="size-3.5" /> {t("选择单个文件")}
          </Button>
          <Button type="button" variant="quiet" disabled={busy || !canRun} onClick={() => choose(true)}>
            <FolderOpen className="size-3.5" /> {t("选择文件夹")}
          </Button>
          {input ? <span className="max-w-full truncate text-[11px] text-muted">{input}</span> : null}
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          {(["md", "txt"] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => { setFormat(item); setResult(null); }}
              className={[
                "focus-ring min-touch inline-flex items-center rounded-full border px-3 py-1.5 text-[12px] transition",
                format === item
                  ? "border-ember/30 bg-clay text-ember-dark"
                  : "border-line bg-card text-muted hover:text-ink",
              ].join(" ")}
            >
              {item === "md" ? "Markdown" : "TXT"}
            </button>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy || !canRun || !input} onClick={run}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />}
            {busy ? t("正在提取…") : t("提取文字")}
          </Button>
          {error ? <span className="text-[12px] text-ember-dark">{localizeBackendText(error)}</span> : null}
        </div>
      </section>

      {result ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[13px] font-medium text-ink">{t("提取结果")}</p>
          <p className="mt-1 text-[12px] text-muted">
            {t("共 {n} 页，输出 {m} 个文件", { n: result.slides, m: result.outputs.length })}
          </p>
          <ul className="mt-3 space-y-1.5">
            {result.outputs.map((item) => (
              <li key={item.output} className="flex items-center gap-2 text-[12px]">
                <span className="truncate text-muted">{item.name}</span>
                <button type="button" className="inline-flex items-center gap-1 text-ember hover:underline" onClick={() => openPath(item.output)}>
                  <ExternalLink className="size-3.5" /> {t("打开")}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="mt-3 inline-flex items-center gap-1 text-[12px] text-ember hover:underline" onClick={() => openPath(result.output)}>
            <FolderOpen className="size-3.5" /> {t("打开输出位置")}
          </button>
          {result.errors.length ? (
            <ul className="mt-3 space-y-1 text-[11px] text-ember-dark">
              {result.errors.map((item, index) => <li key={index}>{localizeBackendText(item)}</li>)}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
