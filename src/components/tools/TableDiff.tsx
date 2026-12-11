import { openPath } from "@tauri-apps/plugin-opener";
import { ArrowRight, ExternalLink, FileSpreadsheet, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { localizeBackendText, t } from "../../i18n";
import { pickFile, toolTableDiff } from "../../lib/api";
import { messageOf } from "../../lib/format";
import { usePlatform } from "../../lib/platform";
import type { TableDiffResult } from "../../types/ipc";
import { Button } from "../ui/button";
import { toast } from "../ui/toast";

export function TableDiff() {
  const platform = usePlatform();
  const canRun = platform !== "browser";
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const [keyColumn, setKeyColumn] = useState("");
  const [sheet, setSheet] = useState("");
  const [result, setResult] = useState<TableDiffResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const choose = async (side: "left" | "right") => {
    try {
      const picked = await pickFile(
        t(side === "left" ? "选择左侧表格" : "选择右侧表格"),
        ["xlsx", "csv"],
      );
      if (!picked) return;
      if (side === "left") setLeft(picked);
      else setRight(picked);
      setResult(null);
      setError("");
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const run = async () => {
    if (!left || !right) {
      setError(t("请先选择两个表格文件。"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await toolTableDiff(left, right, { keyColumn, sheet });
      setResult(next);
      toast(
        t("对账完成：仅左 {a}，仅右 {b}，字段不同 {c} 行", {
          a: next.leftOnly,
          b: next.rightOnly,
          c: next.changedRows,
        }),
        "ok",
      );
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const name = (value: string) => value.split(/[/\\]/).filter(Boolean).pop() ?? value;

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 className="font-serif text-xl font-medium tracking-tight sm:text-2xl">{t("两表对账")}</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          {t("按主键列比较两份 Excel / CSV，生成仅左表、仅右表和字段不同的报告。")}
        </p>
        <p className="mt-1 text-[11px] leading-5 text-soft">
          {t("支持列顺序不同但列名一致的表；主键重复或为空时会提示先整理。")}
        </p>
      </header>

      {!canRun ? (
        <p className="rounded-xl border border-line bg-sidebar px-3 py-2 text-[12px] leading-5 text-muted">
          {t("这是浏览器预览。表格对账请在闪摊应用里操作。")}
        </p>
      ) : null}

      <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
        <p className="text-[11px] font-medium tracking-wide text-ember">{t("选择两个表格")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void choose("left")}>
            <FileSpreadsheet className="size-3.5" strokeWidth={1.75} />
            {t("左侧表格")}
          </Button>
          <ArrowRight className="size-3.5 text-soft" />
          <Button variant="quiet" size="sm" disabled={!canRun || busy} onClick={() => void choose("right")}>
            <FileSpreadsheet className="size-3.5" strokeWidth={1.75} />
            {t("右侧表格")}
          </Button>
          <Button size="sm" disabled={!canRun || busy || !left || !right} onClick={() => void run()}>
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileSpreadsheet className="size-3.5" />}
            {busy ? t("正在对账…") : t("开始对账")}
          </Button>
        </div>
        <div className="mt-3 grid gap-2 text-[12px] leading-5 text-muted">
          <p className="break-all">{left ? `${t("左")}：${name(left)}` : t("尚未选择左侧表格")}</p>
          <p className="break-all">{right ? `${t("右")}：${name(right)}` : t("尚未选择右侧表格")}</p>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-[11px] text-muted">
            {t("主键列（留空用第一列）")}
            <input
              value={keyColumn}
              disabled={busy}
              onChange={(event) => setKeyColumn(event.target.value)}
              placeholder={t("例如：订单号")}
              className="focus-ring min-touch mt-1.5 w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
            />
          </label>
          <label className="block text-[11px] text-muted">
            {t("工作表名称（可留空）")}
            <input
              value={sheet}
              disabled={busy}
              onChange={(event) => setSheet(event.target.value)}
              placeholder="Sheet1"
              className="focus-ring min-touch mt-1.5 w-full rounded-xl border border-line bg-card px-3 py-2 text-[12px] text-ink"
            />
          </label>
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-ember/25 bg-clay px-3 py-2 text-[12px] leading-5 text-ember-dark">
          {localizeBackendText(error)}
        </p>
      ) : null}

      {result ? (
        <section className="rounded-[1.3rem] border border-line bg-card p-4 sm:p-5">
          <p className="text-[11px] font-medium tracking-wide text-ember">{t("对账结果")}</p>
          <p className="mt-2 text-[13px] text-ink">
            {t("仅左 {a} · 仅右 {b} · 不同 {c} 行 · 不同字段 {d} 个", {
              a: result.leftOnly,
              b: result.rightOnly,
              c: result.changedRows,
              d: result.changedFields,
            })}
          </p>
          <p className="mt-2 break-all text-[11px] leading-5 text-muted">{result.output}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="quiet" size="sm" onClick={() => void openPath(result.output)}>
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              {t("打开对账报告")}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
