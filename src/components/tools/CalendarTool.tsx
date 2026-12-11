import { openPath } from "@tauri-apps/plugin-opener";
import { CalendarDays, ExternalLink, FolderOpen, LoaderCircle, Upload } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, pickFolder, toolCalendarIcs } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { CalendarOptions, CalendarResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

export function CalendarTool() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [options, setOptions] = useState<CalendarOptions>({
    encoding: "auto",
    sheet: "",
    titleColumn: "",
    startColumn: "",
    endColumn: "",
    allDay: false,
  });
  const [input, setInput] = useState("");
  const [result, setResult] = useState<CalendarResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const update = <K extends keyof CalendarOptions>(key: K, value: CalendarOptions[K]) => {
    setOptions((current) => ({ ...current, [key]: value }));
    setResult(null);
  };

  const choose = async (folder: boolean) => {
    try {
      if (folder) {
        const picked = await pickFolder(t("选择日程表文件夹"));
        if (!picked) return;
        setInput(picked.path);
      } else {
        const picked = await pickFile(t("选择 CSV 或 Excel"), ["csv", "xlsx"]);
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
      const next = await toolCalendarIcs(input, options);
      setResult(next);
      toast(t("已生成 {n} 个日历文件", { n: next.outputs.length }), "ok");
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
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("日程表转日历")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("把 CSV / Excel 的日程表转成 .ics，双击即可导入 Outlook 或系统日历。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("默认取第 1 / 2 / 3 列作为标题、开始、结束；支持 2026-12-20 09:30 这样的写法。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。日历生成请在闪摊应用里操作。")}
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

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-[12px] text-muted">
            {t("标题列（可留空）")}
            <input className={fieldClass} placeholder={t("例如：事项")} value={options.titleColumn} onChange={(event) => update("titleColumn", event.target.value)} />
          </label>
          <label className="text-[12px] text-muted">
            {t("开始时间列（可留空）")}
            <input className={fieldClass} placeholder={t("例如：开始")} value={options.startColumn} onChange={(event) => update("startColumn", event.target.value)} />
          </label>
          <label className="text-[12px] text-muted">
            {t("结束时间列（可留空）")}
            <input className={fieldClass} placeholder={t("例如：结束")} value={options.endColumn} onChange={(event) => update("endColumn", event.target.value)} />
          </label>
          <label className="text-[12px] text-muted">
            {t("Excel 工作表（可留空）")}
            <input className={fieldClass} value={options.sheet} onChange={(event) => update("sheet", event.target.value)} />
          </label>
          <label className="text-[12px] text-muted">
            {t("CSV 编码")}
            <select className={fieldClass} value={options.encoding} onChange={(event) => update("encoding", event.target.value as CalendarOptions["encoding"])}>
              <option value="auto">{t("自动识别")}</option>
              <option value="utf-8">UTF-8</option>
              <option value="gbk">GBK / GB18030</option>
            </select>
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-[12px] text-muted">
            <input type="checkbox" checked={options.allDay} onChange={(event) => update("allDay", event.target.checked)} />
            {t("按全天事件生成")}
          </label>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy || !canRun || !input} onClick={run}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <CalendarDays className="size-3.5" />}
            {busy ? t("正在生成…") : t("生成日历文件")}
          </Button>
          {error ? <span className="text-[12px] text-ember-dark">{localizeBackendText(error)}</span> : null}
        </div>
      </section>

      {result ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[13px] font-medium text-ink">{t("生成结果")}</p>
          <ul className="mt-3 space-y-1.5">
            {result.outputs.map((item) => (
              <li key={item.output} className="flex items-center gap-2 text-[12px]">
                <span className="truncate text-muted">{item.name} · {t("{n} 条日程", { n: item.events })}</span>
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
