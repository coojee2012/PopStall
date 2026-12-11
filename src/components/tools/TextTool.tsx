import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, FolderOpen, LoaderCircle, Type, Upload } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, pickFolder, toolTextTool } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { TextOptions, TextResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

type Mode = "replace" | "encoding" | "filter";

export function TextTool() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [mode, setMode] = useState<Mode>("replace");
  const [options, setOptions] = useState<TextOptions>({
    mode: "replace",
    find: "",
    replacement: "",
    regex: false,
    caseSensitive: false,
    from: "auto",
    to: "utf-8",
    contains: "",
    extensions: "txt,md,csv,log,json,xml,html,ini,yaml",
  });
  const [input, setInput] = useState("");
  const [result, setResult] = useState<TextResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const update = <K extends keyof TextOptions>(key: K, value: TextOptions[K]) => {
    setOptions((current) => ({ ...current, [key]: value }));
    setResult(null);
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    update("mode", next);
    setError("");
  };

  const choose = async (folder: boolean) => {
    try {
      if (folder) {
        const picked = await pickFolder(t("选择文件或文件夹"));
        if (!picked) return;
        setInput(picked.path);
      } else {
        const picked = await pickFile(t("选择文本文件"), ["txt", "md", "csv", "log", "json", "html"]);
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
      const next = await toolTextTool(input, options);
      setResult(next);
      toast(t("已处理 {n} 个文件", { n: next.written }), "ok");
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const fieldClass =
    "focus-ring min-touch mt-1.5 w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink";

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("文本工具箱")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("批量查找替换、编码转换和按行筛选，输出新文件，原文件不动。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("支持 GBK / UTF-8；查找可切换为正则表达式。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。文本处理请在闪摊应用里操作。")}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {(["replace", "encoding", "filter"] as Mode[]).map((item) => (
          <button
            key={item}
            type="button"
            disabled={busy}
            onClick={() => switchMode(item)}
            className={[
              "focus-ring min-touch inline-flex items-center rounded-full border px-3 py-1.5 text-[12px] transition",
              mode === item
                ? "border-ember/30 bg-clay text-ember-dark"
                : "border-line bg-card text-muted hover:text-ink",
            ].join(" ")}
          >
            {item === "replace" ? t("查找替换") : item === "encoding" ? t("编码转换") : t("按行筛选")}
          </button>
        ))}
      </div>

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

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {mode === "replace" ? (
            <>
              <label className="text-[12px] text-muted">
                {t("查找内容")}
                <input className={fieldClass} value={options.find} onChange={(event) => update("find", event.target.value)} />
              </label>
              <label className="text-[12px] text-muted">
                {t("替换为")}
                <input className={fieldClass} value={options.replacement} onChange={(event) => update("replacement", event.target.value)} />
              </label>
              <label className="flex items-center gap-2 text-[12px] text-muted">
                <input type="checkbox" checked={options.regex} onChange={(event) => update("regex", event.target.checked)} />
                {t("使用正则表达式")}
              </label>
              <label className="flex items-center gap-2 text-[12px] text-muted">
                <input type="checkbox" checked={options.caseSensitive} onChange={(event) => update("caseSensitive", event.target.checked)} />
                {t("区分大小写")}
              </label>
            </>
          ) : null}
          {mode === "filter" ? (
            <label className="text-[12px] text-muted sm:col-span-2">
              {t("只保留包含以下文字的行")}
              <input className={fieldClass} value={options.contains} onChange={(event) => update("contains", event.target.value)} />
            </label>
          ) : null}
          {mode === "encoding" ? (
            <>
              <label className="text-[12px] text-muted">
                {t("原编码")}
                <select className={fieldClass} value={options.from} onChange={(event) => update("from", event.target.value as TextOptions["from"])}>
                  <option value="auto">自动识别</option>
                  <option value="utf-8">UTF-8</option>
                  <option value="gbk">GBK / GB18030</option>
                </select>
              </label>
              <label className="text-[12px] text-muted">
                {t("目标编码")}
                <select className={fieldClass} value={options.to} onChange={(event) => update("to", event.target.value as TextOptions["to"])}>
                  <option value="utf-8">UTF-8</option>
                  <option value="gbk">GBK / GB18030</option>
                </select>
              </label>
            </>
          ) : null}
          <label className="text-[12px] text-muted sm:col-span-2">
            {t("文件类型（逗号分隔）")}
            <input className={fieldClass} value={options.extensions} onChange={(event) => update("extensions", event.target.value)} />
          </label>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy || !canRun || !input} onClick={run}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Type className="size-3.5" />}
            {busy ? t("正在处理…") : t("开始处理")}
          </Button>
          {error ? <span className="text-[12px] text-ember-dark">{localizeBackendText(error)}</span> : null}
        </div>
      </section>

      {result ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[13px] font-medium text-ink">{t("处理结果")}</p>
          <p className="mt-1 text-[12px] text-muted">
            {t("已处理 {n} 个文件，替换 {m} 处，输出目录：", { n: result.written, m: result.matches })}
          </p>
          <button type="button" className="mt-2 inline-flex items-center gap-1 text-[12px] text-ember hover:underline" onClick={() => openPath(result.output)}>
            <ExternalLink className="size-3.5" /> {result.output}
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
