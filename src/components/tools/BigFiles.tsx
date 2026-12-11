import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, FileSearch, FolderOpen, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFolder, toolBigFiles } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { BigFilesResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

function humanSize(bytes: number) {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(1)} ${units[index]}`;
}

export function BigFiles() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [input, setInput] = useState("");
  const [limit, setLimit] = useState(50);
  const [result, setResult] = useState<BigFilesResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const choose = async () => {
    try {
      const picked = await pickFolder(t("选择要扫描的文件夹"));
      if (!picked) return;
      setInput(picked.path);
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const run = async () => {
    if (!input) {
      setError(t("请先选择文件夹。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolBigFiles(input, { limit });
      setResult(next);
      toast(t("已扫描 {n} 个文件", { n: next.scanned }), "ok");
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("大文件扫描")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("找出文件夹里最占空间的文件，并按类型汇总，生成 HTML 报告和 TXT 清单。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("只读取不改动文件；扫描结果可以帮你决定先清理哪些内容。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。大文件扫描请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择来源")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button type="button" variant="quiet" disabled={busy || !canRun} onClick={choose}>
            <FolderOpen className="size-3.5" /> {t("选择文件夹")}
          </Button>
          {input ? <span className="max-w-full truncate text-[11px] text-muted">{input}</span> : null}
        </div>
        <label className="mt-5 block text-[12px] text-muted">
          {t("显示前 N 个（最多 500）")}
          <input
            type="number"
            min={1}
            max={500}
            className="focus-ring min-touch mt-1.5 w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
          />
        </label>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy || !canRun || !input} onClick={run}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileSearch className="size-3.5" />}
            {busy ? t("正在扫描…") : t("开始扫描")}
          </Button>
          {error ? <span className="text-[12px] text-ember-dark">{localizeBackendText(error)}</span> : null}
        </div>
      </section>

      {result ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[13px] font-medium text-ink">{t("扫描结果")}</p>
          <p className="mt-1 text-[12px] text-muted">
            {t("共 {n} 个文件，合计 {size}", { n: result.scanned, size: humanSize(result.totalBytes) })}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="inline-flex items-center gap-1 text-[12px] text-ember hover:underline" onClick={() => openPath(result.report)}>
              <ExternalLink className="size-3.5" /> {t("打开 HTML 报告")}
            </button>
            <button type="button" className="inline-flex items-center gap-1 text-[12px] text-ember hover:underline" onClick={() => openPath(result.listing)}>
              <ExternalLink className="size-3.5" /> {t("打开 TXT 清单")}
            </button>
          </div>
          <ul className="mt-4 space-y-1.5">
            {result.items.map((item) => (
              <li key={item.path} className="flex items-baseline justify-between gap-3 text-[11px]">
                <span className="min-w-0 flex-1 truncate text-muted">{item.path}</span>
                <span className="shrink-0 text-ink">{humanSize(item.size)}</span>
              </li>
            ))}
          </ul>
          {result.groups.length ? (
            <p className="mt-4 text-[11px] leading-5 text-soft">
              {t("类型汇总：")}
              {result.groups.slice(0, 8).map((group) => `${group.kind} ${group.count} 个 / ${humanSize(group.bytes)}`).join(" · ")}
            </p>
          ) : null}
          <button type="button" className="mt-3 inline-flex items-center gap-1 text-[12px] text-ember hover:underline" onClick={() => openPath(result.output)}>
            <FolderOpen className="size-3.5" /> {t("打开输出位置")}
          </button>
        </section>
      ) : null}
    </div>
  );
}
