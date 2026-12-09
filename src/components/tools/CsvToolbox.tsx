import { openPath } from "@tauri-apps/plugin-opener";
import {
  ExternalLink,
  Files,
  FolderOpen,
  ListFilter,
  LoaderCircle,
  RefreshCw,
  Scissors,
  Table2,
} from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, pickFolder, toolCsvTool } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { CsvMode, CsvResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

const MODES: { id: CsvMode; label: string; icon: typeof Table2 }[] = [
  { id: "normalize", label: "编码转换", icon: RefreshCw },
  { id: "merge", label: "合并表格", icon: Files },
  { id: "split", label: "按行拆分", icon: Scissors },
  { id: "dedupe", label: "去重", icon: ListFilter },
];

export function CsvToolbox() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [mode, setMode] = useState<CsvMode>("normalize");
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [encoding, setEncoding] = useState<"auto" | "utf-8" | "gbk">("auto");
  const [rows, setRows] = useState("1000");
  const [result, setResult] = useState<CsvResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const switchMode = (next: CsvMode) => {
    setMode(next);
    setError("");
    setResult(null);
  };

  const chooseFolder = async () => {
    try {
      const picked = await pickFolder(t("选择包含 CSV 的文件夹"));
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
      const picked = await pickFile(t("选择 CSV 文件"), ["csv"]);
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
      setError(mode === "merge" ? t("先选择一个文件夹。") : t("先选择 CSV 文件或文件夹。"));
      return;
    }
    const parsedRows = Number(rows);
    setBusy(true);
    setError("");
    try {
      const next = await toolCsvTool(input, {
        mode,
        encoding,
        rows: Number.isFinite(parsedRows) && parsedRows > 0 ? Math.floor(parsedRows) : 1000,
      });
      setResult(next);
      toast(
        next.errors.length > 0
          ? t("处理了 {n} 个文件，{failed} 个失败", { n: next.files, failed: next.errors.length })
          : t("处理了 {n} 个文件", { n: next.files }),
        next.errors.length > 0 ? "warn" : "ok",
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
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("表格工具箱")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("把 CSV 转成 UTF-8、合并同类表格、按行拆分或去掉重复行。全部在本机处理。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("输出统一为 UTF-8 CSV；默认写到源文件夹旁的「整理」文件夹。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。选择文件和处理表格请在闪摊应用里操作。")}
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
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFolder()}>
            <FolderOpen className="size-3.5" strokeWidth={1.75} />
            {t("选择文件夹")}
          </Button>
          {mode !== "merge" ? (
            <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void chooseFile()}>
              <Table2 className="size-3.5" strokeWidth={1.75} />
              {t("选择 CSV 文件")}
            </Button>
          ) : null}
          <Button size="sm" disabled={!canRun || !input || busy} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Table2 className="size-3.5" />}
            {busy ? t("正在处理…") : t("开始处理")}
          </Button>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block text-[11px] text-muted">
            {t("源编码")}
            <select
              value={encoding}
              disabled={!canRun || busy}
              onChange={(event) => setEncoding(event.target.value as "auto" | "utf-8" | "gbk")}
              className="focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
            >
              <option value="auto">{t("自动识别")}</option>
              <option value="utf-8">UTF-8</option>
              <option value="gbk">GBK</option>
            </select>
          </label>
          {mode === "split" ? (
            <label className="block text-[11px] text-muted">
              {t("每个文件的行数")}
              <input
                value={rows}
                inputMode="numeric"
                disabled={!canRun || busy}
                onChange={(event) => setRows(event.target.value)}
                className="focus-ring mt-1.5 min-touch w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
              />
            </label>
          ) : null}
        </div>

        {input ? (
          <p className="mt-3 break-all text-[12px] leading-5 text-muted" title={input}>
            <span className="text-ink">{label || t("已选")}</span>
            <span className="mx-1.5 text-soft">·</span>
            {input}
          </p>
        ) : (
          <p className="mt-3 text-[12px] leading-5 text-soft">
            {mode === "merge"
              ? t("选择一个文件夹；表头相同的 CSV 会按文件名顺序合并。")
              : mode === "split"
                ? t("选择一个 CSV 或文件夹；每个输出文件都会保留表头。")
                : mode === "dedupe"
                  ? t("选择一个 CSV 或文件夹；完全相同的行只保留第一次出现。")
                  : t("选择一个 CSV 或文件夹；输出会转成 UTF-8。")}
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
            <p className="text-[11px] font-medium tracking-wide text-ember">{t("表格处理结果")}</p>
            <p className="text-[12px] text-pine">{t("共 {n} 行", { n: result.rows })}</p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("处理 {n} 个文件", { n: result.files })}
            </span>
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-muted">
              {t("生成 {n} 个文件", { n: result.outputs.length })}
            </span>
          </div>
          <ul className="mt-3 flex max-h-56 flex-col gap-1 overflow-y-auto pr-1 text-[11px] leading-5 text-muted">
            {result.outputs.map((item) => (
              <li key={item.output} className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 break-all">{item.name}</span>
                <span className="shrink-0 text-soft">{t("{n} 行", { n: item.rows })}</span>
              </li>
            ))}
          </ul>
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
